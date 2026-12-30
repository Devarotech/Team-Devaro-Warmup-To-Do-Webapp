import { todayKey } from "./model.js";
import { clock, minute, propose } from "./plan.js";

export function shift(key, n) {
  const d = new Date(key + "T12:00");
  d.setDate(d.getDate() + n);
  return todayKey(d);
}
const weekdays = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
function dateFrom(text, today) {
  const match = text.match(
    /\b(?:on |by |due )?(?:(next) )?(today|tomorrow|sunday|monday|tuesday|wednesday|thursday|friday|saturday|\d{4}-\d{2}-\d{2})\b/i,
  );
  if (!match) return {};
  const day = match[2].toLowerCase();
  const n = weekdays.indexOf(day);
  if (n >= 0) {
    const delta = (n - new Date(today + "T12:00").getDay() + 7) % 7;
    return { weekday: true, match: match[0], key: shift(today, delta || (match[1] ? 7 : 0)) };
  }
  if (day === "today" || day === "tomorrow")
    return { match: match[0], key: shift(today, Number(day === "tomorrow")) };
  if (!Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day)
    throw Error("Check the calendar date.");
  return { match: match[0], key: day };
}
function timeFrom(text) {
  const m = text.match(
    /\b(?:(?:at|by|from|for)\s+)(\d{1,2})(?::(\d\d))?\s*(am|pm)?\b(?!\s*(?:h(?:ours?|rs?)?|m(?:in(?:ute)?s?)?)\b)/i,
  );
  if (!m) return {};
  let hour = Number(m[1]);
  const mins = Number(m[2] || 0);
  if (mins > 59 || hour > 23 || (m[3] && (hour < 1 || hour > 12)))
    throw Error("Check the time, for example 10 am or 15:30.");
  if (m[3]) hour = (hour % 12) + (m[3].toLowerCase() === "pm" ? 12 : 0);
  return { match: m[0], value: clock(hour * 60 + mins) };
}

// A deliberately small grammar. No network calls or automatic writes.
export function understand(source, now = new Date()) {
  const today = todayKey(now);
  const [main, work] = source
    .trim()
    .replace(/[.!]+$/, "")
    .split(/\s+and\s+(?:schedule|block|reserve|set aside)\s+/i, 2);
  let label = main.replace(
    /^(?:please\s+)?(?:remind me to|create (?:a )?task(?: to)?|add (?:a )?task(?: to)?|schedule|block|add)\s+/i,
    "",
  );
  const when = dateFrom(label, today);
  if (when.match) label = label.replace(when.match, "");
  const time = timeFrom(label);
  if (time.match) label = label.replace(time.match, "");
  const words = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight"];
  const length = (work || label).match(
    /\b(?:for\s+)?(\d+|one|two|three|four|five|six|seven|eight)\s*(hours?|hrs?|h|minutes?|mins?|m)\b/i,
  );
  let estimate = 25;
  if (length) {
    estimate =
      (Number(length[1]) || words.indexOf(length[1].toLowerCase())) *
      (/^h/i.test(length[2]) ? 60 : 1);
    if (estimate < 5 || estimate > 480) throw Error("Use a duration between 5 and 480 minutes.");
    if (!work) label = label.replace(length[0], "");
  }
  const priority = label.match(/\b(high priority|urgent|low priority|medium priority)\b/i);
  if (priority) label = label.replace(priority[0], "");
  const repeat = label.match(/\b(every day|daily|every week|weekly|every month|monthly)\b/i);
  if (repeat) label = label.replace(repeat[0], "");
  label = label
    .replace(/^\s*(?:to|for|on)\s+/i, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[,;:\s-]+$/, "");
  if (!label)
    throw Error("Include the task name, for example “Read chapter two tomorrow at 4 pm”.");
  const schedule = !!work || /^(?:please )?(?:schedule|block)\b/i.test(main);
  let dueDate =
    when.key || (time.value || repeat || schedule || /remind me/i.test(main) ? today : "");
  const reminder = time.value || (/remind me/i.test(main) ? "09:00" : "");
  // A weekday that has passed refers to the next occurrence. Preserve explicit dates.
  if (
    when.weekday &&
    dueDate === today &&
    ((work && dateFrom(work, today).key > today) ||
      (reminder && +new Date(today + "T" + reminder) <= +now))
  )
    dueDate = shift(today, 7);
  if (!when.key && reminder && +new Date(today + "T" + reminder) <= +now) dueDate = shift(today, 1);
  const workDay = schedule ? (work ? dateFrom(work, today).key || today : dueDate) : "";
  const start = work ? timeFrom(work).value : time.value;
  return {
    label,
    estimate,
    dueDate,
    priority: priority
      ? /^low/i.test(priority[0])
        ? "low"
        : /^medium/i.test(priority[0])
          ? "medium"
          : "high"
      : "medium",
    reminder,
    repeat: !repeat
      ? "none"
      : /week/i.test(repeat[0])
        ? "weekly"
        : /month/i.test(repeat[0])
          ? "monthly"
          : "daily",
    workDay,
    start: schedule ? start || "" : "",
  };
}
export function occupied(tasks, events) {
  return events.concat(
    tasks.filter((t) => !t.done && t.block).map((t) => ({ ...t.block, kind: "event" })),
  );
}
export function freeSlot(day, estimate, events, now = new Date()) {
  const start =
    day === todayKey(now)
      ? Math.max(540, Math.ceil((now.getHours() * 60 + now.getMinutes() + 1) / 5) * 5)
      : 540;
  if (start >= 1260 || day < todayKey(now)) return "";
  return (
    propose({ tasks: [{ id: "new", estimate }], events, day, start: clock(start), end: "21:00" })
      .blocks[0]?.start || ""
  );
}

