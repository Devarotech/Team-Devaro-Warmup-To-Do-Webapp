import { createHash, createHmac, randomBytes } from "node:crypto";
import { Router } from "express";
import { calendarFile } from "../../frontend/assets/calendar-export.js";
import { transaction } from "../database.js";
import { RequestError } from "../validation.js";

const digest = (key) => createHash("sha256").update(key).digest("hex");
const changed = () =>
  new RequestError(409, "Your subscription changed. Refresh its status and try again.");

// Settings inherit authenticated session and X-Account checks from notifications.
export function calendarSettings(pool) {
  const router = Router();
  router.get("/", async (req, res) => {
    const {
      rows: [link],
    } = await pool.query("SELECT id,titles FROM calendar_subscriptions WHERE user_id=$1", [
      req.user.id,
    ]);
    res.json({ subscription: link ?? null });
  });
  router.post("/", async (req, res) => {
    const { titles = false } = req.body ?? {};
    if (typeof titles !== "boolean")
      throw new RequestError(400, "Choose whether to include task titles.");
    const key = randomBytes(32).toString("base64url");
    const subscription = await transaction(pool, async (db) => {
      // Serialize creation with password recovery, then recheck the session.
      await db.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [req.user.id]);
      const valid = await db.query(
        "SELECT 1 FROM sessions WHERE token_hash=$1 AND user_id=$2 AND expires_at>now()",
        [req.sessionHash, req.user.id],
      );
      if (!valid.rowCount) throw new RequestError(401, "Please sign in again.");
      const {
        rows: [created],
      } = await db.query(
        `INSERT INTO calendar_subscriptions(user_id,secret_hash,titles) VALUES ($1,$2,$3)
         ON CONFLICT(user_id) DO NOTHING RETURNING id,titles`,
        [req.user.id, digest(key), titles],
      );
      if (!created) throw changed();
      return created;
    });
    // Show the secret once. Never accept a callback URL or send it to another service.
    res.status(201).json({ subscription, path: "/calendar/reminders.ics?key=" + key });
  });
  router.delete("/", async (req, res) => {
    if (typeof req.body?.id !== "string") throw changed();
    const result = await pool.query(
      "DELETE FROM calendar_subscriptions WHERE user_id=$1 AND id::text=$2",
      [req.user.id, req.body.id],
    );
    if (!result.rowCount) throw changed();
    res.json({ subscription: null });
  });
  return router;
}

// Calendar clients poll without browser cookies. The secret authorizes only
// this read-only projection. No account identifiers or notes enter the feed.
export function calendarFeed(pool) {
  return async (req, res) => {
    res.set({
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
      "Referrer-Policy": "no-referrer",
    });
    const key = req.query.key;
    const unavailable = () => res.status(404).type("text").send("Calendar unavailable.");
    if (typeof key !== "string" || !/^[a-zA-Z0-9_-]{43}$/.test(key)) return unavailable();
    const { rows } = await pool.query(
      `SELECT c.titles, t.id, CASE WHEN c.titles THEN t.label END AS label, t.schedule
      FROM calendar_subscriptions c
      LEFT JOIN lists l ON l.user_id=c.user_id
      LEFT JOIN tasks t ON t.list_id=l.id AND NOT t.done AND t.schedule ? 'reminder'
      WHERE c.secret_hash=$1 ORDER BY t.id`,
      [digest(key)],
    );
    if (!rows.length) return unavailable();
    const tasks = rows
      .filter((row) => row.id)
      .map((row) => ({
        id: createHmac("sha256", key).update(row.id).digest("hex").slice(0, 32),
        label: row.label,
        schedule: row.schedule,
      }));
    const feed = calendarFile(tasks, { subscription: true, titles: rows[0].titles });
    // Check access on every poll before honoring conditional requests. Ignore
    // only the generation timestamp when comparing the calendar contents.
    const version = digest(feed.replace(/^DTSTAMP:.*$/gm, ""));
    res.set({
      ETag: 'W/"' + version + '"',
      "Content-Disposition": 'inline; filename="devaro-reminders.ics"',
    });
    res.type("text/calendar").send(feed);
  };
}
