import { issueSession, setSession } from "./session.js";
import { createHash, randomBytes, createCipheriv, createDecipheriv } from "node:crypto";
import bcrypt from "bcrypt";
import { Secret, TOTP } from "otpauth";
import QRCode from "qrcode";
import { rateLimit } from "express-rate-limit";
import { RequestError, validPassword } from "./validation.js";
import { transaction } from "./database.js";

const hash = (s) => createHash("sha256").update(s).digest("hex");
const handle = (s) => hash("Studio session " + s).slice(0, 32);
const backupHash = (code) => hash(code.replace(/[- ]/g, "").toLowerCase());
const configured = () => /^[0-9a-f]{64}$/i.test(process.env.STUDIO_TOTP_KEY || "");
function key() {
  if (!configured())
    throw new RequestError(503, "Authenticator is unavailable. Use a backup code or try later.");
  return Buffer.from(process.env.STUDIO_TOTP_KEY, "hex");
}
// Bind pending enrollments to a single user session, permanent secrets to the account.
function seal(value, context) {
  const iv = randomBytes(12),
    c = createCipheriv("aes-256-gcm", key(), iv);
  c.setAAD(Buffer.from(context));
  const body = Buffer.concat([c.update(value, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64url");
}
function open(token, context) {
  const k = key();
  try {
    const raw = Buffer.from(token, "base64url"),
      d = createDecipheriv("aes-256-gcm", k, raw.subarray(0, 12));
    d.setAAD(Buffer.from(context));
    d.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8");
  } catch {
    throw new RequestError(400, "Could not unlock this setup. Start again or use a backup code.");
  }
}
function verify(secret, token) {
  if (!/^\d{6}$/.test(token)) return null;
  const timestamp = Date.now(),
    delta = new TOTP({ secret }).validate({ token, timestamp, window: 1 });
  return delta === null ? null : Math.floor(timestamp / 30000) + delta;
}
// Commit failed-attempt counters without committing an account change. Callers must
// check this before any write, with the authenticated user's row locked.
export async function factor(db, user, code) {
  const record = user.studio_security;
  if (!record) return;
  if (typeof code !== "string" || !code.trim() || code.length > 40)
    throw new RequestError(428, "Enter an authenticator code or a one-time backup code.");
  const now = Date.now();
  if (record.blocked > now)
    throw new RequestError(429, "Wait five minutes before trying another code.");
  const token = code.trim(),
    index = record.backups.indexOf(backupHash(token));
  let denied = false;
  if (index !== -1) record.backups.splice(index, 1);
  else {
    const step = verify(open(record.secret, user.id), token);
    if (step !== null && step > record.last) record.last = step;
    else denied = true;
  }
  record.failures = denied ? (record.failures || 0) + 1 : 0;
  if (record.failures >= 5) {
    record.blocked = now + 300000;
    record.failures = 0;
  }
  await db.query("UPDATE users SET studio_security=$2 WHERE id=$1", [user.id, record]);
  if (denied) return { denied: true };
}
export function checked(result) {
  if (result?.denied)
    throw new RequestError(
      428,
      "Invalid or already used code. Try the next code or a backup code.",
    );
  return result;
}
const missing = () => new RequestError(401, "Please sign in again.");
const guard = async (db, req) => {
  const {
    rows: [user],
  } = await db.query(
    "SELECT id,email,password_hash,recovery_hash,studio_security FROM users WHERE id=$1 FOR UPDATE",
    [req.user.id],
  );
  const { rowCount } = await db.query(
    "SELECT 1 FROM sessions WHERE user_id=$1 AND token_hash=$2 AND expires_at>now()",
    [req.user.id, req.sessionHash],
  );
  if (!rowCount || !user) throw missing();
  return user;
};
export function securityRoutes(router, pool, secure) {
  const path = "/security";
  router.use(path, (req, res, next) => {
    if (!req.user || req.get("X-Account") !== req.user.id) throw missing();
    next();
  });
  router.get(path, async (req, res) => {
    const { rows } = await pool.query(
      "SELECT token_hash,expires_at,device FROM sessions WHERE user_id=$1 AND expires_at>now() ORDER BY expires_at DESC",
      [req.user.id],
    );
    const {
      rows: [user],
    } = await pool.query("SELECT studio_security FROM users WHERE id=$1", [req.user.id]);
    res.json({
      enabled: !!user.studio_security,
      available: configured(),
      remaining: user.studio_security?.backups.length || 0,
      sessions: rows.map((s) => ({
        id: handle(s.token_hash),
        current: s.token_hash === req.sessionHash,
        expires: s.expires_at,
        device: s.device || "Browser",
      })),
    });
  });
  router.post(
    path,
    rateLimit({
      windowMs: 900000,
      limit: 25,
      keyGenerator: (r) => r.user.id,
      message: { error: "Wait 15 minutes before trying again." },
    }),
    async (req, res) => {
      const { action, id, proof, setup, otp } = req.body || {};
      const result = await transaction(pool, async (db) => {
        const user = await guard(db, req);
        const others = () =>
          db.query("DELETE FROM sessions WHERE user_id=$1 AND token_hash<>$2", [
            user.id,
            req.sessionHash,
          ]);
        if (action === "revoke") {
          if (id === "others") await others();
          else {
            const { rows } = await db.query(
              "SELECT token_hash FROM sessions WHERE user_id=$1 AND token_hash<>$2",
              [user.id, req.sessionHash],
            );
            const session = rows.find((s) => handle(s.token_hash) === id);
            if (!session) throw new RequestError(404, "Session no longer active.");
            await db.query("DELETE FROM sessions WHERE user_id=$1 AND token_hash=$2", [
              user.id,
              session.token_hash,
            ]);
          }
          return { success: true };
        }
        if (action === "disable" && user.studio_security) {
          const denial = await factor(db, user, otp);
          if (denial) return denial;
          await db.query("UPDATE users SET studio_security=NULL WHERE id=$1", [user.id]);
          await others();
          return { token: await issueSession(db, user.id, req.sessionHash, req), success: true };
        }
        if (user.studio_security) throw new RequestError(409, "Two-step sign-in is already on.");
        const context = "enroll:" + user.id + ":" + req.sessionHash;
        if (action === "prepare") {
          if (!configured()) throw new RequestError(503, "Authenticator setup is unavailable.");
          if (
            typeof proof !== "string" ||
            proof.length > 100 ||
            !(
              backupHash(proof) === user.recovery_hash ||
              (validPassword(proof) && (await bcrypt.compare(proof, user.password_hash)))
            )
          )
            throw new RequestError(403, "Check your Studio password or saved recovery key.");
          const secret = new Secret({ size: 20 }).base32;
          const uri = new TOTP({ issuer: "Devaro Studio", label: user.email, secret }).toString();
          return {
            qr: await QRCode.toDataURL(uri, { width: 210, margin: 3 }),
            secret,
            setup: seal(JSON.stringify([secret, Date.now() + 600000]), context),
          };
        }
        if (
          action !== "enable" ||
          typeof setup !== "string" ||
          setup.length > 500 ||
          typeof otp !== "string"
        )
          throw new RequestError(400, "Check the security action.");
        const [secret, expires] = JSON.parse(open(setup, context));
        if (Date.now() > expires) throw new RequestError(400, "Setup expired. Start again.");
        const last = verify(secret, otp.trim());
        if (last === null)
          throw new RequestError(400, "Check the six-digit code in your authenticator.");
        const codes = Array.from({ length: 8 }, () =>
          randomBytes(8).toString("hex").match(/.{4}/g).join("-"),
        );
        await db.query("UPDATE users SET studio_security=$2 WHERE id=$1", [
          user.id,
          { secret: seal(secret, user.id), last, backups: codes.map(backupHash) },
        ]);
        await others();
        return { token: await issueSession(db, user.id, req.sessionHash, req), codes };
      });
      const { token, ...output } = checked(result);
      if (token) setSession(res, token, secure, false);
      res.json(output);
    },
  );
}
