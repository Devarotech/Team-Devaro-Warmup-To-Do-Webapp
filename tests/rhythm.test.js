import { test } from "node:test";
import assert from "node:assert/strict";
import { recommend, trends, dailyBrief, freeWindows } from "../frontend/assets/rhythm.js";
import { propose } from "../frontend/assets/plan.js";
const day = "2026-06-08",
  now = new Date(day + "T09:00");
const tasks = ["high", "medium", "low"].map((effort, i) => ({
  id: i,
  effort,
  listId: "a",
  position: i,
  priority: "medium",
  dueDate: day,
  estimate: 20,
}));
const event = { kind: "event", start: "09:30", end: "10:30", day };
test("Energy changes the proposed order without hiding deadlines or changing inputs", () => {
  for (const t of tasks) {
    const { blocks } = propose({
      tasks,
      events: [event],
      day,
      start: "09:00",
      end: "12:00",
      energy: t.effort,
    });
    assert.equal(blocks[0].id, t.id);
    assert.equal(blocks[1].start, "10:30");
    assert.equal(recommend(tasks, [event], now, t.effort, 60).options[0].task.id, t.id);
  }
  const past = { ...tasks[0], dueDate: "2026-06-07" };
  assert.equal(recommend([...tasks, past], [], now, "low", 30).options[0].task, past);
  assert.deepEqual(
    tasks.map((t) => t.id),
    [0, 1, 2],
  );
});
test("Next task respects available minutes, meetings, future blocks and active time", () => {
  assert.equal(recommend(tasks, [event], now, "high", 10).options.length, 0);
  assert.equal(recommend(tasks, [{ ...event, start: "08:00" }], now).options.length, 0);
  const future = { ...tasks[1], block: { day, start: "09:10", end: "09:29" } };
  const r = recommend([...tasks, future], [event], now);
  assert.equal(r.minutes, 10);
  assert.equal(r.options.length, 0);
  assert.equal(recommend([future], [], new Date(day + "T09:15")).options[0].task, future);
});
test("Briefings merge busy windows, carry a reflection forward and separate tomorrow", () => {
  const entries = [event, { ...event, start: "08:00", end: "10:00" }];
  const data = {
    planner: entries,
    reviews: [{ day: "2026-06-07", period: "evening", note: "Start small" }],
  };
  assert.deepEqual(freeWindows(tasks, entries, day), [
    { start: "10:30", end: "18:00", minutes: 450 },
  ]);
  const brief = dailyBrief(data, tasks, now, true);
  assert.equal(brief.previous.note, "Start small");
  assert.equal(brief.total, 450);
  assert.equal(brief.estimate, 60);
  assert.equal(dailyBrief(data, tasks, now, false).total, 540);
});
test("Analytics compare two independent 28-day windows and split focus across midnight", () => {
  const all = [...tasks, { ...tasks[1] }, { ...tasks[1] }];
  ["2026-06-08", "2026-06-07", "2026-05-12", "2026-05-11"].forEach((date, i) =>
    Object.assign(all[i], {
      done: true,
      completedAt: date + "T08:30:00",
      dueDate: i === 1 ? "2026-06-06" : day,
    }),
  );
  const data = {
    lists: [{ id: "a", name: "Lab", tasks: all }],
    focusLog: [[+new Date("2026-05-11T23:50"), +new Date("2026-05-12T00:15")]],
  };
  const t = trends(data, all, now);
  assert.equal(t.days.length, 28);
  assert.equal(t.done, 3);
  assert.equal(t.prior, 1);
  assert.equal(t.focus, 15);
  assert.equal(t.priorFocus, 10);
  assert.equal(t.punctual, 2);
  assert.equal(t.byList[0].done, 3);
  assert.equal(t.peak, "08:00 – 10:00");
});
