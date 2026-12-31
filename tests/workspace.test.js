import test from "node:test";
import assert from "node:assert/strict";
import { instant, plannedDue, reminderPreview, zonedParts } from "../frontend/assets/dates.js";
import { selectTasks } from "../frontend/assets/model.js";
import { shift } from "../frontend/assets/intelligence.js";
test("Lagos midnight, year rollover, reminders and plan-relative dates", () => {
  const zone = "Africa/Lagos",
    day = "2026-12-30",
    plan = "2026-12-31";
  const time = instant(day, "23:59", zone);
  assert.equal(time, Date.parse("2026-12-30T22:59Z"));
  assert.equal(zonedParts(time + 60000, zone).day, plan);
  assert.equal(shift(day, 7), "2027-01-06");
  assert.equal(plannedDue(day, plan), "Due before plan · 30 Dec");
  assert.equal(plannedDue(plan, plan), "Due on plan day · 31 Dec");
  assert.equal(reminderPreview("2027-01-01", 1, "08:30", zone).ms, Date.parse("2026-12-31T07:30Z"));
});
test("Missing and repeated local times match PostgreSQL reminder policy", () => {
  assert.ok(Number.isNaN(instant("2026-03-08", "02:30", "America/New_York")));
  assert.equal(instant("2026-11-01", "01:30", "America/New_York"), Date.parse("2026-11-01T06:30Z"));
});
test("List, due, priority, completion and text filters intersect", () => {
  const a = {
    listId: "a",
    label: "Draft",
    priority: "high",
    done: false,
    dueDate: "2026-12-30",
    subtasks: [{ label: "read" }],
  };
  assert.deepEqual(
    selectTasks(
      [a, { ...a, done: true }, { ...a, listId: "b" }, { ...a, priority: "low" }],
      { view: "a", status: "Open", priority: "high", date: "today", query: "REA" },
      a.dueDate,
    ),
    [a],
  );
});
