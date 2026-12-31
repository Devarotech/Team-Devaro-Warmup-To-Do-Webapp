import { blockLabel } from "./six-model.js";
import { todayKey, dateLabel } from "./model.js";
import { initPlayer, initTimer } from "./focus.js";
import { deviceZone } from "./dates.js";
import { initCoach } from "./coach.js";
import { dayPlan } from "./day-plan.js";

const $ = (s) => document.querySelector(s);
const fromDay = (key) => new Date(key + "T12:00:00");
const offset = (key, n) => {
  const day = fromDay(key);
  day.setDate(day.getDate() + n);
  return todayKey(day);
};
const label = (key, format = { month: "short", day: "numeric" }) =>
  fromDay(key).toLocaleDateString("en-US", format);
const weekday = (key) => (fromDay(key).getDay() + 6) % 7;
const fill = (id, nodes, message, el) =>
  $(id).replaceChildren(...(nodes.length ? nodes : [el("p", message, "placeholder")]));

export function createStudio({
  el,
  icon,
  notice,
  openTask,
  choose,
  commit,
  edit,
  options,
  onFilter,
}) {
  const { begin, show, fields, field, input, save } = edit;
  let scope = [];
  let today = todayKey(),
    selected = today,
    month = selected.slice(0, 7) + "-01",
    filter = "All",
    week = 0;
  let started = false,
    timer,
    planner,
    coach,
    tasks = [],
    entries = [],
    lists = [];
  function button(name, cls, action, symbol) {
    const b = el("button", symbol ? null : name, cls);
    b.type = "button";
    b.onclick = action;
    if (symbol) {
      b.append(icon(symbol));
      b.setAttribute("aria-label", name);
      b.title = name;
    }
    return b;
  }
  function tick() {
    const now = new Date();
    const [digits, suffix] = now
      .toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: true })
      .split(/\s/);
    $("#clock").replaceChildren(digits, el("small", suffix));
    $("#clock").dateTime = now.toISOString();
  }
  tick();
  setInterval(tick, 10000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) tick();
  });
  function plannerForm(kind, item, day = selected) {
    if (item?.imported) {
      begin("Google Calendar", null, null);
      fields.append(
        el("strong", item.title),
        el(
          "p",
          dateLabel(item.day, today) +
            " · " +
            item.start +
            " – " +
            item.end +
            " · Synced events are read-only.",
        ),
        button("Calendar sync", "coach-action", () => $("#calendar-sync").click()),
      );
      show();
      return;
    }
    const zone = item?.zone || deviceZone();
    const path = "/planner" + (item ? "/" + item.id : "");
    begin((item ? "Edit " : "Add ") + kind, item ? "Save changes" : "Add " + kind, async (form) => {
      const result = await save(path, item ? "PATCH" : "POST", {
        ...form,
        kind,
        ...(kind === "event" ? { zone } : {}),
      });
      if (result) {
        if (kind === "event") selectDay(form.day);
        notice(item ? "Changes saved" : "Added to your planner");
      }
      return result;
    });
    if (kind === "note") {
      const content = el("textarea");
      content.name = "title";
      content.required = true;
      content.maxLength = 1500;
      content.rows = 6;
      content.placeholder = "Capture a thought…";
      content.value = item?.title || "";
      field("Note", content);
    } else {
      input(
        kind === "habit" ? "Habit name" : "Event name",
        "title",
        item?.title,
        kind === "habit" ? 50 : 100,
      );
      if (kind === "event") {
        input("Date", "day", item?.day || day, null, "date").required = true;
        input("Start time", "start", item?.start || "09:00", null, "time").required = true;
        input("End time", "end", item?.end || "10:00", null, "time").required = true;
        fields.append(
          el("p", "Event times · " + zone + " · Kept in this time zone when you travel."),
        );
      }
    }
    if (item)
      fields.append(
        button("Delete " + kind, "danger-link", () => {
          begin("Delete " + kind + "?", "Delete", () => save(path, "DELETE", {}), true);
          fields.append(el("p", item.title));
          if (kind === "habit") fields.append(el("p", "This will also remove its history."));
          show();
        }),
      );
    show();
    fields.querySelector("textarea")?.focus();
  }
  for (const kind of ["event", "note", "habit"])
    $("#new-" + kind).onclick = () => plannerForm(kind);
  for (const b of document.querySelectorAll("#shortcuts button, #dock [data-target]")) {
    b.onclick = () => {
      if (!started && $("#dashboard").hidden) return;
      choose("overview");
      const target = $("." + b.dataset.target);
      target.tabIndex = -1;
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: "center" });
    };
  }
  $("#mini-days").onkeydown = (e) => {
    const jump = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (!jump) return;
    e.preventDefault();
    selectDay(offset(selected, jump));
    $("#mini-days [aria-pressed=true]").focus({ preventScroll: true });
  };
  function selectDay(key) {
    const fold = $("#agenda-fold");
    if (fold.offsetWidth && fold.getAttribute("aria-expanded") === "false") fold.click();
    selected = key;
    month = key.slice(0, 7) + "-01";
    calendar();
    agenda();
  }
  function moveMonth(n) {
    const value = fromDay(month);
    value.setMonth(value.getMonth() + n);
    selectDay(todayKey(value));
  }
  $("#mini-back").onclick = () => moveMonth(-1);
  $("#mini-forward").onclick = () => moveMonth(1);
  $("#back-today").onclick = () => selectDay(today);
  function calendar() {
    $("#mini-month").textContent = label(month, { month: "long", year: "numeric" });
    const marked = new Set([
      ...tasks.filter((t) => !t.done && t.block).map((t) => t.block.day),
      ...tasks.filter((t) => !t.done).map((t) => t.dueDate),
      ...entries.filter((x) => x.kind === "event").map((x) => x.day),
    ]);
    const first = offset(month, -weekday(month));
    const days = [];
    for (let i = 0; i < 42; i++) {
      const day = offset(first, i);
      if (i >= 35 && day.slice(0, 7) !== month.slice(0, 7)) break;
      const b = button(String(Number(day.slice(-2))), "day", () => {
        selectDay(day);
        $("#mini-days [aria-pressed=true]").focus({ preventScroll: true });
      });
      b.classList.toggle("other", day.slice(0, 7) !== month.slice(0, 7));
      b.classList.toggle("marked", marked.has(day));
      if (day === today) b.setAttribute("aria-current", "date");
      b.setAttribute("aria-pressed", String(day === selected));
      b.tabIndex = day === selected ? 0 : -1;
      b.setAttribute(
        "aria-label",
        label(day, { dateStyle: "full" }) + (marked.has(day) ? ", scheduled" : ""),
      );
      days.push(b);
    }
    $("#mini-days").replaceChildren(...days);
  }
  function agenda() {
    $("#agenda-title").textContent =
      selected === today ? "Schedule" : label(selected) + " schedule";
    $("#back-today").hidden = selected === today;
    const items = entries
      .filter((e) => e.kind === "event" && e.day === selected)
      .concat(
        tasks
          .filter((t) => !t.done && (t.dueDate === selected || t.block?.day === selected))
          .map((t) => (t.block?.day === selected ? { ...t, ...t.block } : t)),
      )
      .sort((a, b) => (a.start || "99").localeCompare(b.start || "99"));
    fill(
      "#events",
      items.map((t) => {
        const b = button("", "slot", () => (t.kind ? plannerForm("event", t) : openTask(t)));
        const parts = el("span", t.start || "Due");
        if (t.breakAt) parts.append(el("small", t.breakAt + " / " + t.resume));
        if (t.end) parts.append(el("small", t.end));
        const title = el("strong", t.title || t.label);
        const category = t.kind ? "Event" : t.start ? "Time block" : "Deadline";
        const detail = el("span", null, "event-copy");
        detail.append(
          title,
          el("small", category + (t.zone && t.zone !== deviceZone() ? " · " + t.zone : "")),
        );
        b.dataset.kind = category;
        b.append(parts, detail);
        b.title = t.title || t.label;
        return b;
      }),
      "No plans yet. Use + to add an event.",
      el,
    );
  }
  function quickTasks() {
    for (const node of $("#quick-filters").children)
      node.setAttribute("aria-pressed", String(node.dataset.filter === filter));
    $("#quick-filters").hidden = !lists.length;
    $("#quick-tasks").hidden = !lists.length;
    const matches = scope;
    fill(
      "#quick-tasks",
      matches.map((t) => {
        const row = el("div", null, "quick-row" + (t.done ? " finished" : ""));
        const patch = async (prop, control) => {
          const saved = await commit(
            "/tasks/" + t.id,
            "PATCH",
            { [prop]: !t[prop] },
            prop === "done"
              ? t.done
                ? "Task reopened"
                : "Task completed"
              : t.starred
                ? "Star removed"
                : "Task starred",
          );
          if (saved) document.getElementById(control.id)?.focus({ preventScroll: true });
        };
        const check = button(
          t.label,
          "quick-check",
          (e) => patch("done", e.currentTarget),
          "check",
        );
        check.id = "check-" + t.id;
        check.setAttribute("role", "checkbox");
        check.setAttribute("aria-checked", String(t.done));
        const title = button(t.label, "q-title", () => openTask(t));
        title.title = t.label + " · " + t.listName;
        const star = button(
          (t.starred ? "Unstar " : "Star ") + t.label,
          "star",
          (e) => patch("starred", e.currentTarget),
          "star",
        );
        star.id = "star-" + t.id;
        star.setAttribute("aria-pressed", String(t.starred));
        const due = el(
          "small",
          dateLabel(t.dueDate, today),
          !t.done && t.dueDate && t.dueDate < today ? "past-due" : "",
        );
        if (t.block) {
          due.title = "Planned " + t.block.day + " at " + t.block.start;
        }
        const meta = el("span", null, "q-meta"),
          copy = el("div", null, "q-copy");
        const list = el("span", t.listName, "q-list");
        list.prepend(el("i", null, "dot " + t.color));
        meta.append(
          list,
          el("span", t.estimate + " min"),
          el(
            "span",
            t.priority[0].toUpperCase() + t.priority.slice(1) + " priority",
            "q-priority " + t.priority,
          ),
        );
        if (t.block)
          meta.append(
            el(
              "span",
              "Planned " +
                (t.block.day === today ? "" : dateLabel(t.block.day, today) + " ") +
                t.block.start,
            ),
          );
        if (t.subtasks?.length)
          meta.append(
            el(
              "span",
              t.subtasks.filter((s) => s.done).length + "/" + t.subtasks.length + " steps",
            ),
          );
        copy.append(title, meta);
        due.textContent =
          (!t.done && t.dueDate && t.dueDate < today ? "Overdue · " : "") +
          (dateLabel(t.dueDate, today) || "No date");
        row.dataset.id = t.id;
        row.append(check, copy, due, star);
        if (!t.done)
          row.append(
            button("Focus on " + t.label, "row-focus", () => timer.start(t), "circle-play"),
          );
        row.append(button("Options for " + t.label, "row-options", () => options(t), "ellipsis"));
        return row;
      }),
      tasks.length ? "No tasks in this view." : "Add a task to get started.",
      el,
    );
  }
  for (const name of ["All", "Open", "Done", "Starred"]) {
    const b = button(
      name,
      "segment",
      () => {
        filter = name;
        onFilter(name);
        $("#quick-tasks").scrollTop = 0;
      },
      name === "Starred" ? "star" : null,
    );
    b.dataset.filter = name;
    $("#quick-filters").append(b);
  }
  $("#view-deadlines").onclick = () => {
    choose("upcoming");
    scrollTo(0, 0);
  };
  function extras() {
    const upcoming = tasks
      .filter((t) => !t.done && t.dueDate > today)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    fill(
      "#due-list",
      upcoming.map((t) => {
        const b = button("", "deadline-row", () => openTask(t));
        const shape = el("i");
        shape.append(icon("calendar-clock"));
        const name = el("span", t.label);
        name.append(el("small", t.listName + " · " + dateLabel(t.dueDate, today)));
        b.append(shape, name, el("small", t.priority, "level " + t.priority));
        return b;
      }),
      "No upcoming deadlines.",
      el,
    );
    fill(
      "#notes",
      entries
        .filter((e) => e.kind === "note")
        .reverse()
        .map((e) => button(e.title, "note", () => plannerForm("note", e))),
      "Use + to add a quick note.",
      el,
    );
  }
  $("#week-before").onclick = () => {
    week--;
    habits();
  };
  $("#week-after").onclick = () => {
    if (week < 0) week++;
    habits();
  };
  $("#week-label").onclick = () => {
    week = 0;
    habits();
  };
  function habits() {
    const monday = offset(today, week * 7 - weekday(today));
    $("#week-after").disabled = week === 0;
    $("#week-label").textContent = week === 0 ? "This week" : label(monday);
    const days = Array.from({ length: 7 }, (_, i) => offset(monday, i));
    const head = el("div", null, "habit-line");
    head.append(
      el("small", "Habit"),
      ...days.map((d) =>
        el("small", label(d, { weekday: "narrow" }), d === today ? "current" : ""),
      ),
    );
    const rows = entries
      .filter((e) => e.kind === "habit")
      .map((e) => {
        const line = el("div", null, "habit-line");
        const title = button(e.title, "habit-name", () => plannerForm("habit", e));
        title.title = e.title;
        line.append(title);
        for (const day of days) {
          const checked = e.checks.includes(day);
          const b = button(
            e.title + " · " + label(day, { dateStyle: "medium" }),
            "habit-tick",
            async () => {
              if (
                await commit(
                  "/planner/" + e.id + "/check",
                  "POST",
                  { day, checked: !checked },
                  checked ? "Check removed" : "Habit logged",
                )
              )
                document.getElementById(b.id)?.focus({ preventScroll: true });
            },
            "check",
          );
          b.id = "habit-" + e.id + "-" + day;
          b.disabled = day > today;
          b.setAttribute("aria-pressed", String(checked));
          line.append(b);
        }
        return line;
      });
    $("#habits").replaceChildren(head, ...rows);
    if (!rows.length) $("#habits").append(el("p", "Use + to start a new habit.", "placeholder"));
  }
  function render(data, items, key, visible, status) {
    scope = visible;
    filter = status;
    if (!started) {
      started = true;
      timer = initTimer(data.accountId, edit, notice);
      planner = dayPlan({ el, edit, notice, button, openTask, selectDay, timer });
      coach = initCoach({ el, icon, edit, button, notice, choose, selectDay, openTask, timer });
      initPlayer(notice);
      const weather = $(".weather");
      async function loadForecast() {
        try {
          const { initWeather } = await import("./weather.js");
          initWeather(data.accountId, { el, icon, button, edit });
        } catch {
          $("#conditions").replaceChildren(button("Retry forecast", "plan-link", loadForecast));
        }
      }
      const observer = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          observer.disconnect();
          loadForecast();
        }
      });
      observer.observe(weather);
    }
    if (today !== key && selected === today) {
      selected = key;
      month = key.slice(0, 7) + "-01";
    }
    today = key;
    tasks = items;
    entries = data.planner || [];
    lists = data.lists;
    timer.update(data, tasks);
    planner.update(data, tasks, today);
    coach.update(data, tasks, today);
    calendar();
    agenda();
    if (!$("#studio").hidden) quickTasks();
    extras();
    habits();
  }
  function calendarEvents(data, day) {
    const rows = (data.planner || [])
      .filter((e) => e.day === day && e.kind === "event")
      .concat(
        data.lists.flatMap((list) =>
          list.tasks
            .filter((t) => !t.done && t.block?.day === day)
            .map((t) => ({ ...t, ...t.block, title: t.label, listId: list.id })),
        ),
      )
      .sort((a, b) => a.start.localeCompare(b.start));
    $("#calendar-events").replaceChildren(
      ...rows.map((e) => {
        const b = button("", "slot", () => (e.kind ? plannerForm("event", e) : openTask(e)));
        b.append(el("span", blockLabel(e)), el("strong", e.title));
        return b;
      }),
    );
    $("#calendar-add").onclick = () => plannerForm("event", null, day);
  }
  return {
    render,
    calendarEvents,
    selectDay,
    openEntry: (e, fresh = false) => plannerForm(e.kind, fresh ? null : e),
    openRoom: () => timer.expand(),
    startFocus: (t) => timer.start(t),
  };
}
