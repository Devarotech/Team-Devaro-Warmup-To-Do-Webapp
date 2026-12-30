import test from "node:test";
import assert from "node:assert/strict";
import {
  understand,
  report,
  recoveryPlan,
  freeSlot,
  shift,
} from "../frontend/assets/intelligence.js";
const now = new Date("2026-12-30T14:30");
test("Assistant separates a deadline reminder from work on a different day", () => {
  assert.deepEqual(
    understand(
      "Remind me to submit my assignment on Friday at 10 AM and schedule two hours tomorrow to work on it.",
      now,
    ),
    {
      label: "submit my assignment",
      dueDate: "2027-01-01",
      priority: "medium",
      reminder: "10:00",
      workDay: "2026-12-31",
      estimate: 120,
      start: "",
      repeat: "none",
    },
  );
  const recurring = understand("Read for 20 minutes every day at 8 pm", now);
  assert.equal(recurring.reminder, "20:00");
  assert.equal(recurring.label, "Read");
  assert.equal(recurring.repeat, "daily");
  assert.equal(recurring.estimate, 20);
  assert.equal(understand("Schedule 45 minutes tomorrow to study", now).label, "study");
  assert.equal(understand("Urgent call on 2027-02-08 at 12 am", now).reminder, "00:00");
  assert.equal(understand("Urgent call on 2027-02-08 at 12 pm", now).priority, "high");
  assert.throws(() => understand("Remind me to call at 26:30", now));
  assert.throws(() => understand("Read for 900 minutes", now));
  assert.throws(() => understand("Read on 2027-02-29", now));
  assert.throws(() => understand("remind me to tomorrow", now));
});
test("Replanning keeps future blocks, active focus and meetings fixed and proposes only free time", () => {
  const day = "2026-12-30";
  const active = { id: "focus", block: { day, start: "12:00", end: "12:30" } };
  const fixed = { id: "later", block: { day, start: "15:00", end: "16:00" } };
  const late = { id: "missed", estimate: 60, block: { day, start: "08:00", end: "09:00" } };
  const long = { ...late, id: "long", estimate: 300 };
  const event = { kind: "event", day, start: "16:00", end: "16:30" };
  const tasks = [active, fixed, late, long, { ...late, id: "done", done: true }];
  const plan = recoveryPlan(tasks, [event], "focus", now);
  assert.deepEqual(plan.blocks, [
    { id: "missed", day, start: "16:30", end: "17:30" },
    { id: "long", day: shift(day, 1), start: "09:00", end: "14:00" },
  ]);
  assert.equal(late.block.start, "08:00");
  assert.equal(freeSlot(day, 440, [event], now), "");
  assert.equal(freeSlot(day, 60, [{ ...event, start: "14:00" }], now), "16:30");
});
test("Reports group local dates, split focus at midnight and respect streaks, pauses and empty weeks", () => {
  const day = "2026-12-30";
  const data = {
    lists: [],
    focusLog: [[+new Date(day + "T23:45"), +new Date("2026-12-31T00:15")]],
  };
  const finished = (key) => ({ done: true, completedAt: new Date(key + "T14:10").toISOString() });
  const tasks = [
    finished(day),
    finished(day),
    finished(shift(day, -1)),
    finished(shift(day, -2)),
    { dueDate: day },
  ];
  const current = new Date("2026-12-31T12:00");
  data.focus = { mode: "focus", until: +current + 10 * 60000, left: 25 * 60000 };
  const stats = report(data, tasks, current);
  assert.equal(stats.focus, 45);
  assert.equal(stats.days.at(-1).focus, 30 * 60000);
  assert.equal(stats.streak, 3);
  assert.equal(stats.best, 2);
  assert.equal(stats.rate, 80);
  assert.equal(stats.peak, "14:00");
  assert.equal(stats.badges[1][2], 3);
  data.focus.mode = "rest";
  assert.equal(report(data, tasks, current).focus, 30);
  assert.equal(report(data, tasks, new Date("2027-01-01T12:00")).streak, 0);
  assert.equal(report(data, tasks, current, -1).rate, null);
});
