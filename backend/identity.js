import bcrypt from "bcrypt";
import { randomBytes, createHash } from "node:crypto";
import { rateLimit } from "express-rate-limit";
import { credentials, RequestError, validPassword } from "./validation.js";
import { transaction } from "./database.js";
import { checked, factor } from "./security.js";
import { issueSession, setSession } from "./session.js";
import { createKey, keyHash } from "./recovery.js";

const unavailable = () =>
  new RequestError(503, "Sign-in service unavailable. Try again or use your recovery key.");
const mailUnavailable = () =>
  new RequestError(
    503,
    "We couldn’t send a reset email. Wait a minute and try again, or use your saved recovery key.",
  );
const expired = () =>
  new RequestError(400, "This link is invalid or expired. Request a new email.");
const rejected = () =>
  new RequestError(401, "Google sign-in could not be verified. Please try again.");
const emailOf = (email) => credentials({ email, password: "unused" }).email;
const digest = (value) => createHash("sha256").update(value).digest("hex");

// Only this deployment's Identity service can attest to a provider account.
// Neither a client-supplied profile nor an unverified JWT payload is evidence.
export function netlifyIdentity(origin, send = fetch) {
  if (!origin) return null;
  if (!/^https:\/\/[a-z0-9-]+\.netlify\.app$/.test(origin))
    throw Error("Set NETLIFY_IDENTITY_ORIGIN to your Netlify project origin.");
  const call = async (path, body, access) => {
    try {
      return await send(origin + "/.netlify/identity/" + path, {
        method: body ? "POST" : "GET",
        redirect: "error",
        signal: AbortSignal.timeout(4500),
        headers: {
          "Cache-Control": "no-store",
          ...(access ? { Authorization: "Bearer " + access } : {}),
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw unavailable();
    }
  };
  const read = async (response, invalid) => {
    if (!response.ok)
      throw (response.status >= 500 || response.status === 429 ? unavailable : invalid)();
    try {
      return await response.json();
    } catch {
      throw unavailable();
    }
  };
  const profile = async (access) => {
    if (typeof access !== "string" || !/^[A-Za-z0-9_.-]{30,8192}$/.test(access)) throw rejected();
    const user = await read(await call("user", null, access), rejected);
    if (!user?.confirmed_at || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(user.id))
      throw rejected();
    return {
      id: user.id,
      email: emailOf(user.email),
      provider: user.app_metadata?.provider,
      confirmedAt: user.confirmation_sent_at,
      recoveredAt: user.recovery_sent_at,
    };
  };
  // Check this site's public settings before offering the corresponding actions.
  // Cache briefly so dashboard changes take effect without another deployment.
  let capabilities;
  let refreshAt = 0;
  return {
    origin,
    async methods() {
      if (Date.now() < refreshAt) return capabilities;
      try {
        const settings = await read(await call("settings"), unavailable);
        const open = settings?.disable_signup === false;
        const googleEnabled = open && settings.external?.google === true;
        const emailEnabled =
          open && settings.external?.email === true && settings.autoconfirm === false;
        capabilities = {
          origin: googleEnabled || emailEnabled ? origin : null,
          googleEnabled,
          emailEnabled,
        };
      } catch {
        // A temporary settings outage is different from a disabled provider.
        // Don't cache it. The next request can recover immediately.
        return { origin: null, googleEnabled: false, emailEnabled: false, unavailable: true };
      }
      refreshAt = Date.now() + 30000;
      return capabilities;
    },
    async google(access) {
      const user = await profile(access);
      if (user.provider !== "google")
        throw new RequestError(
          403,
          "Use your email and password for this account, or reset your password.",
        );
      return user;
    },
    async sendLink(email) {
      // Older Devaro users have no Netlify record. The first message verifies
      // ownership. Never copy a Devaro password into Netlify.
      const signup = await call("signup", { email, password: randomBytes(32).toString("hex") });
      if (signup.ok) return;
      if (![400, 409, 422].includes(signup.status)) throw unavailable();
      const reset = await call("recover", { email });
      if (!reset.ok) throw unavailable();
    },
    async verify(type, token) {
      if (
        !["signup", "recovery"].includes(type) ||
        typeof token !== "string" ||
        !/^[\w.-]{8,512}$/.test(token)
      )
        throw expired();
      const grant = await read(await call("verify", { type, token }), expired);
      if (!grant?.access_token) throw expired();
      const user = await profile(grant.access_token);
      // Re-requesting a link must never extend the life of an older email.
      const issued = Date.parse(type === "signup" ? user.confirmedAt : user.recoveredAt);
      if (!Number.isFinite(issued) || issued < Date.now() - 900000) throw expired();
      return { email: user.email, sentAt: new Date(issued) };
    },
  };
}

export function identityRoutes(router, pool, secure, identity, hashPassword, limit) {
  router.get("/identity", async (_req, res) => {
    res.json(identity?.methods ? await identity.methods() : { origin: identity?.origin || null });
  });
  if (!identity) return;
  const recoveryLimit = rateLimit({
    windowMs: 900000,
    limit: 30,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: "Too many requests. Try again later." },
  });
  router.post("/google/preview", limit, async (req, res) => {
    const { id, email } = await identity.google(req.body?.access);
    const {
      rows: [user],
    } = await pool.query("SELECT google_identity FROM users WHERE email=$1", [email]);
    res.json({ email, link: Boolean(user && user.google_identity !== id), newAccount: !user });
  });
  router.post("/google", limit, async (req, res) => {
    const access = req.body?.access;
    const { id, email } = await identity.google(access);
    const {
      rows: [existing],
    } = await pool.query("SELECT id,password_hash,google_identity FROM users WHERE email=$1", [
      email,
    ]);
    if (existing && existing.google_identity !== id) {
      // A matching, previously unverified local email alone must never link two logins.
      const password = req.body?.password;
      if (
        existing.google_identity ||
        typeof password !== "string" ||
        !validPassword(password) ||
        !(await bcrypt.compare(password, existing.password_hash))
      )
        throw new RequestError(
          401,
          "Enter your existing Studio password to connect Google, or reset it first.",
        );
    }
    const code = existing ? null : createKey();
    const disabledPassword = existing ? null : await hashPassword(randomBytes(32).toString("hex"));
    const session = await transaction(pool, async (db) => {
      if (existing) {
        const {
          rows: [locked],
        } = await db.query(
          "SELECT id,studio_security FROM users WHERE id=$1 AND password_hash=$2 FOR UPDATE",
          [existing.id, existing.password_hash],
        );
        if (!locked) throw rejected();
        const denial = await factor(db, locked, req.body.otp);
        if (denial) return denial;
      }
      await db.query("DELETE FROM identity_exchanges WHERE used_at < now()-interval '1 day'");
      const used = await db.query(
        "INSERT INTO identity_exchanges(token_hash) VALUES($1) ON CONFLICT DO NOTHING",
        [digest(access)],
      );
      if (!used.rowCount) throw rejected();
      const result = existing
        ? await db.query(
            `UPDATE users SET google_identity=$1
          WHERE id=$2 AND password_hash=$3 AND email=$4 AND (google_identity IS NULL OR google_identity=$1)
          RETURNING id`,
            [id, existing.id, existing.password_hash, email],
          )
        : await db.query(
            `INSERT INTO users (email,password_hash,google_identity,recovery_hash)
          VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id`,
            [email, disabledPassword, id, keyHash(code)],
          );
      if (!result.rowCount) throw rejected();
      return issueSession(db, result.rows[0].id, req.sessionHash, req);
    }).catch((error) => {
      if (error.code === "23505") throw rejected();
      throw error;
    });
    setSession(res, checked(session), secure);
    res.status(existing ? 200 : 201).json({ email, ...(code ? { recoveryCode: code } : {}) });
  });
  router.post("/send-link", recoveryLimit, async (req, res) => {
    if (identity.methods && !(await identity.methods()).emailEnabled) throw mailUnavailable();
    const email = emailOf(req.body?.email);
    const {
      rows: [attempt],
    } = await pool.query(
      `UPDATE users SET reset_requested_at=date_trunc('milliseconds', now())
      WHERE email=$1 AND (reset_requested_at IS NULL OR reset_requested_at < now()-interval '1 minute')
      RETURNING reset_requested_at`,
      [email],
    );
    // Keep the normal reply and a minimum wait the same for unknown addresses,
    // recent requests and successful sends. A serverless invocation must not
    // finish before Identity accepts the email request.
    const minimumWait = new Promise((resolve) => setTimeout(resolve, 1000));
    if (attempt) {
      try {
        await identity.sendLink(email);
      } catch {
        console.warn("Identity email delivery failed");
        await pool.query(
          "UPDATE users SET reset_requested_at=NULL WHERE email=$1 AND reset_requested_at=$2",
          [email, attempt.reset_requested_at],
        );
        await minimumWait;
        throw mailUnavailable();
      }
    }
    await minimumWait;
    res.status(202).json({
      message:
        "If an account exists, check your inbox and spam folder for a reset or confirmation link from Netlify. Open it within 15 minutes.",
    });
  });
  router.post("/verify-link", recoveryLimit, async (req, res) => {
    // Only a one-use email link can mint this short-lived local reset proof.
    // Ordinary Google/Identity access tokens cannot reset passwords.
    const { email, sentAt } = await identity.verify(req.body?.type, req.body?.token);
    const code = createKey();
    const { rowCount } = await pool.query(
      `UPDATE users SET mail_hash=$2,mail_expires=reset_requested_at+interval '15 minutes',reset_requested_at=NULL
      WHERE email=$1 AND reset_requested_at > now()-interval '15 minutes'
      AND $3::timestamptz >= reset_requested_at-interval '15 seconds'`,
      [email, keyHash(code), sentAt],
    );
    if (!rowCount) throw expired();
    res.json({ email, code });
  });
}
