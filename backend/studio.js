import { RequestError, textField } from "./validation.js";
import { scheduleFor } from "./scheduling.js";
import { widgets, palettes, scenes } from "../frontend/assets/widgets.js";
import { estimate, validDate } from "./planner.js";

const bad = (message) => {
  throw new RequestError(400, message);
};
const missing = () => {
  throw new RequestError(404, "This list or task is unavailable.");
};
const idValid = (id) =>
  typeof id === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id);
const timeValid = (t) => typeof t === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
const minutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));

// Writes reuse the account lock. Move one task at a time, never clearing the day's
// other blocks. Any conflict rolls back the entire proposed change.
async function place(db, user, id, block, move) {
  const { day, start, end } = block || {};
  validDate(day);
  if (!idValid(id) || !timeValid(start) || !timeValid(end) || start >= end)
    bad("Check the task times.");
  const {
    rows: [task],
  } = await db.query(
    `SELECT t.time_block AS block,coalesce(t.estimate_minutes,25) AS duration FROM tasks t JOIN lists l ON l.id=t.list_id WHERE t.id=$2 AND l.user_id=$1 AND NOT t.done`,
    [user, id],
  );
  if (!task) missing();
  if ((move && !task.block) || minutes(end) - minutes(start) !== task.duration)
    bad("Check the length of the scheduled task.");
  const { rowCount } = await db.query(
    `SELECT 1 FROM planner_entries WHERE user_id=$1 AND kind='event' AND day=$2::date AND starts<$4 AND ends>$3
 UNION ALL SELECT 1 FROM tasks t JOIN lists l ON t.list_id=l.id WHERE l.user_id=$1 AND t.id<>$5 AND t.time_block->>'day'=$2::text AND t.time_block->>'start'<$4 AND t.time_block->>'end'>$3 LIMIT 1`,
    [user, day, start, end, id],
  );
  if (rowCount) bad("This time overlaps another task or event. Choose a free time.");
  await db.query("UPDATE tasks SET time_block=$2 WHERE id=$1", [id, { day, start, end }]);
}

