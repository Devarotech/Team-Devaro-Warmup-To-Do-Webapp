import { randomUUID } from "node:crypto";
import { validDate } from "./planner.js";
import { textField, RequestError } from "./validation.js";
import { minute } from "../frontend/assets/plan.js";
import { modes } from "../frontend/assets/six-model.js";

const conflict = (message = "The plan changed. Refresh and review it again.") => {
  throw new RequestError(409, message);
};
const check = (condition, message = "Check the details and try again.") => {
  if (!condition) throw new RequestError(400, message);
};
const time = (t) => typeof t === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
const equal = (a, b) =>
  a === b || !!(a && b && ["day", "start", "end", "breakAt", "resume"].every((k) => a[k] === b[k]));
const cleanBlock = (b) => {
  validDate(b.day);
  check(time(b.start) && time(b.end) && b.start < b.end, "Choose a valid start and end time.");
  const block = { day: b.day, start: b.start, end: b.end };
  if (b.breakAt !== undefined || b.resume !== undefined) {
    check(
      time(b.breakAt) &&
        time(b.resume) &&
        b.start < b.breakAt &&
        b.breakAt < b.resume &&
        b.resume < b.end,
      "Check the break times.",
    );
    block.breakAt = b.breakAt;
    block.resume = b.resume;
  }
  return block;
};

