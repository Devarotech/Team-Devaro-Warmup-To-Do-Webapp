import { randomUUID } from "node:crypto";
import { rateLimit } from "express-rate-limit";
import { transaction } from "./database.js";
import { issueSession, setSession } from "./session.js";
import { RequestError } from "./validation.js";

// Mounted only in an explicitly enabled, non-production preview. Each visitor
// gets their own unguessable, session-only sample account, never a shared login.
export function previewRoutes(app, pool, secure) {
  app.get("/api/auth/identity", (_req, res) => res.json({ origin: null, demo: true }));
  app.post("/api/auth/try", rateLimit({ windowMs: 600000, limit: 30 }), async (req, res) => {
    if (req.user) throw new RequestError(409, "Reload to return to your account.");
    const day = req.body?.day;
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
      !(Math.abs(Date.parse(day) - Date.now()) < 2 * 86400000)
    )
      throw new RequestError(400, "Check your device date and try again.");
    const token = await transaction(pool, async (db) => {
      await db.query("DELETE FROM users WHERE demo_expires <= now()");
      const {
        rows: [{ id }],
      } = await db.query(
        "INSERT INTO users (display_name,email,password_hash,demo_expires) VALUES('Alex',$1,'!',now()+ interval '1 day') RETURNING id",
        [randomUUID() + "@preview.invalid"],
      );
      const lists = [];
      for (const [name, color] of [
        ["Study", "blue"],
        ["Design", "purple"],
        ["Personal", "orange"],
      ]) {
        const {
          rows: [list],
        } = await db.query(
          "INSERT INTO lists (user_id,name,color) VALUES ($1,$2,$3) RETURNING id",
          [id, name, color],
        );
        lists.push(list.id);
      }
      for (const [label, list, offset, priority, starred, done] of [
        ["Review lecture notes", 0, 0, "high", true, true],
        ["Finish the project brief", 1, 0, "high", true, false],
        ["Prepare for the study group", 0, 0, "medium", false, false],
        ["Read 20 pages", 2, 1, "low", false, false],
        ["Submit design portfolio", 1, 2, "high", false, false],
        ["Data structures assignment", 0, 3, "medium", false, false],
        ["Plan next week’s meals", 2, 5, "low", false, false],
      ]) {
        await db.query(
          "INSERT INTO tasks(list_id,label,due_date,priority,starred,done,completed_at) VALUES ($1,$2,$3::date + $4::int,$5,$6,$7,case when $7 then now() end)",
          [lists[list], label, day, offset, priority, starred, done],
        );
      }
      for (const [title, start, end] of [
        ["Design workshop", "09:00", "10:30"],
        ["Team check-in", "11:00", "11:30"],
        ["Lunch break", "13:00", "14:00"],
        ["Study session", "16:00", "17:00"],
      ]) {
        await db.query(
          "INSERT INTO planner_entries(user_id,kind,title,day,starts,ends) VALUES($1,'event',$2,$3,$4,$5)",
          [id, title, day, start, end],
        );
      }
      for (const title of [
        "Pick a theme for the next design sprint",
        "Book a study room for Friday",
        "Try the new library café",
      ])
        await db.query("INSERT INTO planner_entries(user_id,kind,title) VALUES($1,'note',$2)", [
          id,
          title,
        ]);
      for (const [index, title] of ["Read", "Exercise", "Meditate", "Journal"].entries()) {
        await db.query(
          "INSERT INTO planner_entries(user_id,kind,title,checks) VALUES($1,'habit',$2,ARRAY(SELECT $3::date-n FROM generate_series(0,13) n WHERE (n+$4::int)%4<>2))",
          [id, title, day, index],
        );
      }
      const result = await issueSession(db, id, req.sessionHash);
      await db.query("UPDATE sessions SET expires_at=now()+ interval '1 day' WHERE user_id=$1", [
        id,
      ]);
      return result;
    });
    setSession(res, token, secure, false);
    res.json({ ready: true });
  });
}
