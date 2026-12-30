import test from "node:test";
import assert from "node:assert/strict";
import { monday, rescue, weekSlot, quadrant, blockLabel } from "../frontend/assets/six-model.js";
test("Daily rescue respects fixed work, calendar, priorities, buffer, midnight and split breaks", () => {
  const day = "2028-12-31";
  const tasks = [
    { id: "later", estimate: 25 },
    { id: "urgent", estimate: 60, priority: "high", dueDate: day },
    { id: "fixed", block: { day, start: "09:00", end: "09:15" } },
  ];
  const spec = {
    day,
    tasks,
    events: [{ day, start: "09:15", end: "10:00", kind: "event" }],
    selected: new Set(["urgent", "later"]),
    split: true,
    start: 540,
    limit: 150,
    gap: 5,
  };
  const { moves } = rescue(spec);
  assert.deepEqual(
    moves.map((m) => m.day),
    [day, "2029-01-01"],
  );
  assert.equal(blockLabel(moves[0]), "10:00–10:30 / 10:40–11:10");
  assert.equal(moves[1].start, "09:00");
  assert.equal(monday(day), "2028-12-25");
  assert.equal(quadrant(tasks[1], day), "do");
  assert.equal(rescue({ ...spec, start: 1440 }).moves[0].day, "2029-01-01");
  assert.throws(() => weekSlot(day, "23:50", tasks[0]));
  assert.equal(tasks[0].block, undefined);
});
