import test from "node:test";
import assert from "node:assert/strict";
import { nextDue, remindersFor } from "../frontend/assets/schedule.js";

test("Repeats preserve the intended calendar day across weekends, leap years and short months", () => {
  assert.equal(nextDue("2026-12-31", "daily"), "2027-01-01");
  assert.equal(nextDue("2026-12-11", "weekdays"), "2026-12-14");
  assert.equal(nextDue("2026-12-12", "weekdays"), "2026-12-14");
  assert.equal(nextDue("2026-12-13", "weekdays"), "2026-12-14");
  assert.equal(nextDue("2026-12-11", "weekly"), "2026-12-18");
  assert.equal(nextDue("2026-12-24", "fortnightly"), "2027-01-07");
  assert.equal(nextDue("2027-01-31", "monthly"), "2027-02-28");
  assert.equal(nextDue("2027-02-28", "monthly", 31), "2027-03-31");
  assert.equal(nextDue("2024-02-29", "yearly"), "2025-02-28");
  assert.equal(nextDue("2027-02-28", "yearly", 29), "2028-02-29");
  assert.equal(nextDue("9999-12-31", "daily"), null);
  assert.equal(nextDue("2026-12-31", "none"), null);
});

test("Reminder groups honor dismissal, completion and the exact snooze boundary", () => {
  const now = Date.parse("2026-12-09T09:00:00Z");
  const task = (id, extra = {}, done = false) => ({
    id,
    done,
    schedule: { reminder: { at: new Date(now).toISOString(), ...extra } },
  });
  const tasks = [
    task(1),
    task(2, { dismissed: true }),
    task(3, { snoozedUntil: new Date(now + 600000).toISOString() }),
    task(4, {}, true),
    task(5, { at: new Date(now - 60000).toISOString() }),
    { id: 6 },
  ];
  const current = remindersFor(tasks, now);
  assert.deepEqual(
    current.due.map((x) => x.task.id),
    [5, 1],
  );
  assert.deepEqual(
    current.upcoming.map((x) => x.task.id),
    [3],
  );
  assert.deepEqual(
    current.dismissed.map((x) => x.task.id),
    [2],
  );
  assert.equal(remindersFor(tasks, now + 600000).due.length, 3);
});
