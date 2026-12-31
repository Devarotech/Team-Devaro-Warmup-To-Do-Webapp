import { instant } from "../frontend/assets/dates.js";
import { randomUUID } from "node:crypto";
import { RequestError, textField } from "./validation.js";

export function validDate(value) {
  if (
    typeof value !== "string" ||
    !/^[1-9]\d{3}-\d\d-\d\d$/.test(value) ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString().slice(0, 10) !== value
  )
    throw new RequestError(400, "Choose a valid date.");
  return value;
}
const invalidEntry = () => new RequestError(404, "Entry unavailable. Refresh your planner.");
function values(body) {
  const { kind, start, end } = body;
  if (!["note", "habit", "event"].includes(kind))
    throw new RequestError(400, "Choose an entry type.");
  const title = textField(body.title, kind, kind === "note" ? 1500 : kind === "habit" ? 50 : 100);
  if (kind !== "event") return [kind, title, null, null, null];
  if (
    ![start, end].every((t) => typeof t === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(t)) ||
    start >= end
  )
    throw new RequestError(400, "End time must be after start time on the same day.");
  return [kind, title, validDate(body.day), start, end];
}
const isId = (value) =>
  typeof value === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value);
const isTime = (value) => typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
const minute = (value) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
export function estimate(value) {
  if (value === undefined) return null;
  if (!Number.isInteger(value) || value < 5 || value > 480)
    throw new RequestError(400, "Choose a duration from 5 to 480 minutes.");
  return value;
}
async function eventValues(db, user, body) {
  const args = values(body);
  if (body.kind === "event") {
    const { rowCount } = await db.query(
      `SELECT 1 FROM tasks t JOIN lists l ON t.list_id=l.id
      WHERE l.user_id=$1 AND t.time_block->>'day'=$2
      AND t.time_block->>'start'<$4 AND t.time_block->>'end'>$3 LIMIT 1`,
      [user, body.day, body.start, body.end],
    );
    if (rowCount)
      throw new RequestError(
        400,
        "This overlaps a planned task. Remove its time block or choose another time.",
      );
  }
  return args;
}
// Keep instants alongside legacy planner wall times. Old clients can read
// the same rows and do not have to run a schema migration.
async function saveTiming(db, user, id, entry) {
  if (entry && entry.kind !== "event") return;
  const {
    rows: [row],
  } = await db.query("SELECT studio_extras->'eventTimes' AS timings FROM users WHERE id=$1", [
    user,
  ]);
  const timings = row.timings || {};
  if (!entry) {
    if (!timings[id]) return;
    delete timings[id];
  } else {
    const zone = entry.zone ?? timings[id]?.zone;
    if (zone === undefined) return;
    try {
      if (typeof zone !== "string" || zone.length > 80 || !zone) throw Error();
      const start = instant(entry.day, entry.start, zone),
        end = instant(entry.day, entry.end, zone);
      if (!(end > start)) throw Error();
      timings[id] = {
        zone,
        startAt: new Date(start).toISOString(),
        endAt: new Date(end).toISOString(),
      };
    } catch {
      throw new RequestError(
        400,
        "Check your time zone and choose valid local times. The clock may change on that day.",
      );
    }
  }
  await db.query(
    "UPDATE users SET studio_extras=coalesce(studio_extras,'{}'::jsonb)||$2::jsonb WHERE id=$1",
    [user, JSON.stringify({ eventTimes: timings })],
  );
}
async function applyPlan(db, user, _, body) {
  const day = validDate(body.day);
  const blocks = body.blocks;
  if (!Array.isArray(blocks) || blocks.length > 288)
    throw new RequestError(400, "Check your plan.");
  const { rows: events } = await db.query(
    "SELECT starts, ends FROM planner_entries WHERE user_id=$1 AND kind='event' AND day=$2",
    [user, day],
  );
  const seen = new Set();
  let previous = "00:00";
  for (const block of blocks) {
    if (
      !isId(block?.id) ||
      seen.has(block.id) ||
      !isTime(block.start) ||
      !isTime(block.end) ||
      block.start < previous ||
      block.start >= block.end ||
      events.some((e) => block.start < e.ends && block.end > e.starts)
    )
      throw new RequestError(400, "Choose distinct tasks in free time, without overlaps.");
    seen.add(block.id);
    previous = block.end;
  }
  const { rows: prior } = await db.query(
    `SELECT t.id,t.time_block AS before FROM tasks t JOIN lists l ON l.id=t.list_id
 WHERE l.user_id=$1 AND NOT t.done AND(t.time_block->>'day'=$2 OR t.id=ANY($3::uuid[]))`,
    [user, day, [...seen]],
  );
  // Replace only this day's task times. Fixed events and original deadlines
  // are independent. The account lock protects the preview's revision.
  await db.query(
    `UPDATE tasks t SET time_block=NULL FROM lists l
    WHERE l.id=t.list_id AND l.user_id=$1 AND NOT t.done AND t.time_block->>'day'=$2`,
    [user, day],
  );
  if (blocks.length) {
    const { rowCount } = await db.query(
      `UPDATE tasks t SET time_block=jsonb_build_object('day',$2::text,'start',b.starts,'end',b.ends)
      FROM lists l, jsonb_to_recordset($3::jsonb) AS b(id uuid, starts text, ends text, minutes int)
      WHERE l.user_id=$1 AND l.id=t.list_id AND t.id=b.id AND NOT t.done
      AND coalesce(t.estimate_minutes,25)=b.minutes
      AND (t.time_block IS NULL OR t.time_block->>'day'<$2::text)`,
      [
        user,
        day,
        JSON.stringify(
          blocks.map(({ id, start, end }) => ({
            id,
            starts: start,
            ends: end,
            minutes: minute(end) - minute(start),
          })),
        ),
      ],
    );
    if (rowCount !== blocks.length)
      throw new RequestError(409, "Tasks changed. Reopen the planner and review the new times.");
  }
  const slots = new Map(blocks.map((b) => [b.id, { day, start: b.start, end: b.end }]));
  const moves = prior
    .map((t) => ({ ...t, after: slots.get(t.id) || null }))
    .filter(
      (t) =>
        !t.before ||
        !t.after ||
        t.before.day !== day ||
        t.before.start !== t.after.start ||
        t.before.end !== t.after.end ||
        t.before.breakAt,
    );
  if (moves.length)
    await db.query(
      "UPDATE users SET studio_extras=coalesce(studio_extras,'{}'::jsonb)||$2::jsonb WHERE id=$1",
      [user, JSON.stringify({ rescue: { kind: "plan", id: randomUUID(), at: Date.now(), moves } })],
    );
  return null;
}
async function focusSession(db, user, _, body) {
  const { taskId, mode, focus, rest, left, running } = body;
  if (
    !["focus", "rest"].includes(mode) ||
    ![focus, rest].every((v) => Number.isInteger(v) && v >= 1 && v <= 120) ||
    !Number.isInteger(left) ||
    left < 0 ||
    left > (mode === "focus" ? focus : rest) * 60000 ||
    typeof running !== "boolean" ||
    (taskId !== null && !isId(taskId))
  )
    throw new RequestError(400, "Check the timer settings.");
  if (taskId) {
    const { rowCount } = await db.query(
      "SELECT 1 FROM tasks t JOIN lists l ON l.id=t.list_id WHERE l.user_id=$1 AND t.id=$2 AND NOT t.done",
      [user, taskId],
    );
    if (!rowCount) throw invalidEntry();
  }
  await db.query("UPDATE users SET focus_session=$2 WHERE id=$1", [
    user,
    { taskId, mode, focus, rest, left, until: running ? Date.now() + left : 0 },
  ]);
  return taskId;
}
async function getStarted(db, user, _, body) {
  const list = textField(body.name, "list name", 80),
    label = textField(body.label, "task", 300);
  const {
    rows: [created],
  } = await db.query(
    `INSERT INTO lists(user_id,name,color)
    SELECT $1,$2,'blue' WHERE NOT EXISTS (SELECT 1 FROM lists WHERE user_id=$1) RETURNING id`,
    [user, list],
  );
  if (!created) throw new RequestError(409, "You already have a list. Open it to add a task.");
  const {
    rows: [task],
  } = await db.query(
    `INSERT INTO tasks(list_id,label,due_date,priority,starred,estimate_minutes)
    VALUES ($1,$2,$3,'high',true,$4) RETURNING id`,
    [created.id, label, validDate(body.day), estimate(body.estimate)],
  );
  return task.id;
}

