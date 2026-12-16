import { setupCalendarExport } from "./calendar-export.js";
import { frequencies, nextDue, reminderTime, remindersFor } from "./schedule.js";
import { dateLabel, todayKey } from "./model.js";

const $ = (selector) => document.querySelector(selector);
function node(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text != null) el.textContent = text;
  return el;
}

function when(ms) {
  const time = new Date(ms);
  return (
    dateLabel(todayKey(time), todayKey()) +
    " · " +
    time.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
  );
}

export function scheduleFields(fields, item, today) {
  const container = $("#schedule-fields").content.firstElementChild.cloneNode(true);
  fields.append(container);
  const due = fields.querySelector('[name="dueDate"]'),
    repeat = $("#repeat"),
    offset = $("#remind-day"),
    time = $("#remind-time");
  const old = item.schedule,
    reminder = old?.reminder;
  const zone = reminder?.zone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  for (const [value, label] of Object.entries(frequencies)) repeat.add(new Option(label, value));
  repeat.value = old?.repeat ?? "none";
  offset.value = reminder ? String(reminder.daysBefore) : "";
  time.value = reminder?.time ?? "09:00";
  function update(event) {
    const enabled = offset.value !== "";
    due.required = enabled || repeat.value !== "none";
    if (due.required && !due.value && [repeat, offset].includes(event?.target)) {
      due.value = today;
      due.dispatchEvent(new Event("input"));
    }
    time.disabled = $("#remind-time-field").hidden = $("#zone-note").hidden = !enabled;
    $("#zone-note").textContent = "Reminder time · " + zone.replaceAll("_", " ");
    const anchor =
      due.value === item.dueDate && repeat.value === old?.repeat ? old.anchorDay : null;
    const next = nextDue(due.value, repeat.value, anchor);
    const hint = container.querySelector(".next-hint");
    const messages = [];
    if (next) messages.push("Next after completion · " + dateLabel(next, today));
    if (
      enabled &&
      reminder?.dismissed &&
      reminder.time === time.value &&
      Number(offset.value) === reminder.daysBefore &&
      due.value === item.dueDate
    )
      messages.push("Dismissed for this task. Restore it in Reminders.");
    hint.textContent = messages.join(" · ");
    hint.hidden = !messages.length;
  }
  for (const field of [due, repeat, offset, time]) field.addEventListener("change", update);
  update();
  return () => {
    if (repeat.value === "none" && offset.value === "") return null;
    const result = { repeat: repeat.value };
    if (offset.value !== "")
      result.reminder = { time: time.value, daysBefore: Number(offset.value), zone };
    return result;
  };
}

export function scheduleTags(row, task, icon, edit) {
  let panel = row.querySelector(".details");
  if (!panel) {
    panel = node("div", "details");
    row.append(panel);
  }
  panel.classList.add("with-schedule");
  const { repeat, reminder } = task.schedule;
  const tags = node("button", "schedule-tags");
  const tag = (symbol, label) => {
    const el = node("span", "", label);
    el.prepend(icon(symbol));
    tags.append(el);
  };
  if (repeat !== "none") tag("repeat-2", frequencies[repeat]);
  if (reminder) {
    tag(
      reminder.dismissed ? "bell-off" : "bell",
      reminder.dismissed
        ? "Dismissed"
        : (reminder.snoozedUntil ? "Snoozed · " : "") + when(reminderTime(reminder)),
    );
  }
  tags.title = "Edit schedule for " + task.label;
  tags.onclick = edit;
  panel.prepend(tags);
}

