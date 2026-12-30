import { createHash, randomBytes } from "node:crypto";
import { rateLimit } from "express-rate-limit";
import { credentials, RequestError, validPassword } from "./validation.js";
import { transaction } from "./database.js";
import { checked, factor } from "./security.js";
import { issueSession, setSession } from "./session.js";

export const createKey = () => randomBytes(18).toString("hex").match(/.{6}/g).join("-");
export const keyHash = (key) =>
  createHash("sha256").update(key.toLowerCase().replaceAll("-", "")).digest("hex");

export function emailSender(env = process.env) {
  if (!env.RESEND_API_KEY || !env.RECOVERY_FROM) return null;
  return async (email, code) => {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      signal: AbortSignal.timeout(6000),
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + env.RESEND_API_KEY,
      },
      body: JSON.stringify({
        from: env.RECOVERY_FROM,
        to: [email],
        subject: "Your Devaro Tasks password reset",
        text: `Enter this code in Devaro Tasks to reset your password. It expires in 15 minutes.\n\n${code}\n\nIf you didn't request this, ignore this message.`,
      }),
    });
    if (!response.ok) throw new Error("Delivery failed");
  };
}

export function recoveryRoutes(router, pool, secure, hashPassword, send) {
  const limit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 12,
    legacyHeaders: false,
    standardHeaders: "draft-7",
    message: { error: "Too many requests. Try again in 15 minutes." },
  });
  router.get("/recovery", (_, res) => res.json({ emailEnabled: Boolean(send) }));
  router.post("/email-code", limit, async (req, res) => {
    if (!send) throw new RequestError(503, "Use your saved recovery key.");
    const { email } = credentials({ email: req.body?.email, password: "unused" });
    const key = createKey();
    const { rowCount } = await pool.query(
      `UPDATE users SET mail_hash=$2, mail_expires=now()+interval '15 minutes'
    WHERE email=$1 AND (mail_expires IS NULL OR mail_expires < now()+interval '14 minutes')`,
      [email, keyHash(key)],
    );
    res.status(202).json({
      message: "If the account exists, check your email for a code valid for 15 minutes.",
    });
    if (rowCount)
      try {
        await send(email, key);
      } catch {
        console.error("Recovery email delivery failed");
      }
  });
  router.post("/recover", limit, async (req, res) => {
    const { email, password } = credentials(req.body);
    if (!validPassword(password))
      throw new RequestError(400, "Use at least 8 characters and at most 72 bytes.");
    const code = typeof req.body.code === "string" ? req.body.code.trim() : "";
    if (!code || code.length > 64) throw new RequestError(400, "Enter your recovery key.");
    const recoveryCode = createKey();
    const hash = await hashPassword(password);
    const token = await transaction(pool, async (db) => {
      const {
        rows: [locked],
      } = await db.query(
        "SELECT id,studio_security FROM users WHERE email=$1 AND (recovery_hash=$2 OR (mail_hash=$2 AND mail_expires>now())) FOR UPDATE",
        [email, keyHash(code)],
      );
      if (!locked)
        throw new RequestError(400, "The email or recovery key is incorrect or expired.");
      const denial = await factor(db, locked, req.body.otp);
      if (denial) return denial;
      const {
        rows: [user],
      } = await db.query(
        `UPDATE users SET password_hash=$3,recovery_hash=$4,mail_hash=NULL,mail_expires=NULL,
      reset_requested_at=NULL,google_identity=NULL
      WHERE email=$1 AND (recovery_hash=$2 OR (mail_hash=$2 AND mail_expires>now())) RETURNING id`,
        [email, keyHash(code), hash, keyHash(recoveryCode)],
      );
      if (!user) throw new RequestError(400, "The email or recovery key is incorrect or expired.");
      await db.query("DELETE FROM sessions WHERE user_id=$1", [user.id]);
      await db.query("DELETE FROM calendar_subscriptions WHERE user_id=$1", [user.id]);
      return issueSession(db, user.id, req.sessionHash, req);
    });
    setSession(res, checked(token), secure);
    res.json({ email, recoveryCode });
  });
}
