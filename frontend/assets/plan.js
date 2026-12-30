// Use local calendar minutes just like Studio events. A proposal never mutates
// its inputs. The user can adjust their window before accepting it.
export const minute = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
export const clock = (value) =>
  [Math.floor(value / 60), value % 60].map((n) => String(n).padStart(2, "0")).join(":");
export const nowMinutes = () => {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
};
const rank = { high: 0, medium: 1, low: 2 };
export const effortOf = (t) =>
  t.effort || ((t.estimate ?? 25) <= 15 ? "low" : (t.estimate ?? 25) >= 45 ? "high" : "medium");
export const energyChoices = [
  ["auto", "Balanced"],
  ["low", "Low energy"],
  ["medium", "Steady energy"],
  ["high", "High energy"],
];
export function energyFit(task, energy) {
  if (!energy || energy === "auto") return 0;
  return 2 - Math.abs(rank[effortOf(task)] - rank[energy]);
}
export function candidates(tasks, day, energy) {
  const group = (t) =>
    t.block?.day === day
      ? 0
      : t.block?.day < day || (t.dueDate && t.dueDate < day)
        ? 1
        : t.dueDate === day
          ? 2
          : t.starred
            ? 3
            : t.dueDate
              ? 4
              : 5;
  return tasks
    .filter((t) => !t.done && (!t.block || t.block.day <= day))
    .sort(
      (a, b) =>
        group(a) - group(b) ||
        energyFit(b, energy) - energyFit(a, energy) ||
        rank[a.priority] - rank[b.priority] ||
        Number(b.starred) - Number(a.starred) ||
        (a.dueDate || "9999").localeCompare(b.dueDate || "9999") ||
        a.position - b.position,
    );
}
export function propose({ tasks, events, day, start, end, gap = 5, energy }) {
  const first = minute(start),
    last = minute(end);
  const fixed = events
    .filter((e) => e.day === day && e.kind === "event")
    .map((e) => [minute(e.start), minute(e.end)])
    .sort((a, b) => a[0] - b[0]);
  // A short task may still fit in a gap skipped by a longer, higher ranked task.
  const free = [];
  let cursor = first;
  for (const [s, e] of fixed) {
    if (s > cursor) free.push([cursor, Math.min(last, s)]);
    cursor = Math.max(cursor, e);
    if (cursor >= last) break;
  }
  if (cursor < last) free.push([cursor, last]);
  const available = free.reduce((sum, [s, e]) => sum + e - s, 0);
  const blocks = [],
    waiting = [];
  for (const t of candidates(tasks, day, energy)) {
    const minutes = t.estimate ?? 25;
    const slot = free.find(([s, e]) => s + minutes <= e);
    if (!slot) {
      waiting.push(t);
      continue;
    }
    blocks.push({ id: t.id, start: clock(slot[0]), end: clock(slot[0] + minutes) });
    slot[0] += minutes + gap;
  }
  blocks.sort((a, b) => a.start.localeCompare(b.start));
  return { blocks, waiting, available };
}
