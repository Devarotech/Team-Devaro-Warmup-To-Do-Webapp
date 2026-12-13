import test from "node:test";
import assert from "node:assert/strict";
import { todayKey, dateLabel, selectTasks, orderAfterMove } from "../frontend/assets/model.js";

const today = "2026-12-31";
const tasks = [
  {
    id: 1,
    label: "Talk",
    listId: "work",
    listName: "Work",
    priority: "high",
    done: false,
    dueDate: "2026-12-30",
  },
  {
    id: 2,
    label: "Notes",
    listId: "work",
    listName: "Work",
    priority: "medium",
    done: true,
    dueDate: "2026-12-30",
  },
  {
    id: 3,
    label: "Cook",
    listId: "home",
    listName: "Home",
    priority: "high",
    done: false,
    dueDate: "2027-01-01",
  },
  {
    id: 4,
    label: "Read",
    listId: "home",
    listName: "Home",
    priority: "low",
    done: false,
    dueDate: null,
  },
];
function matches(filters) {
  return selectTasks(
    tasks,
    { view: "all", status: "All", date: "", priority: "", query: "", ...filters },
    today,
  ).map((t) => t.id);
}
test("Calendar days and tomorrow stay correct at a year boundary", () => {
  assert.equal(todayKey(new Date(2026, 11, 31, 23, 59)), today);
  assert.equal(dateLabel(today, today), "Today");
  assert.equal(dateLabel("2027-01-01", today), "Tomorrow");
  assert.deepEqual(matches({ view: "overdue" }), [1]);
  assert.deepEqual(matches({ view: "upcoming" }), [3]);
  assert.deepEqual(matches({ date: "none" }), [4]);
});
test("Search combines list, date, completion and priority filters", () => {
  assert.deepEqual(matches({ priority: "high", query: "WORK" }), [1]);
  assert.deepEqual(
    matches({ view: "home", query: " coO ", date: "upcoming", status: "Open" }),
    [3],
  );
  assert.deepEqual(matches({ view: "work", status: "Done" }), [2]);
  assert.deepEqual(matches({ query: "no matching item" }), []);
  assert.deepEqual(orderAfterMove(tasks, 3, 1), [1, 4, 2, 3]);
  assert.deepEqual(
    tasks.map((t) => t.id),
    [1, 2, 3, 4],
  );
});
