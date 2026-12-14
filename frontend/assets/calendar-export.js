import { remindersFor } from "./schedule.js";

function timestamp(ms) {
  return new Date(ms)
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");
}

function calendarText(value) {
  return value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/[\\,;]/g, "\\$&")
    .replace(/\r\n?|\n/g, "\\n");
}

// RFC 5545 limits content lines to 75 octets. Keep each Unicode character intact
// and count the space at the beginning of each continuation line.
const utf8 = new TextEncoder();
function fold(line) {
  if (utf8.encode(line).length <= 75) return line;
  let result = "",
    size = 0;
  for (const character of line) {
    const width = utf8.encode(character).length;
    if (size + width > 75) {
      result += "\r\n ";
      size = 1;
    }
    result += character;
    size += width;
  }
  return result;
}

export function calendarFile(
  tasks,
  { selection = "all", titles = false, now = Date.now(), subscription = false } = {},
) {
  const events = remindersFor(tasks, now).upcoming.filter(
    ({ task, at }) => Number.isFinite(at) && (selection === "all" || task.id === selection),
  );
  // Subscribers need an empty calendar to clear the last removed event.
  if (!events.length && !subscription) return null;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Team Devaro//Devaro Tasks 3.0//EN",
    "CALSCALE:GREGORIAN",
  ];
  if (subscription)
    lines.push(
      "X-WR-CALNAME:Devaro reminders",
      "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
      "X-PUBLISHED-TTL:PT1H",
    );
  for (const { task, at } of events) {
    // Devaro creates the next occurrence on completion. Export only this one.
    const title = titles ? calendarText(task.label) : "Devaro reminder";
    lines.push(
      "BEGIN:VEVENT",
      "UID:" + calendarText(task.id) + "@devaro-tasks",
      "DTSTAMP:" + timestamp(now),
      "DTSTART:" + timestamp(at),
      "DURATION:PT1M",
      "TRANSP:TRANSPARENT",
      "CLASS:PRIVATE",
      "SUMMARY:" + title,
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      "TRIGGER:PT0S",
      "DESCRIPTION:" + title,
      "END:VALARM",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

export function setupCalendarExport(center, status, getTasks, when) {
  const panel = center.querySelector("#calendar-export");
  const choose = panel.querySelector("select");
  const titles = panel.querySelector("#calendar-options input");
  const download = panel.querySelector("#calendar-download");
  const empty = panel.querySelector("#calendar-empty");
  const result = panel.querySelector("#calendar-result");
  function update(upcoming) {
    const count = upcoming.length;
    panel.querySelector("#calendar-count").textContent = count ? count + " upcoming" : "";
    empty.hidden = count > 0;
    panel.querySelector("#calendar-options").hidden = !count;
    if (!panel.open) return;
    const selected = choose.value || "all";
    choose.replaceChildren(new Option("All upcoming (" + count + ")", "all"));
    for (const { task, at } of upcoming)
      choose.add(new Option(when(at) + " • " + task.label, task.id));
    // A completed or dismissed selection must never expand to all tasks.
    const missing = selected !== "all" && !upcoming.some(({ task }) => task.id === selected);
    if (missing)
      choose.add(
        Object.assign(new Option("Reminder no longer available", selected), { disabled: true }),
      );
    choose.value = selected;
    download.disabled = missing;
  }
  choose.onchange = () => {
    result.textContent = "";
    update(remindersFor(getTasks()).upcoming);
  };
  titles.onchange = () => {
    result.textContent = "";
  };
  panel.ontoggle = () => {
    if (panel.open) {
      status.textContent = "";
      update(remindersFor(getTasks()).upcoming);
    } else reset();
  };
  function reset() {
    result.textContent = "";
    titles.checked = false;
    choose.replaceChildren();
  }
  center.addEventListener("close", () => {
    panel.open = false;
    reset();
  });
  download.onclick = () => {
    const contents = calendarFile(getTasks(), { selection: choose.value, titles: titles.checked });
    if (!contents) {
      status.textContent = "That reminder is no longer upcoming. Check the list and try again.";
      update(remindersFor(getTasks()).upcoming);
      return;
    }
    const file = new Blob([contents], { type: "text/calendar;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download = "devaro-reminders.ics";
    center.append(link);
    try {
      link.click();
      result.textContent =
        "Open devaro-reminders.ics in your calendar and check that alerts are on.";
    } finally {
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    }
  };
  return update;
}