// All writes run inside the normal per-account transaction and revision lock.
// Undo only changes the schedules in the original proposal, even after unrelated edits.
async function move(db, user, extra, body, action) {
  const undo = action === "undo";
  if (undo && (!extra.rescue || extra.rescue.id !== body.undoId))
    conflict("There is no matching rescue to undo.");
  const moves = undo ? extra.rescue.moves : body.moves;
  check(
    Array.isArray(moves) && moves.length >= 1 && (undo || moves.length <= 100),
    "Choose between 1 and 100 tasks.",
  );
  if (action === "week") check(moves.length === 1);
  const selected = new Set(moves.map((m) => m?.id));
  check(selected.size === moves.length && [...selected].every((id) => typeof id === "string"));
  const { rows } = await db.query(
    "SELECT t.id,t.time_block AS block,coalesce(t.estimate_minutes,25) AS minutes FROM tasks t JOIN lists l ON l.id=t.list_id WHERE l.user_id=$1 AND NOT t.done",
    [user],
  );
  const owned = new Map(rows.map((t) => [t.id, t]));
  const { rows: events } = await db.query(
    "SELECT to_char(day,'YYYY-MM-DD') AS day,starts AS start,ends AS end FROM planner_entries WHERE kind='event' AND user_id=$1",
    [user],
  );
  const reserved = [
    ...events,
    ...rows.filter((t) => t.block && !selected.has(t.id)).map((t) => t.block),
  ];
  const changes = [];
  for (const raw of moves) {
    const task = owned.get(raw.id);
    if (!task) conflict("A selected task is unavailable. Reopen the plan.");
    if (undo && !equal(raw.after, task.block))
      conflict("A scheduled task has moved since then. Its newer schedule has been kept.");
    const next = undo ? raw.before : raw;
    const block = next === null ? null : cleanBlock(next);
    if (block) {
      const pause = block.resume ? minute(block.resume) - minute(block.breakAt) : 0;
      if (minute(block.end) - minute(block.start) - pause !== task.minutes)
        conflict("The task duration changed. Check the time slot.");
      if (reserved.some((e) => block.day === e.day && block.start < e.end && block.end > e.start))
        conflict("This time is occupied. No changes were made.");
      reserved.push(block);
    }
    changes.push({ id: task.id, before: task.block, after: block });
  }
  const { rowCount } = await db.query(
    `UPDATE tasks t SET time_block=m.block FROM lists l,jsonb_to_recordset($2::jsonb) m(id uuid,block jsonb)
 WHERE t.list_id=l.id AND l.user_id=$1 AND t.id=m.id AND NOT t.done`,
    [user, JSON.stringify(changes.map((m) => ({ id: m.id, block: m.after })))],
  );
  if (rowCount !== changes.length) conflict();
  if (undo) delete extra.rescue;
  if (action === "rescue") extra.rescue = { id: randomUUID(), moves: changes, at: Date.now() };
}
const finite = (x) => Number.isFinite(x) && x >= 0 && x <= 1e12;
function goal(extra, body) {
  const goals = (extra.goals ||= []);
  const existing = goals.find((g) => g.id === body.id);
  if (body.id && !existing) conflict("Goal unavailable. Reopen Life Goals.");
  if (body.action === "delete") {
    check(!!existing);
    extra.goals = goals.filter((g) => g !== existing);
    return;
  }
  if (body.action === "progress") {
    check(
      existing && finite(body.value) && body.value <= existing.target,
      "Enter a value between zero and the target.",
    );
    existing.value = body.value;
    existing.history = [{ at: Date.now(), value: body.value }, ...existing.history].slice(0, 30);
    return;
  }
  if (body.action === "milestone") {
    check(
      existing &&
        Number.isInteger(body.index) &&
        existing.milestones[body.index] &&
        typeof body.done === "boolean",
    );
    existing.milestones[body.index].done = body.done;
    return;
  }
  check(body.action === "save" && (existing || goals.length < 50), "You can track up to 50 goals.");
  check(
    ["Education", "Career", "Health", "Finance", "Personal", "Spiritual", "Other"].includes(
      body.category,
    ),
  );
  check(
    finite(body.target) && body.target > 0 && finite(body.value) && body.value <= body.target,
    "Enter a positive target and a current value up to that target.",
  );
  check(Array.isArray(body.milestones) && body.milestones.length <= 20, "Use up to 20 milestones.");
  const milestones = body.milestones.map((label) => textField(label, "milestone", 100));
  check(new Set(milestones).size === milestones.length, "Give each milestone a distinct name.");
  const history = existing?.history || [];
  if (existing?.value !== body.value) history.unshift({ at: Date.now(), value: body.value });
  const updated = {
    id: existing?.id || randomUUID(),
    name: textField(body.name, "goal", 80),
    category: body.category,
    unit: textField(body.unit, "unit", 25),
    target: body.target,
    value: body.value,
    due: validDate(body.due),
    history: history.slice(0, 30),
    milestones: milestones.map((label) => ({
      label,
      done: existing?.milestones.some((m) => m.label === label && m.done) || false,
    })),
  };
  if (existing) Object.assign(existing, updated);
  else goals.unshift(updated);
}
export function sixRoutes(router, write) {
  for (const action of ["week", "rescue", "undo", "life", "mode", "resume"]) {
    router.post(
      "/studio/" + action,
      write(async (db, user, _, body) => {
        const {
          rows: [row],
        } = await db.query("SELECT studio_extras FROM users WHERE id=$1", [user]);
        const extra = row.studio_extras || {};
        if (action === "life") goal(extra, body);
        else if (action === "mode") {
          check(
            typeof body.mode === "string" && Object.hasOwn(modes, body.mode),
            "Choose a workspace.",
          );
          extra.mode = body.mode;
        } else if (action === "resume") {
          const entries = extra.journal || [];
          if (body.remove) {
            check(typeof body.remove === "string");
            extra.journal = entries.filter((j) => j.id !== body.remove);
          } else {
            let label = "Quiet time";
            if (body.taskId) {
              const {
                rows: [task],
              } = await db.query(
                "SELECT label FROM tasks t JOIN lists l ON l.id=t.list_id WHERE l.user_id=$1 AND t.id::text=$2",
                [user, body.taskId],
              );
              if (!task) conflict("That task is no longer available.");
              label = task.label;
            }
            extra.journal = [
              {
                id: randomUUID(),
                taskId: body.taskId || null,
                label,
                note: textField(body.note, "next step", 350),
                at: Date.now(),
              },
              ...entries,
            ].slice(0, 30);
          }
        } else await move(db, user, extra, body, action);
        if (action !== "week")
          await db.query("UPDATE users SET studio_extras=$2 WHERE id=$1", [user, extra]);
        return null;
      }),
    );
  }
}
