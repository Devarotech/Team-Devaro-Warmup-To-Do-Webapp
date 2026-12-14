import { calendarSettings } from "./calendar.js";
import { createHash, ECDH, randomInt, randomUUID } from "node:crypto";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { transaction } from "../database.js";
import { RequestError } from "../validation.js";

const hash = (value) => createHash("sha256").update(value).digest("hex");
const codeHash = (id, code) => hash(id + "." + code);
function invalid() {
  throw new RequestError(400, "This device did not provide a supported push subscription.");
}

function checkedSubscription(raw) {
  if (typeof raw?.endpoint !== "string" || raw.endpoint.length > 2048) invalid();
  let url;
  try {
    url = new URL(raw.endpoint);
  } catch {
    invalid();
  }
  const { protocol, hostname, username, password, port, hash: fragment, pathname } = url;
  if (protocol !== "https:" || port || username || password || fragment || pathname.length < 2)
    invalid();
  // Never forward encrypted requests to arbitrary user-supplied hosts.
  const allowed =
    ["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"].includes(
      hostname,
    ) ||
    /^[a-z0-9.-]+\.notify\.windows\.com$/.test(hostname) ||
    /^[a-z0-9.-]+\.push\.apple\.com$/.test(hostname);
  if (!allowed) invalid();
  const { p256dh, auth } = raw.keys ?? {};
  if (
    typeof p256dh !== "string" ||
    typeof auth !== "string" ||
    !/^[\w-]{87}$/.test(p256dh) ||
    !/^[\w-]{22}$/.test(auth)
  )
    invalid();
  try {
    ECDH.convertKey(Buffer.from(p256dh, "base64url"), "prime256v1");
  } catch {
    invalid();
  }
  return { endpoint: url.href, keys: { p256dh, auth } };
}

