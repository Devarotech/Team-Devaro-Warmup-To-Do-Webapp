import { RequestError } from "./validation.js";
import { frequencies, nextDue, reminderTime } from "../frontend/assets/schedule.js";

function invalid(message) {
  throw new RequestError(400, message);
}

// Accept the user's choices only. Delivery times, dismissal, snooze and the
// original monthly day are managed by the server under the account write lock.
export async function scheduleFor(db, spec, due, old, oldDue) {
  if (spec == null) return null;
  if (typeof spec !== "object" || Array.isArray(spec)) invalid("Choose a valid schedule.");
  if (!due) invalid("Choose a due date for repeating tasks and reminders.");
  const repeat = spec.repeat === undefined ? "none" : spec.repeat;
  if (typeof repeat !== "string" || !Object.hasOwn(frequencies, repeat))
    invalid("Choose a valid repeat interval.");
  const schedule = { repeat };
  const sameDate = due === oldDue;
  if (repeat === "monthly" || repeat === "yearly") {
    schedule.anchorDay = sameDate && old?.repeat === repeat ? old.anchorDay : Number(due.slice(-2));
  }
  if (spec.reminder != null) {
    const { time, daysBefore, zone } = spec.reminder;
    if (
      typeof time !== "string" ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) ||
      ![0, 1, 2, 7].includes(daysBefore)
    )
      invalid("Choose a valid reminder time and day.");
    if (typeof zone !== "string" || zone.length > 80 || !/^[A-Za-z0-9_+\/-]+$/.test(zone))
      invalid("Choose a valid reminder time zone.");
    const previous = old?.reminder;
    if (
      sameDate &&
      previous &&
      previous.time === time &&
      previous.zone === zone &&
      previous.daysBefore === daysBefore
    ) {
      schedule.reminder = previous;
    } else {
      // Apply calendar subtraction before converting to an instant, including
      // on a day when the UTC offset of the user's zone changes.
      const {
        rows: [result],
      } = await db.query(
        `SELECT (($1::date - $2::int) + $3::time) AT TIME ZONE name AS instant
         FROM pg_timezone_names WHERE name=$4`,
        [due, daysBefore, time, zone],
      );
      if (!result) invalid("Choose a valid reminder time zone.");
      schedule.reminder = { time, daysBefore, zone, at: result.instant.toISOString() };
    }
  }
  return repeat === "none" && !schedule.reminder ? null : schedule;
}

export async function nextOccurrence(db, task, scheduled) {
  if (!scheduled) return;
  const due = nextDue(task.due, scheduled.repeat, scheduled.anchorDay);
  if (!due) return;
  const next = await scheduleFor(db, scheduled, due);
  if (scheduled.anchorDay) next.anchorDay = scheduled.anchorDay;
  const steps = task.subtasks.map((step) => ({ ...step, done: false }));
  await db.query(
    `INSERT INTO tasks(list_id,label,due_date,priority,description,subtasks,schedule,estimate_minutes,effort)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [
      task.list_id,
      task.label,
      due,
      task.priority,
      task.description,
      JSON.stringify(steps),
      next,
      task.estimate_minutes,
      task.effort,
    ],
  );
}

export function reminderChange(task, action, now = Date.now()) {
  const current = task.schedule?.reminder;
  if (task.done || !current) invalid("This task has no active reminder.");
  const { time, daysBefore, zone, at } = current;
  const reminder = { time, daysBefore, zone, at };
  if (action === "dismiss") reminder.dismissed = true;
  else if (action === "snooze") {
    if (current.dismissed || reminderTime(current) > now)
      invalid("Only due reminders can be snoozed.");
    reminder.snoozedUntil = new Date(now + 10 * 60_000).toISOString();
  } else if (action !== "restore" || !current.dismissed) invalid("Choose a valid reminder action.");
  return { ...task.schedule, reminder };
}