// These handlers share the per-account lock, retry key and revision of list writes.
export function plannerRoutes(router, write) {
  router.post("/day-plan", write(applyPlan));
  router.post("/focus", write(focusSession));
  router.post("/get-started", write(getStarted, 201));
  router.post(
    "/planner",
    write(async (db, user, _, body) => {
      const { rows } = await db.query(
        "INSERT INTO planner_entries(user_id,kind,title,day,starts,ends) VALUES($1,$2,$3,$4,$5,$6) RETURNING id",
        [user, ...(await eventValues(db, user, body))],
      );
      await saveTiming(db, user, rows[0].id, body);
      return rows[0].id;
    }, 201),
  );
  router.patch(
    "/planner/:id",
    write(async (db, user, id, body) => {
      const { rowCount } = await db.query(
        "UPDATE planner_entries SET title=$4,day=$5,starts=$6,ends=$7 WHERE user_id=$1 AND id=$2 AND kind=$3 AND NOT imported",
        [user, id, ...(await eventValues(db, user, body))],
      );
      if (!rowCount) throw invalidEntry();
      await saveTiming(db, user, id, body);
      return id;
    }),
  );
  router.post(
    "/planner/:id/check",
    write(async (db, user, id, body) => {
      if (typeof body.checked !== "boolean") throw new RequestError(400, "Choose a status.");
      const { rowCount } = await db.query(
        `UPDATE planner_entries SET checks=CASE
    WHEN NOT $4 THEN array_remove(checks,$3::date)
    WHEN $3::date=ANY(checks) THEN checks ELSE array_append(checks,$3::date) END
    WHERE user_id=$1 AND id=$2 AND kind='habit'`,
        [user, id, validDate(body.day), body.checked],
      );
      if (!rowCount) throw invalidEntry();
      return id;
    }),
  );
  router.delete(
    "/planner/:id",
    write(async (db, user, id) => {
      const { rowCount } = await db.query(
        "DELETE FROM planner_entries WHERE user_id=$1 AND id=$2 AND NOT imported",
        [user, id],
      );
      if (!rowCount) throw invalidEntry();
      await saveTiming(db, user, id, null);
      return id;
    }),
  );
}