export function notifications(pool, delivery) {
  const router = Router();
  const limit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: "Too many attempts. Please wait 15 minutes." },
  });
  router.post("/unsubscribe", async (req, res) => {
    const token = req.body?.token;
    if (typeof token !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(token))
      throw new RequestError(400, "Open the unsubscribe link in your reminder email.");
    await pool.query("DELETE FROM reminder_channels WHERE kind='email' AND unsubscribe_key=$1", [
      token,
    ]);
    res.json({ disabled: true });
  });
  router.use((req, _res, next) => {
    if (!req.user || req.get("X-Account") !== req.user.id)
      throw new RequestError(401, "Please reload and sign in again.");
    next();
  });
  router.use("/calendar", calendarSettings(pool));
  async function settings(req, res) {
    const {
      rows: [state],
    } = await pool.query(
      `SELECT
      EXISTS(SELECT FROM reminder_channels WHERE user_id=$1 AND session_hash=$2 AND kind='push') AS "pushEnabled",
      EXISTS(SELECT FROM reminder_channels WHERE user_id=$1 AND kind='email') AS "emailEnabled",
      EXISTS(SELECT FROM reminder_verifications WHERE user_id=$1 AND requested_at>now()-interval '15 minutes' AND attempts<5) AS "pending"`,
      [req.user.id, req.sessionHash],
    );
    res.json({
      ...state,
      publicKey: delivery?.publicKey ?? null,
      emailAvailable: !!delivery?.mail,
      testOnly: !!delivery?.testOnly,
    });
  }
  router.get("/", settings);
  router.post("/push", async (req, res) => {
    if (!delivery?.push) throw new RequestError(503, "Push delivery is unavailable.");
    const sub = checkedSubscription(req.body);
    await transaction(pool, async (db) => {
      // One target per authenticated browser session. Sign-out and password
      // reset remove the target along with its session.
      const { rowCount } = await db.query(
        "SELECT 1 FROM sessions WHERE token_hash=$1 AND user_id=$2 AND expires_at>now() FOR UPDATE",
        [req.sessionHash, req.user.id],
      );
      if (!rowCount) throw new RequestError(401, "Please sign in again.");
      const key = hash(sub.endpoint);
      await db.query("DELETE FROM reminder_channels WHERE session_hash=$1 AND endpoint_hash<>$2", [
        req.sessionHash,
        key,
      ]);
      const { rowCount: registered } = await db.query(
        `INSERT INTO reminder_channels(user_id,kind,session_hash,endpoint_hash,subscription)
       VALUES($1,'push',$2,$3,$4) ON CONFLICT(endpoint_hash) DO UPDATE SET
       session_hash=excluded.session_hash,subscription=excluded.subscription
       WHERE reminder_channels.user_id=excluded.user_id`,
        [req.user.id, req.sessionHash, key, sub],
      );
      if (!registered)
        throw new RequestError(
          409,
          "Reset notifications for this site in your browser before switching accounts.",
        );
    });
    await settings(req, res);
  });
  router.delete("/push", async (req, res) => {
    await pool.query(
      "DELETE FROM reminder_channels WHERE user_id=$1 AND session_hash=$2 AND kind='push'",
      [req.user.id, req.sessionHash],
    );
    await settings(req, res);
  });
  router.post("/push/test", limit, async (req, res) => {
    const {
      rows: [device],
    } = await pool.query(
      "SELECT id,subscription FROM reminder_channels WHERE user_id=$1 AND session_hash=$2 AND kind='push'",
      [req.user.id, req.sessionHash],
    );
    if (!device || !delivery?.push)
      throw new RequestError(400, "Enable notifications on this device first.");
    try {
      await delivery.push(device.subscription, { kind: "test", tag: "devaro-test" }, "devaro-test");
    } catch (error) {
      if ([404, 410].includes(error.statusCode)) {
        await pool.query("DELETE FROM reminder_channels WHERE id=$1", [device.id]);
        throw new RequestError(410, "Your subscription expired. Enable push again.");
      }
      throw new RequestError(502, "The push service could not accept this test. Try again later.");
    }
    res.json({ accepted: true });
  });
  router.post("/email/code", limit, async (req, res) => {
    if (!delivery?.mail) throw new RequestError(503, "Email delivery has not been configured.");
    const { email, id } = req.user;
    if (
      !/^[^,;<>@\s]+@[^,;<>@\s]+\.[^,;<>@\s]+$/.test(email) ||
      /@example\.(org|com|net)$/i.test(email)
    )
      throw new RequestError(400, "Sign in with a real email address to receive reminders.");
    const code = String(randomInt(100000000)).padStart(8, "0"),
      digest = codeHash(id, code);
    const { rowCount } = await pool.query(
      `INSERT INTO reminder_verifications(user_id,code_hash) VALUES($1,$2)
    ON CONFLICT(user_id) DO UPDATE SET code_hash=excluded.code_hash,requested_at=now(),attempts=0
    WHERE reminder_verifications.requested_at<=now()-interval '1 minute'`,
      [id, digest],
    );
    if (!rowCount)
      throw new RequestError(429, "Please wait a minute before requesting a new code.");
    try {
      await delivery.mail({
        to: email,
        subject: "Confirm Devaro email reminders",
        key: randomUUID(),
        text: `Enter this code in Devaro Tasks to enable reminder emails for your account.\n\n${code}\n\nIt expires in 15 minutes. If you didn't request it, ignore this email.`,
      });
    } catch {
      await pool.query("DELETE FROM reminder_verifications WHERE user_id=$1 AND code_hash=$2", [
        id,
        digest,
      ]);
      throw new RequestError(
        502,
        "Could not send the verification email. Check your address or try again later.",
      );
    }
    await settings(req, res);
  });
  router.post("/email/verify", limit, async (req, res) => {
    if (!delivery?.mail) throw new RequestError(503, "Email delivery has not been configured.");
    const { id } = req.user;
    const code = typeof req.body?.code === "string" ? req.body.code.trim() : "";
    const accepted = await transaction(pool, async (db) => {
      const {
        rows: [attempt],
      } = await db.query(
        `UPDATE reminder_verifications SET attempts=attempts+1
       WHERE user_id=$1 AND attempts<5 AND requested_at>now()-interval '15 minutes'
       RETURNING code_hash=$2 AS valid`,
        [id, codeHash(id, code)],
      );
      if (!attempt?.valid) return false;
      await db.query("DELETE FROM reminder_verifications WHERE user_id=$1", [id]);
      await db.query(
        "INSERT INTO reminder_channels(user_id,kind) VALUES($1,'email') ON CONFLICT DO NOTHING",
        [id],
      );
      return true;
    });
    if (!accepted)
      throw new RequestError(400, "Invalid or expired code. Try again or request a new code.");
    await settings(req, res);
  });
  router.delete("/email", async (req, res) => {
    await transaction(pool, async (db) => {
      await db.query("DELETE FROM reminder_verifications WHERE user_id=$1", [req.user.id]);
      await db.query("DELETE FROM reminder_channels WHERE user_id=$1 AND kind='email'", [
        req.user.id,
      ]);
    });
    await settings(req, res);
  });
  return router;
}
