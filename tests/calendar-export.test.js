import test from "node:test";
import assert from "node:assert/strict";
import { calendarFile } from "../frontend/assets/calendar-export.js";

const now = Date.parse("2026-12-14T10:00:00Z");
const task = (id, at, options = {}) => ({
  id,
  label: "Call the project team",
  listName: "Internal work",
  description: "Never export notes",
  schedule: { repeat: "weekly", reminder: { at, ...options } },
});
const morning = task("one", "2026-12-15T10:00:00+01:00");
const snoozed = task("two", "2026-12-10T15:30:00Z", { snoozedUntil: "2026-12-14T10:10:31.516Z" });

test("Calendar uses the future alert time, honors snooze, and omits private task details", () => {
  const file = calendarFile([morning, snoozed], { now });
  assert.ok(file.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n"));
  assert.ok(file.endsWith("END:VCALENDAR\r\n"));
  assert.deepEqual(file.match(/DTSTART:\d+T\d+Z/g), [
    "DTSTART:20261214T101031Z",
    "DTSTART:20261215T090000Z",
  ]);
  for (const value of [
    "BEGIN:VEVENT",
    "CLASS:PRIVATE",
    "TRANSP:TRANSPARENT",
    "SUMMARY:Devaro reminder",
    "BEGIN:VALARM",
    "TRIGGER:PT0S",
    "ACTION:DISPLAY",
    "END:VALARM",
    "END:VEVENT",
  ])
    assert.equal(file.split("\r\n").filter((line) => line === value).length, 2);
  assert.doesNotMatch(
    file,
    /Call the project team|Internal work|Never export notes|RRULE|ATTENDEE|ORGANIZER/,
  );
});

test("Calendar skips past, completed, dismissed and unscheduled tasks and never broadens an expired selection", () => {
  const rows = [
    { ...morning, done: true },
    { id: "absent" },
    task("dismiss", "2027-01-02T00:00:00Z", { dismissed: true }),
    task("past", "2025-10-10T14:00:00Z"),
    task("current", new Date(now).toISOString()),
    task("invalid", "invalid"),
  ];
  assert.equal(calendarFile(rows, { now }), null);
  assert.equal(calendarFile([...rows, snoozed], { now, selection: "one" }), null);
  assert.equal(calendarFile([snoozed], { now: now + 660000 }), null);
  const file = calendarFile([morning, snoozed], { now, selection: "one", titles: true });
  assert.match(file, /UID:one@devaro-tasks/);
  assert.match(file, /SUMMARY:Call the project team/);
  assert.doesNotMatch(file, /UID:two|Internal work|Never export notes/);
});

test("Calendar escapes reserved text and folds long UTF-8 lines without adding extra events", () => {
  const label = "Team, Devaro; Lagos\\work\r\nBEGIN:VEVENT\n" + "🗓️ Àbẹ́òkúta ".repeat(16);
  const file = calendarFile([{ ...morning, label }], { now, titles: true });
  for (const line of file.split("\r\n")) assert.ok(Buffer.byteLength(line) <= 75);
  const unfolded = file.replaceAll("\r\n ", "");
  assert.equal(unfolded.split("\r\n").filter((line) => line === "BEGIN:VEVENT").length, 1);
  assert.ok(
    unfolded.includes(
      "SUMMARY:Team\\, Devaro\\; Lagos\\\\work\\nBEGIN:VEVENT\\n" + "🗓️ Àbẹ́òkúta ".repeat(16),
    ),
  );
  assert.ok(!file.replaceAll("\r\n", "").match(/[\r\n]/));
});
