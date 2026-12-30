import { test } from "node:test";
import assert from "node:assert/strict";
import { googleFeed } from "../backend/calendar-sync.js";
import { answer, draftSteps } from "../frontend/assets/assistant.js";
import { upgradeSnapshot } from "../database/studio-tables.mjs";
test("Only direct Google iCal URLs are accepted", () => {
  const address =
    "https://calendar.google.com/calendar/ical/en.ng%23holiday%40group.v.calendar.google.com/public/basic.ics";
  assert.equal(googleFeed(address).href, address);
  const secret =
    "https://calendar.google.com/calendar/ical/calendar%40example.com/private-1234567890abcd/basic.ics";
  assert.equal(googleFeed(secret).href, secret);
  for (const invalid of [
    null,
    "",
    secret + "?id=123",
    secret.replace("https:", "http:"),
    secret.replace("google.com", "example.org"),
  ])
    assert.throws(() => googleFeed(invalid));
});
test("Availability and focus answers respect events and open tasks", () => {
  const now = new Date("2027-04-03T09:00"),
    day = "2027-04-03";
  const data = {
    lists: [],
    planner: [{ kind: "event", day, start: "08:00", end: "12:00", title: "Lecture" }],
  };
  const task = { id: 1, label: "Read", priority: "high", dueDate: day };
  assert.match(answer("When am I free for 45 minutes?", data, [task], now).text, /12:00 – 12:45/);
  assert.equal(answer("What should I focus on next?", data, [task], now).task.id, 1);
  assert.equal(answer("What is due today?", data, [task], now).lines.length, 2);
  assert.equal(answer("Read tomorrow", data, [task], now), null);
});
test("Assistant uses an installed local model or a checklist without downloading", async () => {
  let destroyed = false;
  const fallback = await draftSteps("Launch portfolio", {
    availability: async () => "downloadable",
    create() {
      throw Error("Should never run");
    },
  });
  assert.equal(fallback.source, "Checklist template");
  const result = await draftSteps("Write proposal", {
    availability: async () => "available",
    create: async () => ({
      prompt: async () => "1. Outline\n2. Draft\n3. Review",
      destroy() {
        destroyed = true;
      },
    }),
  });
  assert.deepEqual(result.steps, ["Outline", "Draft", "Review"]);
  assert.ok(destroyed);
});
test("Older preview databases upgrade without losing personal events", () => {
  const input = { planner_entries: [{ title: "Lecture" }] };
  const result = upgradeSnapshot(input);
  assert.deepEqual(result.studio_boards, []);
  assert.equal(result.planner_entries[0].imported, false);
  assert.equal(input.planner_entries[0].imported, undefined);
});
