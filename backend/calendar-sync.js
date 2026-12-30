import { rateLimit } from "express-rate-limit";
import { RequestError, textField } from "./validation.js";
import { validDate } from "./planner.js";

export function googleFeed(value) {
  const pattern =
    /^https:\/\/calendar\.google\.com\/calendar\/ical\/([a-zA-Z0-9_%@.+~-]{1,400})\/(private-[A-Za-z0-9_-]{12,180}|public)\/basic\.ics$/;
  if (typeof value === "string" && pattern.test(value)) {
    const url = new URL(value);
    if (url.href === value && !/%(?!40|23|2[bB])/i.test(value)) return url;
  }
  throw new RequestError(
    400,
    "Paste a Google Calendar iCal address ending in basic.ics, or choose an exported file.",
  );
}
const badFeed = () =>
  new RequestError(
    422,
    "Could not read this Google calendar. Check the private address or use an .ics file.",
  );
const time = (value) => typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
export function calendarRoutes(router, write) {
  router.post(
    "/calendar/read",
    rateLimit({
      keyGenerator: (req) => req.user.id,
      windowMs: 60000,
      limit: 8,
      message: { error: "Wait a minute before refreshing." },
    }),
    async (req, res) => {
      const url = googleFeed(req.body?.url);
      try {
        // The private address is used only for this request. No cookies or redirects.
        const result = await fetch(url, {
          signal: AbortSignal.timeout(7500),
          redirect: "error",
          credentials: "omit",
          headers: { Accept: "text/calendar" },
        });
        if (
          !result.ok ||
          !result.body ||
          !result.headers.get("content-type")?.startsWith("text/calendar")
        )
          throw badFeed();
        const chunks = [];
        let size = 0;
        for await (const chunk of result.body) {
          size += chunk.length;
          if (size > 2000000) throw badFeed();
          chunks.push(chunk);
        }
        const calendar = Buffer.concat(chunks).toString("utf8");
        if (!calendar.includes("BEGIN:VCALENDAR")) throw badFeed();
        res.json({ calendar });
      } catch {
        throw badFeed();
      }
    },
  );
  router.post(
    "/calendar/sync",
    write(async (db, user, _, { events }) => {
      if (!Array.isArray(events) || events.length > 400)
        throw new RequestError(400, "Choose a calendar with at most 400 upcoming blocks.");
      const valid = events.map((e) => {
        if (!time(e?.start) || !time(e.end) || e.start >= e.end)
          throw new RequestError(400, "Invalid event time.");
        return {
          day: validDate(e.day),
          title: textField(e.title, "calendar title", 100),
          starts: e.start,
          ends: e.end,
        };
      });
      const payload = JSON.stringify(valid);
      const { rowCount } = await db.query(
        "SELECT 1 FROM tasks t JOIN lists l ON t.list_id=l.id JOIN jsonb_to_recordset($2::jsonb) AS e(day text,starts text,ends text) ON t.time_block->>'day'=e.day AND t.time_block->>'start'<e.ends AND t.time_block->>'end'>e.starts WHERE l.user_id=$1 LIMIT 1",
        [user, payload],
      );
      if (rowCount)
        throw new RequestError(
          400,
          "An event overlaps a planned task. Remove the conflicting task time before syncing.",
        );
      await db.query("DELETE FROM planner_entries WHERE user_id=$1 AND imported", [user]);
      if (valid.length)
        await db.query(
          "INSERT INTO planner_entries(user_id,kind,title,day,starts,ends,imported) SELECT $1,'event',title,day,starts,ends,true FROM jsonb_to_recordset($2::jsonb) AS e(day date,title text,starts text,ends text)",
          [user, payload],
        );
      return null;
    }),
  );
}