export function setupReminders({ openTask, change }) {
  const center = $("#alarm-center"),
    bell = $("#reminders"),
    badge = $("#reminders span"),
    banner = $("#reminder-banner");
  const container = $("#alarm-items"),
    status = $("#alarm-status");
  let tasks = [],
    wake;
  const updateCalendar = setupCalendarExport(center, status, () => tasks, when);
  const titles = { due: "Due now", upcoming: "Upcoming", dismissed: "Dismissed" };
  const messages = {
    snooze: "Snoozed for 10 minutes",
    dismiss: "Reminder dismissed",
    restore: "Reminder restored",
  };
  function entry({ task, reminder, at }, group) {
    const card = node("li", "alarm-card");
    const title = node("button", "alarm-title", task.label);
    title.dataset.focus = "edit-" + task.id;
    title.onclick = () => {
      center.close();
      openTask(task);
    };
    card.append(title);
    const meta = node("div", "alarm-detail");
    meta.append(
      node("i", "dot " + task.color),
      node("span", "", task.listName),
      node(
        "span",
        "alarm-date",
        (reminder.snoozedUntil && group === "upcoming" ? "Snoozed · " : "") + when(at),
      ),
    );
    card.append(meta);
    const controls = node("div", "alarm-buttons");
    function add(action, text) {
      const button = node("button", "alarm-" + action, text);
      button.dataset.focus = action + "-" + task.id;
      button.setAttribute("aria-label", text + " for " + task.label);
      button.onclick = async () => {
        if (button.disabled) return;
        button.disabled = true;
        try {
          const result = await change(task.id, action);
          status.textContent = result
            ? messages[action]
            : "Change pending. Keep this tab open to sync.";
        } catch (error) {
          status.textContent = error.message;
        } finally {
          button.disabled = false;
        }
      };
      controls.append(button);
    }
    if (group === "due") add("snooze", "Snooze 10 min");
    if (group === "dismissed") add("restore", "Restore");
    else add("dismiss", "Dismiss");
    card.append(controls);
    return card;
  }
  function draw(groups) {
    updateCalendar(groups.upcoming);
    const focus = document.activeElement?.dataset.focus;
    const section = container.querySelector("details");
    const expanded = section?.open;
    const summaryFocused = section?.querySelector("summary") === document.activeElement;
    container.replaceChildren();
    for (const [name, items] of Object.entries(groups)) {
      if (!items.length) continue;
      const closed = name === "dismissed";
      const group = node(
        closed ? "details" : "section",
        "alarm-group " + (name === "due" ? "due-now" : name),
      );
      if (closed) group.open = Boolean(expanded);
      const heading = node(
        closed ? "summary" : "h3",
        null,
        titles[name] + " (" + items.length + ")",
      );
      const list = node("ul");
      list.append(...items.map((item) => entry(item, name)));
      group.append(heading, list);
      container.append(group);
    }
    if (!container.childElementCount) {
      const empty = node("div", "alarm-empty");
      empty.append(
        node("h3", "", "No reminders yet"),
        node("p", "", "Open a task and choose “Remind me” to set a day and time."),
      );
      container.append(empty);
    }
    if (focus || summaryFocused) {
      const same = focus
        ? container.querySelector('[data-focus="' + focus + '"]')
        : container.querySelector("summary");
      (
        same ??
        container.querySelector(".alarm-title:not(details .alarm-title),summary") ??
        $("#close-reminders")
      ).focus({ preventScroll: true });
    }
  }
  function refresh() {
    clearTimeout(wake);
    const groups = remindersFor(tasks);
    const count = groups.due.length;
    badge.hidden = banner.hidden = !count;
    badge.textContent = count > 99 ? "99+" : String(count);
    bell.setAttribute("aria-label", count ? "Reminders, " + count + " due" : "Reminders");
    if (count) {
      const heading = count === 1 ? "Reminder due" : count + " reminders due";
      const first = groups.due[0].task.label;
      if (banner.querySelector("strong").textContent !== heading)
        banner.querySelector("strong").textContent = heading;
      if (banner.querySelector("span").textContent !== first)
        banner.querySelector("span").textContent = first;
    }
    if (center.open) draw(groups);
    const upcoming = groups.upcoming[0]?.at;
    if (upcoming)
      wake = setTimeout(refresh, Math.max(10, Math.min(2147483647, upcoming - Date.now() + 5)));
  }
  bell.onclick = banner.onclick = () => {
    status.textContent = "";
    center.showModal();
    center.scrollTop = 0;
    refresh();
  };
  $("#close-reminders").onclick = () => center.close();
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refresh();
  });
  window.addEventListener("focus", refresh);
  return {
    update(next) {
      tasks = next;
      bell.disabled = false;
      refresh();
    },
  };
}