export function recoveryPlan(tasks, events, focusId, now = new Date()) {
  const today = todayKey(now),
    time = now.getHours() * 60 + now.getMinutes();
  const missed = tasks.filter(
    (t) =>
      !t.done &&
      t.id !== focusId &&
      t.block &&
      (t.block.day < today || (t.block.day === today && minute(t.block.end) <= time)),
  );
  const fixed = occupied(tasks, events),
    blocks = [];
  let waiting = missed;
  for (const day of [today, shift(today, 1)]) {
    if (!waiting.length || blocks.length === 12) break;
    const start = day === today ? Math.max(540, Math.ceil((time + 1) / 5) * 5) : 540;
    if (start >= 1080) continue;
    const proposed = propose({
      tasks: waiting,
      events: fixed,
      day,
      start: clock(start),
      end: "18:00",
    });
    blocks.push(...proposed.blocks.slice(0, 12 - blocks.length).map((b) => ({ ...b, day })));
    waiting = missed.filter((t) => !blocks.some((b) => b.id === t.id));
  }
  return { missed, blocks, waiting };
}

export function report(data, tasks, now = new Date(), offset = 0) {
  const key = todayKey(now),
    last = shift(key, offset * 7);
  const days = Array.from({ length: 7 }, (_, i) => ({
    key: shift(last, i - 6),
    done: 0,
    open: 0,
    focus: 0,
  }));
  const byKey = new Map(days.map((d) => [d.key, d]));
  const hours = Array(24).fill(0),
    counts = new Map();
  for (const t of tasks) {
    if (t.done && t.completedAt) {
      const date = new Date(t.completedAt),
        day = todayKey(date);
      counts.set(day, (counts.get(day) || 0) + 1);
      if (byKey.has(day)) {
        byKey.get(day).done++;
        hours[date.getHours()]++;
      }
    } else if (!t.done && byKey.has(t.dueDate)) byKey.get(t.dueDate).open++;
  }
  const intervals = [...(data.focusLog || [])],
    f = data.focus;
  if (f?.until && f.mode === "focus") intervals.push([f.until - f.left, Math.min(f.until, +now)]);
  for (const d of days) {
    const from = +new Date(d.key + "T00:00"),
      until = +new Date(shift(d.key, 1) + "T00:00");
    for (const [a, b] of intervals) d.focus += Math.max(0, Math.min(b, until) - Math.max(a, from));
  }
  const done = days.reduce((n, d) => n + d.done, 0),
    open = days.reduce((n, d) => n + d.open, 0);
  const focus = Math.floor(days.reduce((n, d) => n + d.focus, 0) / 60000);
  let streak = 0,
    record = 0,
    run = 0,
    best = 0,
    previous;
  for (const day of [...counts.keys()].sort()) {
    run = previous && shift(previous, 1) === day ? run + 1 : 1;
    previous = day;
    record = Math.max(record, run);
    best = Math.max(best, counts.get(day));
    if (day === key || day === shift(key, -1)) streak = run;
  }
  const goals = data.lists.filter((l) => l.goalDate);
  const total = tasks.filter((t) => t.done).length;
  const allFocus = Math.floor(intervals.reduce((v, [a, b]) => v + Math.max(0, b - a), 0) / 60000);
  const badges = [
    ["First step", "Complete a task", total, 1, "check"],
    ["On a roll", "Three days in a row", record, 3, "flame"],
    ["Deep work", "Focus for an hour", allFocus, 60, "clock-3"],
    ["High five", "Five tasks in one day", best, 5, "star"],
    [
      "Finish line",
      "Complete a goal",
      goals.filter((l) => l.tasks.length && l.openCount === 0).length,
      1,
      "flag",
    ],
    ["Steady pace", "Seven days in a row", record, 7, "trophy"],
  ];
  const peak = hours.indexOf(Math.max(...hours));
  const winner = days.reduce((a, b) => (a.done >= b.done ? a : b));
  return {
    days,
    done,
    open,
    focus,
    streak,
    record,
    best,
    goals,
    badges,
    peak: done ? clock(peak * 60) : null,
    winner: done ? winner.key : null,
    rate: done + open ? Math.round((done * 100) / (done + open)) : null,
  };
}
