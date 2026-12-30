import { test } from "node:test";
import assert from "node:assert/strict";
import { propose, candidates } from "../frontend/assets/plan.js";
const day = "2027-04-12";
const fixed = (start, end) => ({ kind: "event", day, start, end });
const task = (id, estimate, priority = "medium", dueDate = day) => ({
  id,
  estimate,
  priority,
  dueDate,
});
test("Planner ranks deadlines, fills gaps around overlapping events and leaves long tasks open", () => {
  const tasks = [
    task("later", 10, "low", "2027-04-14"),
    task("high", 30, "high"),
    task("short", 15),
    task("late", 45, "low", "2027-04-10"),
    task("huge", 200),
  ];
  const events = [
    fixed("08:30", "09:10"),
    fixed("09:40", "09:55"),
    fixed("09:30", "10:00"),
    fixed("11:45", "13:00"),
  ];
  const opts = { tasks, events, day, start: "09:00", end: "11:30", gap: 5 };
  const before = structuredClone(opts);
  const draft = propose(opts);
  assert.equal(draft.available, 110);
  assert.deepEqual(draft.blocks, [
    { id: "short", start: "09:10", end: "09:25" },
    { id: "late", start: "10:00", end: "10:45" },
    { id: "high", start: "10:50", end: "11:20" },
  ]);
  assert.deepEqual(
    draft.waiting.map((t) => t.id),
    ["huge", "later"],
  );
  assert.deepEqual(opts, before);
});
test("Replanning picks up unfinished tasks but does not take a future reservation or completed task", () => {
  const tasks = [
    { ...task("later", 20), block: { day: "2027-04-19" } },
    { ...task("done", 5), done: true },
    { ...task("missed", 10, "low", null), block: { day: "2027-04-11" } },
    task("today", 5, "high"),
  ];
  assert.deepEqual(
    candidates(tasks, day).map((t) => t.id),
    ["missed", "today"],
  );
  assert.deepEqual(
    propose({ tasks, events: [fixed("09:00", "11:00")], day, start: "09:30", end: "10:00" }).blocks,
    [],
  );
});
