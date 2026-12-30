import ICAL from "./vendor-ical.js";
import { todayKey } from "./model.js";
import { shift } from "./intelligence.js";

const hhmm = (d) => d.toTimeString().slice(0, 5);
function parse({ calendar, today, titles }) {
  const root = new ICAL.Component(ICAL.parse(calendar));
  if (root.name !== "vcalendar") throw Error("Choose an iCalendar file.");
  for (const zone of root.getAllSubcomponents("vtimezone")) ICAL.TimezoneService.register(zone);
  const events = [],
    last = shift(today, 30),
    until = new Date(last + "T00:00");
  const items = root.getAllSubcomponents("vevent");
  const exceptions = new Map();
  for (const item of items.filter((i) => i.hasProperty("recurrence-id"))) {
    const uid = item.getFirstPropertyValue("uid");
    if (!exceptions.has(uid)) exceptions.set(uid, []);
    exceptions.get(uid).push(item);
  }
  let iterations = 0;
  function add(item, from, to) {
    if (
      item.getFirstPropertyValue("status") === "CANCELLED" ||
      item.getFirstPropertyValue("transp") === "TRANSPARENT"
    )
      return;
    const start = from.toJSDate(),
      end = to.toJSDate();
    if (end <= start || end <= new Date(today + "T00:00") || start >= until) return;
    const first = todayKey(start),
      final = todayKey(end);
    const title = titles
      ? String(item.getFirstPropertyValue("summary") || "Busy")
          .trim()
          .slice(0, 100) || "Busy"
      : "Busy";
    for (let day = first < today ? today : first; day <= final && day < last; day = shift(day, 1)) {
      const a = day === first ? hhmm(start) : "00:00",
        b = day === final ? hhmm(end) : "23:59";
      if (a < b) events.push({ day, start: a, end: b, title });
      if (events.length > 400)
        throw Error("More than 400 upcoming blocks. Use a smaller calendar.");
    }
  }
  for (const item of items) {
    if (item.hasProperty("recurrence-id") || !item.hasProperty("dtstart")) continue;
    const event = new ICAL.Event(item, {
      exceptions: exceptions.get(item.getFirstPropertyValue("uid")) || [],
    });
    if (!event.isRecurring()) {
      add(item, event.startDate, event.endDate);
      continue;
    }
    const iter = event.iterator();
    for (let next = iter.next(); next; next = iter.next()) {
      if (++iterations > 50000) throw Error("Too many recurrences. Choose a smaller calendar.");
      if (next.toJSDate() >= until) break;
      const detail = event.getOccurrenceDetails(next);
      add(detail.item.component, detail.startDate, detail.endDate);
    }
  }
  return events.sort((a, b) => (a.day + a.start).localeCompare(b.day + b.start));
}
self.onmessage = ({ data }) => {
  try {
    self.postMessage({ events: parse(data) });
  } catch (e) {
    self.postMessage({
      error: /^(Choose an|More than|Too many)/.test(e.message)
        ? e.message
        : "Check the file format and use an unzipped .ics file.",
    });
  }
};