export function studioRoutes(router, write) {
  router.post(
    "/reschedule",
    write(async (db, user, _, { blocks }) => {
      if (
        !Array.isArray(blocks) ||
        !blocks.length ||
        blocks.length > 12 ||
        new Set(blocks.map((b) => b?.id)).size !== blocks.length
      )
        bad("Choose up to 12 distinct tasks.");
      for (const block of blocks) await place(db, user, block?.id, block, true);
      return blocks[0].id;
    }),
  );
  router.post(
    "/capture",
    write(async (db, user, _, body) => {
      const label = textField(body.label, "task", 300),
        due = body.dueDate == null ? null : validDate(body.dueDate);
      const duration = estimate(body.estimate) ?? 25;
      if (!["low", "medium", "high"].includes(body.priority)) bad("Choose a priority.");
      const schedule = await scheduleFor(db, body.schedule, due);
      let list = body.listId;
      if (!list) {
        const {
          rows: [inbox],
        } = await db.query(
          `INSERT INTO lists(user_id,name,color) SELECT $1,'My day','blue' WHERE NOT EXISTS (SELECT 1 FROM lists WHERE user_id=$1) RETURNING id`,
          [user],
        );
        list = inbox?.id;
      }
      if (!idValid(list)) missing();
      const {
        rows: [task],
      } = await db.query(
        `INSERT INTO tasks(list_id,label,due_date,estimate_minutes,priority,schedule) SELECT id,$3,$4,$5,$6,$7 FROM lists WHERE user_id=$1 AND id=$2 RETURNING id`,
        [user, list, label, due, duration, body.priority, schedule],
      );
      if (!task) missing();
      if (body.block != null) await place(db, user, task.id, body.block, false);
      return task.id;
    }, 201),
  );
  router.post(
    "/goals",
    write(async (db, user, _, { name, day, steps }) => {
      const goal = validDate(day);
      if (!Array.isArray(steps) || !steps.length || steps.length > 20)
        bad("Add 1 to 20 milestones.");
      const milestones = steps.map((t) => {
        const due = validDate(t?.day);
        if (due > goal) bad("Milestones must be due by the goal date.");
        return { label: textField(t.label, "milestone", 300), due };
      });
      const {
        rows: [list],
      } = await db.query(
        "INSERT INTO lists(user_id,name,color,goal_date) VALUES ($1,$2,'purple',$3) RETURNING id",
        [user, textField(name, "goal", 80), goal],
      );
      await db.query(
        `INSERT INTO tasks(list_id,label,due_date) SELECT $1,label,due FROM jsonb_to_recordset($2::jsonb) AS m(label text,due date)`,
        [list.id, JSON.stringify(milestones)],
      );
      return list.id;
    }, 201),
  );
  router.patch(
    "/goals/:id",
    write(async (db, user, id, { day }) => {
      const { rowCount } = await db.query(
        "UPDATE lists SET goal_date=$3 WHERE id=$2 AND user_id=$1",
        [user, id, day === null ? null : validDate(day)],
      );
      if (!rowCount) missing();
      return id;
    }),
  );
  router.post(
    "/layout",
    write(async (db, user, _, { order, hidden, palette, scene, wide, compact }) => {
      const known = (values) =>
        Array.isArray(values) &&
        new Set(values).size === values.length &&
        values.every((x) => typeof x === "string" && Object.hasOwn(widgets, x));
      if (
        (wide !== undefined && !known(wide)) ||
        (compact !== undefined && typeof compact !== "boolean") ||
        !known(order) ||
        order.length !== Object.keys(widgets).length ||
        !known(hidden) ||
        hidden.length >= order.length ||
        typeof palette !== "string" ||
        !Object.hasOwn(palettes, palette) ||
        typeof scene !== "string" ||
        !Object.hasOwn(scenes, scene)
      )
        bad("Check the dashboard settings.");
      await db.query(
        `UPDATE users SET studio_layout=$2,studio_extras=CASE WHEN studio_extras ? 'mode' THEN studio_extras || '{"mode":"custom"}'::jsonb ELSE studio_extras END WHERE id=$1`,
        [user, { order, hidden, palette, scene, wide, compact }],
      );
      return null;
    }),
  );
  router.post(
    "/review",
    write(async (db, user, _, { day, period, note }) => {
      validDate(day);
      if (
        !["morning", "evening"].includes(period) ||
        typeof note !== "string" ||
        note.length > 500 ||
        note.includes("\0")
      )
        bad("Use up to 500 characters.");
      const {
        rows: [account],
      } = await db.query("SELECT review_log FROM users WHERE id=$1", [user]);
      const entries = (account.review_log || []).filter(
        (r) => r.day !== day || r.period !== period,
      );
      if (note.trim()) entries.unshift({ day, period, note: note.trim() });
      await db.query("UPDATE users SET review_log=$2 WHERE id=$1", [
        user,
        JSON.stringify(entries.slice(0, 60)),
      ]);
      return null;
    }),
  );
}

// Record only elapsed focus intervals, excluding pauses, future minutes and breaks.
// A running interval remains in focus_session and is included live by the client.
export async function closeInterval(db, user, prior, next) {
  if (!prior?.until || prior.mode !== "focus" || prior.until === next?.until) return;
  const start = prior.until - prior.left,
    end = Math.min(Date.now(), prior.until);
  if (end <= start) return;
  const {
    rows: [row],
  } = await db.query("SELECT focus_log FROM users WHERE id=$1", [user]);
  const periods = (row.focus_log || []).filter(([, e]) => e > Date.now() - 90 * 86400000);
  periods.push([start, end]);
  await db.query("UPDATE users SET focus_log=$2 WHERE id=$1", [
    user,
    JSON.stringify(periods.slice(-2000)),
  ]);
}
