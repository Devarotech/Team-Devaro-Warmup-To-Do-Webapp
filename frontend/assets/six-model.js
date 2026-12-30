import { minute, clock } from "./plan.js";
import { shift } from "./intelligence.js";
import { widgets } from "./widgets.js";

export const modes = {
  custom: {
    name: "My layout",
    text: "Keep your current widget choices.",
    symbol: "sliders-horizontal",
  },
  student: {
    name: "Student",
    text: "Study sessions, assignments and deadlines.",
    list: "Assignments",
    prompt: "Review a lecture",
    symbol: "calendar-check",
    panes: ["overview-tasks", "timer", "deadlines", "agenda", "notes", "habits"],
  },
  professional: {
    name: "Professional",
    text: "Meetings, projects and focus time.",
    list: "Work",
    prompt: "Prepare for a meeting",
    symbol: "team",
    panes: ["agenda", "mini-calendar", "timer", "overview-tasks", "notes", "deadlines"],
  },
  founder: {
    name: "Entrepreneur",
    text: "Client work, milestones and priorities.",
    list: "Business",
    prompt: "Follow up with a client",
    symbol: "chart",
    panes: ["overview-tasks", "deadlines", "notes", "agenda", "timer", "habits"],
  },
  personal: {
    name: "Personal",
    text: "Build routines and follow through on life goals.",
    list: "Personal",
    prompt: "Plan a weekly routine",
    symbol: "sun",
    panes: ["habits", "weather", "overview-tasks", "agenda", "timer", "notes", "player"],
  },
  minimal: {
    name: "Minimal",
    text: "Just your task list and focus timer.",
    list: "Today",
    prompt: "Choose one important task",
    symbol: "circle-check",
    panes: ["overview-tasks", "timer"],
  },
};
export function modeLayout(data) {
  const panes = modes[data.extras?.mode]?.panes;
  const base = data.layout;
  if (!panes && !base && !data.extras?.mode) return null;
  const all = Object.keys(widgets);
  if (!panes)
    return (
      base || {
        order: all,
        hidden: [],
        palette: document.documentElement.dataset.theme === "dark" ? "midnight" : "arctic",
        scene: "glow",
      }
    );
  const hidden = all.filter((k) => !panes.includes(k));
  return {
    palette:
      base?.palette || (document.documentElement.dataset.theme === "dark" ? "midnight" : "arctic"),
    scene: base?.scene || "glow",
    compact: base?.compact,
    order: [...panes, ...hidden],
    hidden,
    wide: [],
  };
}
export function quadrant(t, today) {
  if (t.quadrant) return t.quadrant;
  const urgent = t.dueDate && t.dueDate <= today;
  const important = t.starred || t.priority === "high";
  return important ? (urgent ? "do" : "plan") : urgent ? "delegate" : "drop";
}
export function monday(day) {
  return shift(day, -((new Date(day + "T12:00").getDay() + 6) % 7));
}
export function blockLabel(b) {
  if (!b) return "Unscheduled";
  return b.start + "–" + (b.breakAt ? b.breakAt + " / " + b.resume + "–" : "") + b.end;
}
// Retain the original slots of tasks that do not fit. Retrying with these
// slots fixed prevents a short replacement from taking another task's time.
export function rescue({ tasks, events, day, start, limit, selected, split, gap }) {
  const tomorrow = shift(day, 1);
  const score = (t) =>
    (t.dueDate && t.dueDate <= day ? 100 : 0) +
    (t.starred ? 35 : 0) +
    ({ high: 50, medium: 20, low: 0 }[t.priority] || 0) +
    (t.block ? 10 : 0);
  let queue = tasks
    .filter((t) => !t.done && selected.has(t.id))
    .sort(
      (a, b) =>
        score(b) - score(a) ||
        (a.dueDate || "9999").localeCompare(b.dueDate || "9999") ||
        a.position - b.position,
    );
  const waiting = [];
  while (queue.length) {
    const movable = new Set(queue.map((t) => t.id)),
      slots = [];
    const reserved = events
      .filter((e) => e.kind === "event")
      .concat(tasks.filter((t) => !t.done && t.block && !movable.has(t.id)).map((t) => t.block));
    for (const [key, from, until] of [
      [day, start, Math.min(start + limit, 1439)],
      [tomorrow, 540, 1080],
    ]) {
      let cursor = from;
      for (const block of reserved
        .filter((b) => b.day === key)
        .sort((a, b) => a.start.localeCompare(b.start))) {
        if (minute(block.start) > cursor)
          slots.push({ day: key, at: cursor, end: Math.min(minute(block.start), until) });
        cursor = Math.max(cursor, minute(block.end));
        if (cursor >= until) break;
      }
      if (cursor < until) slots.push({ day: key, at: cursor, end: until });
    }
    const moves = [],
      missed = [];
    for (const t of queue) {
      const length = t.estimate ?? 25;
      const rest = split && length >= 45 ? 10 : 0;
      const slot = slots.find((s) => s.at + length + rest <= s.end);
      if (!slot) {
        missed.push(t);
        continue;
      }
      const move = {
        id: t.id,
        day: slot.day,
        start: clock(slot.at),
        end: clock(slot.at + length + rest),
      };
      if (rest) {
        move.breakAt = clock(slot.at + Math.floor(length / 2));
        move.resume = clock(minute(move.breakAt) + rest);
      }
      slot.at += length + rest + gap;
      moves.push(move);
    }
    if (!missed.length) return { moves, waiting };
    waiting.push(...missed);
    queue = queue.filter((t) => !missed.includes(t));
  }
  return { moves: [], waiting };
}
export function weekSlot(day, start, task) {
  const end = minute(start) + (task.estimate || 25);
  if (!Number.isFinite(end) || end > 1439)
    throw Error("Choose an earlier time so the task finishes on the same day.");
  return { id: task.id, day, start, end: clock(end) };
}
export const phases = [
  ["todo", "To do"],
  ["doing", "In progress"],
  ["review", "In review"],
  ["done", "Done"],
];
export const matrix = [
  ["do", "Do now", "Urgent and important"],
  ["plan", "Schedule", "Important, less urgent"],
  ["delegate", "Delegate", "Urgent, less important"],
  ["drop", "Reconsider", "Less urgent and less important"],
];
