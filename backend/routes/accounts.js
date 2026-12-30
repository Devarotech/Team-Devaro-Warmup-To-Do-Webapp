import { identityRoutes } from "../identity.js";
import { createKey, keyHash, emailSender, recoveryRoutes } from "../recovery.js";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import bcrypt from "bcrypt";
import { randomBytes } from "node:crypto";
import { transaction } from "../database.js";
import { credentials, validPassword, RequestError, textField } from "../validation.js";
import { checked, factor, securityRoutes } from "../security.js";
import { issueSession, setSession } from "../session.js";

export const hashPassword = (password) => bcrypt.hash(password, 12);

export function accounts(pool, secure, send = emailSender(), identity) {
  const router = Router();
  securityRoutes(router, pool, secure);
  recoveryRoutes(router, pool, secure, hashPassword, send);
  const limit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    message: { error: "Too many attempts. Try again in 15 minutes." },
  });
  identityRoutes(router, pool, secure, identity, hashPassword, limit);
  const dummyHash = hashPassword(randomBytes(24).toString("hex"));

  router.post("/signup", limit, async (req, res) => {
    const { email, password } = credentials(req.body);
    if (!validPassword(password)) {
      throw new RequestError(
        400,
        "Use at least 8 characters and at most 72 bytes for your password.",
      );
    }
    const name = req.body.displayName ? textField(req.body.displayName, "name", 40) : null;
    const recoveryCode = createKey();
    const hash = await hashPassword(password);
    const token = await transaction(pool, async (db) => {
      const { rows } = await db.query(
        "INSERT INTO users (email, password_hash, display_name,recovery_hash) VALUES ($1, $2, $3,$4) ON CONFLICT (email) DO NOTHING RETURNING id",
        [email, hash, name, keyHash(recoveryCode)],
      );
      if (!rows.length)
        throw new RequestError(409, "This email already has an account. Please sign in.");
      return issueSession(db, rows[0].id, req.sessionHash, req);
    });
    setSession(res, token, secure);
    res.status(201).json({ email, recoveryCode });
  });

  router.post("/login", limit, async (req, res) => {
    const { email, password } = credentials(req.body);
    const {
      rows: [user],
    } = await pool.query("SELECT id, password_hash FROM users WHERE email = $1", [email]);
    const matches = await bcrypt.compare(password, user?.password_hash ?? (await dummyHash));
    if (!user || !matches || !validPassword(password)) {
      throw new RequestError(401, "Incorrect email or password.");
    }
    const token = await transaction(pool, async (db) => {
      const verified = await db.query(
        "SELECT id,studio_security FROM users WHERE id=$1 AND password_hash=$2 FOR UPDATE",
        [user.id, user.password_hash],
      );
      if (!verified.rowCount) throw new RequestError(401, "Sign in again with your new password.");
      const denial = await factor(db, verified.rows[0], req.body.otp);
      if (denial) return denial;
      return issueSession(db, user.id, req.sessionHash, req);
    });
    setSession(res, checked(token), secure, req.body.remember !== false);
    res.json({ email });
  });

  router.post("/logout", async (req, res) => {
    if (req.sessionHash)
      await pool.query("DELETE FROM sessions WHERE token_hash = $1", [req.sessionHash]);
    setSession(res, null, secure);
    res.json({ signedOut: true });
  });
  return router;
}
