import { createHash, randomBytes } from "node:crypto";

const cookieName = "devaro_session";
const week = 7 * 24 * 60 * 60 * 1000;
const digest = (token) => createHash("sha256").update(token).digest("hex");
const flags = (secure) => ({ httpOnly: true, secure, sameSite: "lax", path: "/" });

export function sessionLookup(pool) {
  return async (req, res, next) => {
    const raw = req.cookies[cookieName];
    if (typeof raw === "string" && /^[a-zA-Z0-9_-]{43}$/.test(raw)) {
      req.sessionHash = digest(raw);
      const { rows } = await pool.query(
        `SELECT u.id, u.email, u.display_name, u.revision, extract(epoch FROM (s.expires_at - now())) * 1000 AS remaining_ms
         FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = $1 AND s.expires_at > now()`,
        [req.sessionHash],
      );
      req.user = rows[0];
    }
    next();
  };
}

export async function issueSession(db, userId, oldHash) {
  const token = randomBytes(32).toString("base64url");
  await db.query("DELETE FROM sessions WHERE token_hash = $1 OR expires_at <= now()", [oldHash]);
  await db.query(
    "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + interval '168 hours')",
    [digest(token), userId],
  );
  return token;
}

export function setSession(res, token, secure, remember = true) {
  if (token)
    res.cookie(cookieName, token, { ...flags(secure), maxAge: remember ? week : undefined });
  else res.clearCookie(cookieName, flags(secure));
}
