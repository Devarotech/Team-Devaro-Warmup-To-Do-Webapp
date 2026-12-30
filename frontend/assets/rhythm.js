import { clock, minute, energyFit } from "./plan.js";
import { todayKey } from "./model.js";
import { shift, report } from "./intelligence.js";

// A recommendation never reschedules a task. Protect calendar events and the
// next planned task even if a user reports more time than their calendar permits.
export function recommend(tasks, entries, now = new Date(), energy = "auto", budget = 60) {
  const day = todayKey(now),
    at = now.getHours() * 60 + now.getMinutes();
  const open = tasks.filter((t) => !t.done);
  const blocks = open.filter((t) => t.block?.day === day);
  const calendar = entries.filter((e) => e.day === day && e.kind === "event" && minute(e.end) > at);
  const busy = calendar.find((e) => minute(e.start) <= at);
  const active = blocks.find((t) => minute(t.block.start) <= at && minute(t.block.end) > at);
  const stops = [...calendar, ...blocks.map((t) => t.block)]
    .map((e) => minute(e.start))
    .filter((m) => m > at);
  const minutes = busy ? 0 : Math.min(budget, Math.min(1440, ...stops) - at);
  if (busy) return { minutes, busy, options: [] };
  if (active)
    return {
      minutes,
      options: [{ task: active, reason: "Scheduled now · until " + active.block.end }],
    };
  const options = open
    .filter(
      (t) =>
        (!t.block || t.block.day < day || (t.block.day === day && minute(t.block.end) <= at)) &&
        (t.estimate ?? 25) <= minutes,
    )
    .map((task) => {
      const overdue = task.dueDate && task.dueDate < day,
        due = task.dueDate === day;
      const match = energyFit(task, energy);
      const score =
        (overdue ? 120 : due ? 75 : task.dueDate === shift(day, 1) ? 15 : 0) +
        ({ high: 25, medium: 10, low: 0 }[task.priority] || 0) +
        (task.starred ? 10 : 0) +
        (task.block ? 15 : 0) +
        match * 20;
      const reason = [
        overdue
          ? "Overdue"
          : due
            ? "Due today"
            : task.block
              ? "Missed time block"
              : task.priority === "high"
                ? "High priority"
                : task.starred
                  ? "Starred"
                  : null,
        match === 2 ? "Matches your energy" : null,
        (task.estimate ?? 25) + " min",
      ]
        .filter(Boolean)
        .join(" · ");
      return { task, score, reason };
    })
    .sort(
      (a, b) =>
        b.score - a.score ||
        (a.task.dueDate || "9999").localeCompare(b.task.dueDate || "9999") ||
        a.task.position - b.task.position,
    );
  return { minutes, options };
}
export function freeWindows(tasks, entries, day, start = 540, end = 1080) {
  const fixed = entries
    .filter((e) => e.day === day && e.kind === "event")
    .concat(tasks.filter((t) => t.block?.day === day && !t.done).map((t) => t.block))
    .sort((a, b) => a.start.localeCompare(b.start));
  let next = start;
  const windows = [];
  for (const f of fixed) {
    const from = minute(f.start),
      to = minute(f.end);
    if (from >= end) break;
    if (from > next) windows.push({ start: clock(next), end: f.start, minutes: from - next });
    next = Math.max(next, to);
  }
  if (next < end) windows.push({ start: clock(next), end: clock(end), minutes: end - next });
  return windows;
}
export function trends(data, tasks, now = new Date()) {
  const weeks = Array.from({ length: 8 }, (_, i) => report(data, tasks, now, i - 7));
  const sum = (rows, key) => rows.reduce((a, b) => a + b[key], 0);
  const current = weeks.slice(4),
    prior = weeks.slice(0, 4),
    days = current.flatMap((r) => r.days);
  const start = days[0].key,
    today = todayKey(now);
  const done = tasks.filter(
    (t) =>
      t.done &&
      t.completedAt &&
      todayKey(new Date(t.completedAt)) >= start &&
      todayKey(new Date(t.completedAt)) <= today,
  );
  const timed = done.filter((t) => t.dueDate);
  const punctual = timed.filter((t) => todayKey(new Date(t.completedAt)) <= t.dueDate).length;
  const byList = data.lists
    .map((l) => ({
      name: l.name,
      done: done.filter((t) => t.listId === l.id).length,
      late: l.tasks.filter((t) => !t.done && t.dueDate && t.dueDate < today).length,
    }))
    .filter((l) => l.done || l.late)
    .sort((a, b) => b.done - a.done || b.late - a.late);
  const hours = Array(12).fill(0);
  for (const task of done) hours[Math.floor(new Date(task.completedAt).getHours() / 2)]++;
  const peak = hours.indexOf(Math.max(...hours)) * 2;
  return {
    weeks: current,
    days,
    done: done.length,
    prior: sum(prior, "done"),
    focus: sum(current, "focus"),
    priorFocus: sum(prior, "focus"),
    timed: timed.length,
    punctual,
    active: days.filter((d) => d.done > 0).length,
    byList,
    peak: done.length >= 3 ? clock(peak * 60) + " – " + clock(((peak + 2) % 24) * 60) : null,
  };
}
export function dailyBrief(data, tasks, now, morning) {
  const today = todayKey(now),
    day = morning ? today : shift(today, 1);
  const at = morning ? Math.max(now.getHours() * 60 + now.getMinutes(), 540) : 540;
  const windows = freeWindows(tasks, data.planner, day, at);
  const best = windows.slice().sort((a, b) => b.minutes - a.minutes)[0];
  const due = tasks
    .filter((t) => !t.done && t.dueDate && t.dueDate <= day && !t.block)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const estimate = due.reduce((total, t) => total + (t.estimate ?? 25), 0);
  const events = data.planner
    .filter((e) => e.day === day && e.kind === "event" && minute(e.end) > at)
    .sort((a, b) => a.start.localeCompare(b.start));
  const total = windows.reduce((n, w) => n + w.minutes, 0);
  const previous = data.reviews?.find(
    (r) =>
      r.day === (morning ? shift(today, -1) : today) &&
      r.period === (morning ? "evening" : "morning"),
  );
  const win = tasks
    .filter((t) => t.done && t.completedAt && todayKey(new Date(t.completedAt)) === today)
    .sort((a, b) => Date.parse(b.completedAt) - Date.parse(a.completedAt))[0];
  return { total, best, due, estimate, next: events[0], previous, win, day };
}
