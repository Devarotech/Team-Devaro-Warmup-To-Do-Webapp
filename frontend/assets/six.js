import {
  modes,
  quadrant,
  blockLabel,
  weekSlot,
  monday,
  phases,
  matrix,
  rescue,
} from "./six-model.js";
import { todayKey, dateLabel } from "./model.js";
import { shift } from "./intelligence.js";
import { candidates, clock, nowMinutes, minute } from "./plan.js";
const $ = (s) => document.querySelector(s);
const tabs = [
  ["overview", "Overview", "layout-grid"],
  ["kanban", "Kanban", "layers"],
  ["matrix", "Matrix", "flag"],
  ["week", "Week", "calendar-days"],
  ["goals", "Life Goals", "trophy"],
];

export function createSix({
  get,
  items,
  el,
  icon,
  notice,
  choose,
  openTask,
  openList,
  studio,
  begin,
  fields,
  input,
  select,
  field,
  show,
  dialog,
  save,
  commit,
}) {
  const nav = $("#six-nav"),
    space = $("#six-space"),
    intro = $("#six-intro");
  const state = { tab: "overview", week: null, list: "" };
  const extras = () => get().extras || {};
  const go = (tab) => choose("overview", "All", tab);
  const btn = (name, action, symbol, cls = "sx-button") => {
    const b = el("button", name, cls);
    b.type = "button";
    b.onclick = action;
    if (symbol) b.prepend(icon(symbol));
    return b;
  };
  const bar = (...nodes) => {
    const box = el("div", null, "sx-bar");
    box.append(...nodes);
    return box;
  };
  const hint = (text) => el("p", text, "sx-hint");
  const post = (path, body) => save("/studio/" + path, "POST", body);
  const check = (name, checked, change) => {
    const label = el("label", null, "sx-check"),
      box = el("input");
    box.type = "checkbox";
    box.checked = checked;
    box.onchange = () => change(box.checked);
    label.append(box, el("span", name));
    return label;
  };
  const choice = (name, options, current, change) => {
    const node = el("select", null, "sx-select");
    node.setAttribute("aria-label", name);
    for (const [k, v] of options) node.add(new Option(v, k));
    node.value = current;
    node.onchange = () => {
      const v = node.value;
      node.value = current;
      change(v);
    };
    return node;
  };
  const add = () => openTask(null, { listId: state.list });
  function heading(title, sub, ...actions) {
    const box = el("div");
    box.append(el("h2", title), hint(sub));
    space.append(bar(box, ...actions));
  }
  function modesDialog() {
    begin("Choose your workspace", null, null);
    fields.append(
      hint(
        "Choose the tools you want to see first. Switch anytime or return to My layout for your personal widget settings.",
      ),
    );
    for (const [key, mode] of Object.entries(modes)) {
      const current = (extras().mode || "custom") === key;
      const b = btn(
        "",
        async () => {
          dialog.close();
          const saved = await commit(
            "/studio/mode",
            "POST",
            { mode: key },
            mode.name + " selected",
          );
          if (saved) {
            go("overview");
            if (!get().lists.length) $("#plan-day").click();
          }
        },
        mode.symbol,
        "sx-choice",
      );
      const copy = el("span");
      copy.append(el("strong", mode.name), hint(mode.text));
      b.append(copy);
      b.dataset.mode = key;
      b.setAttribute("aria-pressed", current);
      if (current) b.append(icon("check"));
      fields.append(b);
    }
    show();
  }
  if (navigator.platform.includes("Mac")) $("#commands kbd").textContent = "⌘ K";
  let drag;
  function draggable(card, t) {
    card.draggable = true;
    card.ondragstart = (e) => {
      drag = t;
      e.dataTransfer.setData("text/plain", t.id);
      e.dataTransfer.effectAllowed = "move";
    };
    card.ondragend = () => {
      drag = null;
      space.querySelectorAll(".sx-over").forEach((n) => n.classList.remove("sx-over"));
    };
  }
  function target(box, drop) {
    box.ondragover = (e) => {
      if (drag) {
        e.preventDefault();
        box.classList.add("sx-over");
      }
    };
    box.ondragleave = (e) => {
      if (!box.contains(e.relatedTarget)) box.classList.remove("sx-over");
    };
    box.ondrop = (e) => {
      e.preventDefault();
      box.classList.remove("sx-over");
      if (drag) drop(drag);
      drag = null;
    };
  }
  function board() {
    const isMatrix = state.tab === "matrix";
    const cols = isMatrix ? matrix : phases,
      now = todayKey(),
      selected = get().lists.find((l) => l.id === state.list);
    if (!selected) state.list = "";
    const filter = choice(
      "Filter board by list",
      [["", "All lists"], ...get().lists.map((l) => [l.id, l.name])],
      state.list,
      (v) => {
        state.list = v;
        render(true);
      },
    );
    heading(
      isMatrix ? "Eisenhower matrix" : "Kanban",
      isMatrix
        ? "Due today or overdue counts as urgent. Stars and high priority mark importance. Move a task to override."
        : "Drag a card or use its menu to change the stage.",
      filter,
      btn(get().lists.length ? "Add task" : "New list", add, "plus", "sx-button sx-primary"),
    );
    const grid = el("div", null, "sx-grid " + state.tab);
    const stage = (t) => (isMatrix ? quadrant(t, now) : t.done ? "done" : t.stage || "todo");
    const move = (t, key) => {
      if (!isMatrix && stage(t) === key) return;
      const body = isMatrix
        ? { quadrant: key }
        : key === "done"
          ? { done: true }
          : { stage: key, done: false };
      commit("/tasks/" + t.id, "PATCH", body, "Task updated");
    };
    for (const [key, title, detail] of cols) {
      const group = items().filter(
        (t) =>
          (!selected || t.listId === selected.id) && (!isMatrix || !t.done) && stage(t) === key,
      );
      const box = el("section", null, "sx-col");
      box.dataset.column = key;
      box.append(bar(el("h3", title), el("strong", group.length, "sx-count")));
      if (detail) box.append(hint(detail));
      target(box, (t) => move(t, key));
      if (!group.length) box.append(el("p", "No tasks here", "sx-empty"));
      for (const t of group) {
        const card = el("article", null, "sx-card");
        draggable(card, t);
        const title = btn(t.label, () => openTask(t), t.starred ? "star" : null, "sx-title");
        if (t.done) title.classList.add("sx-done");
        const info = bar(el("small", t.listName), el("small", t.priority, "sx-" + t.priority));
        card.append(
          info,
          title,
          hint(
            [t.dueDate && dateLabel(t.dueDate, now), t.estimate + " min"]
              .filter(Boolean)
              .join(" · "),
          ),
        );
        const options = isMatrix
          ? [
              [
                "auto",
                "Auto · " +
                  matrix.find(([id]) => id === quadrant({ ...t, quadrant: null }, now))[1],
              ],
              ...cols,
            ]
          : cols;
        const moveMenu = choice(
          (isMatrix ? "Quadrant" : "Stage") + " for " + t.label,
          options,
          isMatrix ? t.quadrant || "auto" : key,
          (k) => move(t, k),
        );
        const controls = bar(moveMenu);
        if (!t.done) {
          const focus = btn("", () => studio.startFocus(t), "circle-play");
          focus.setAttribute("aria-label", "Focus on " + t.label);
          focus.title = "Start focus";
          controls.append(focus);
        }
        card.append(controls);
        box.append(card);
      }
      grid.append(box);
    }
    space.append(grid);
  }
  function slot(task, day) {
    const open = items().filter((t) => !t.done);
    if (!open.length) return openTask(null, { dueDate: day });
    const pick = task || open[0];
    begin("Schedule a task", "Save time", async (form) => {
      const t = open.find((t) => t.id === form.task);
      const move = weekSlot(form.day, form.start, t);
      const result = await post("week", { moves: [move] });
      if (result) {
        state.week = monday(form.day);
        go("week");
        notice("Time saved");
      }
      return result;
    });
    const selectTask = select(
      "Task",
      "task",
      open.map((t) => [t.id, t.label + " · " + t.estimate + " min"]),
      pick.id,
    );
    const date = input("Date", "day", day, null, "date");
    date.required = true;
    const time = input("Start time", "start", pick.block?.start || "09:00", null, "time");
    time.required = true;
    const info = hint("");
    function preview() {
      const t = open.find((t) => t.id === selectTask.value);
      if (!time.value || !date.value) return;
      try {
        const b = weekSlot(date.value, time.value, t);
        info.textContent =
          blockLabel(b) +
          " · " +
          (t.block ? "Replaces " + t.block.day + " " + blockLabel(t.block) + ". " : "") +
          "Your due date stays the same.";
      } catch (e) {
        info.textContent = e.message;
      }
    }
    for (const node of [date, time, selectTask]) node.oninput = preview;
    preview();
    fields.append(info);
    if (task?.block) {
      const remove = btn(
        "Remove time block",
        () => {
          dialog.close();
          commit("/tasks/" + task.id, "PATCH", { unschedule: true }, "Time removed");
        },
        "x",
      );
      fields.append(remove);
      selectTask.addEventListener("change", () => {
        remove.hidden = selectTask.value !== task.id;
      });
    }
    show();
  }
  function week() {
    const today = todayKey();
    const start = state.week || monday(today);
    const showWeek = (d) => {
      state.week = d;
      render(true);
    };
    const stamp = (d) =>
      new Date(d + "T12:00").toLocaleDateString(undefined, { month: "short", day: "numeric" });
    heading(
      stamp(start) + " – " + stamp(shift(start, 6)) + ", " + shift(start, 6).slice(0, 4),
      "Drop a task on a day or tap it to choose a time. Calendar events stay fixed.",
      btn("Previous", () => showWeek(shift(start, -7)), "chevron-left"),
      btn("Today", () => showWeek(null)),
      btn("Next", () => showWeek(shift(start, 7)), "chevron-right"),
      btn(
        items().some((t) => !t.done) ? "Schedule task" : "Add task",
        () => slot(null, start === monday(today) ? today : start),
        "plus",
        "sx-button sx-primary",
      ),
    );
    const grid = el("div", null, "sx-grid week");
    const open = items().filter((t) => !t.done);
    function chip(t, d) {
      const entry = !!t.kind;
      const button = btn(
        "",
        () => (entry ? studio.openEntry(t) : slot(t, t.block?.day || d)),
        null,
        "sx-chip" + (entry ? " event" : ""),
      );
      button.append(
        el(
          "small",
          entry
            ? blockLabel(t)
            : t.block
              ? blockLabel(t.block)
              : t.estimate + " min · " + t.listName,
        ),
        el("strong", entry ? t.title : t.label),
      );
      if (!entry) draggable(button, t);
      return button;
    }
    for (let i = 0; i < 7; i++) {
      const d = shift(start, i),
        day = el("section", null, "sx-col");
      day.dataset.day = d;
      if (d === today) day.classList.add("sx-today");
      const title = new Date(d + "T12:00").toLocaleDateString(undefined, {
        weekday: "short",
        day: "numeric",
      });
      day.append(el("h3", title));
      target(day, (t) => slot(t, d));
      const events = get().planner.filter((e) => e.kind === "event" && e.day === d);
      const entries = events
        .concat(open.filter((t) => t.block?.day === d))
        .sort((a, b) => (a.start || a.block.start).localeCompare(b.start || b.block.start));
      for (const t of entries) day.append(chip(t, d));
      const plus = btn("Add", () => slot(null, d), "plus", "sx-button");
      plus.setAttribute("aria-label", "Schedule on " + d);
      day.append(plus);
      grid.append(day);
    }
    space.append(grid, el("h3", "Unscheduled"));
    const tray = bar(
      ...open.filter((t) => !t.block).map((t) => chip(t, start === monday(today) ? today : start)),
    );
    tray.classList.add("sx-tray");
    if (!tray.children.length) tray.append(hint("No unscheduled tasks."));
    space.append(tray);
  }
  function recover() {
    const version = get().revision,
      day = todayKey(),
      now = nowMinutes(),
      start = Math.ceil(now / 5) * 5;
    const tasks = items(),
      events = get().planner;
    const available = candidates(tasks, day).filter(
      (t) =>
        t.id !== get().focus?.taskId &&
        !(t.block?.day === day && minute(t.block.start) <= now && minute(t.block.end) > now),
    );
    const selected = new Set(
      available
        .filter((t) => t.block || !t.dueDate || t.dueDate <= day || t.starred)
        .slice(0, 100)
        .map((t) => t.id),
    );
    let plan,
      split = true;
    begin("Rescue my day", available.length ? "Apply plan" : null, async () => {
      if (version !== get().revision)
        throw Error("Your schedule changed. Reopen Rescue to review an updated plan.");
      if (!plan.moves.length) throw Error("Select at least one task that fits.");
      if (
        day !== todayKey() ||
        plan.moves.some((b) => b.day === day && minute(b.start) < nowMinutes())
      )
        throw Error("Time has moved on. Reopen Rescue to refresh the plan.");
      const result = await post("rescue", { moves: plan.moves });
      if (result) {
        state.week = monday(plan.moves[0].day);
        go("week");
        notice("Schedule updated. Use Undo rescue to revert.");
      }
      return result;
    });
    fields.append(
      hint(
        "Appointments, active focus, ongoing blocks and future days stay fixed. Due dates never change.",
      ),
    );
    if (!available.length) {
      fields.append(hint("No flexible tasks yet. Add a task or finish your focus session."));
      show();
      return;
    }
    const limit = select(
      "Time left today" + (start < 1440 ? " from " + clock(start) : ""),
      "window",
      [[0, "Move to tomorrow"], ...[30, 60, 90, 120, 180, 240, 480].map((n) => [n, n + " min"])],
      "120",
    );
    const gap = select(
      "Buffer between tasks",
      "buffer",
      [
        [0, "None"],
        [5, "5 minutes"],
        [10, "10 minutes"],
        [15, "15 minutes"],
      ],
      "5",
    );
    limit.onchange = gap.onchange = preview;
    fields.append(
      check("Split tasks of 45+ minutes around a 10-minute break", true, (on) => {
        split = on;
        preview();
      }),
      el("strong", "Tasks to move"),
      hint(
        "Uncheck to keep a time fixed. Due dates, stars and priority determine the order. Tomorrow runs from 09:00 to 18:00.",
      ),
    );
    const list = el("div", null, "sx-options");
    for (const t of available) {
      const label = check(
        t.label +
          " · " +
          t.estimate +
          " min" +
          (t.dueDate ? " · Due " + dateLabel(t.dueDate, day) : "") +
          (t.block ? " · " + t.block.day + " " + blockLabel(t.block) : ""),
        selected.has(t.id),
        (on) => {
          if (on) selected.add(t.id);
          else selected.delete(t.id);
          preview();
        },
      );
      list.append(label);
    }
    const review = el("div", null, "sx-plan");
    review.setAttribute("aria-live", "polite");
    fields.append(list, review);
    function preview() {
      if (selected.size > 100) {
        plan = { moves: [] };
        review.replaceChildren(hint("Choose up to 100 tasks."));
        return;
      }
      plan = rescue({
        tasks,
        events,
        day,
        start,
        limit: Number(limit.value),
        selected,
        split,
        gap: Number(gap.value),
      });
      review.replaceChildren(el("strong", "Preview · " + plan.moves.length + " scheduled"));
      for (const b of [...plan.moves].sort((a, b) =>
        (a.day + a.start).localeCompare(b.day + b.start),
      )) {
        const task = tasks.find((t) => t.id === b.id);
        review.append(
          bar(el("span", task.label), el("strong", dateLabel(b.day, day) + " " + blockLabel(b))),
        );
        if (task.dueDate && task.dueDate < b.day)
          review.append(hint("After the due date · " + dateLabel(task.dueDate, day)));
      }
      for (const t of plan.waiting)
        review.append(hint("No room · " + t.label + " stays unchanged"));
      if (extras().rescue) review.append(hint("Applying replaces your previous undo point."));
    }
    preview();
    show();
  }
  function number(label, key, value, max = 1e12) {
    const node = input(label, key, String(value), null, "number");
    node.step = "any";
    node.min = "0";
    node.max = max;
    node.required = true;
    return node;
  }
  function goalEditor(g) {
    begin(g ? "Edit life goal" : "New life goal", "Save goal", (form) =>
      post("life", {
        ...form,
        action: "save",
        id: g?.id,
        value: Number(form.value),
        target: Number(form.target),
        milestones: lines.value
          .split("\n")
          .map((v) => v.trim())
          .filter(Boolean),
      }),
    );
    input("Goal name", "name", g?.name, 80).placeholder = "Read twelve books";
    select(
      "Category",
      "category",
      ["Education", "Career", "Health", "Finance", "Personal", "Spiritual", "Other"].map((v) => [
        v,
        v,
      ]),
      g?.category || "Personal",
    );
    input("Unit", "unit", g?.unit, 25).placeholder = "books, kilometres, hours…";
    number("Target", "target", g?.target ?? 12);
    number("Current progress", "value", g?.value ?? 0);
    input("Target date", "due", g?.due || shift(todayKey(), 90), null, "date").required = true;
    const lines = field("Milestones · one per line", el("textarea"));
    lines.rows = 3;
    lines.maxLength = 2020;
    lines.value = g?.milestones.map((m) => m.label).join("\n") || "";
    if (g)
      fields.append(
        btn(
          "Delete goal",
          () => {
            begin(
              "Delete life goal?",
              "Delete goal",
              () => post("life", { action: "delete", id: g.id }),
              true,
            );
            fields.append(hint("This removes " + g.name + " and all its milestones and progress."));
            show();
          },
          "trash-2",
        ),
      );
    show();
  }
  function progress(g) {
    begin("Log progress", "Save progress", (form) =>
      post("life", { action: "progress", id: g.id, value: Number(form.value) }),
    );
    fields.append(el("strong", g.name));
    number("Total " + g.unit + " so far (target " + g.target + ")", "value", g.value, g.target);
    fields.append(el("strong", "Recent progress"));
    for (const e of g.history)
      fields.append(
        bar(hint(new Date(e.at).toLocaleString()), el("strong", e.value + " " + g.unit)),
      );
    show();
  }
  function goals() {
    const list = extras().goals || [];
    heading(
      "Life Goals",
      list.length
        ? list.filter((g) => g.target === g.value).length + " of " + list.length + " goals reached"
        : "Choose something you can measure, then check in at your own pace.",
      btn("New life goal", () => goalEditor(), "plus", "sx-button sx-primary"),
    );
    if (!list.length) {
      const empty = el("div", null, "sx-empty");
      empty.append(
        icon("trophy"),
        el("h3", "What would you love to finish?"),
        hint("Read 12 books, run 100 km or complete 5 courses. Break your goal into milestones."),
      );
      space.append(empty);
    }
    const grid = el("div", null, "sx-grid goals");
    for (const g of list) {
      const card = el("article", null, "sx-goal"),
        pct = g.value === g.target ? 100 : Math.floor((100 * g.value) / g.target);
      const meter = el("progress");
      meter.max = g.target;
      meter.value = g.value;
      meter.setAttribute("aria-label", g.name);
      card.append(
        bar(
          el("strong", g.category, "sx-count"),
          btn("Edit", () => goalEditor(g), "pencil"),
        ),
        el("h3", g.name),
        bar(el("span", g.value + " / " + g.target + " " + g.unit), el("strong", pct + "%")),
        meter,
        hint(
          pct === 100
            ? "Target reached"
            : (g.due < todayKey() ? "Overdue · " : "Target · ") + dateLabel(g.due, todayKey()),
        ),
      );
      g.milestones.forEach((m, index) =>
        card.append(
          check(m.label, m.done, async (done) => {
            const result = await commit(
              "/studio/life",
              "POST",
              { action: "milestone", id: g.id, index, done },
              "Milestone updated",
            );
            if (!result) render(true);
          }),
        ),
      );
      card.append(btn("Log progress", () => progress(g), "chart"));
      grid.append(card);
    }
    space.append(grid);
  }
  function palette() {
    begin("Search Studio", null, null);
    const q = input("Find a task, list, note, goal or action", "query", "", null, "search");
    q.autocomplete = "off";
    q.placeholder = "Try ‘focus’ or a project name";
    const results = el("div", null, "sx-results");
    fields.append(results);
    const action = (title, run) => ["Action", title, run];
    const all = [
      ...tabs.map(([key, title]) => action(title, () => go(key))),
      action("Rescue my day", recover),
      action("Focus room", () => {
        go("overview");
        studio.openRoom();
      }),
      action("Choose workspace", modesDialog),
      action("New task", () => openTask()),
      action("New list", () => openList()),
      action("New life goal", () => goalEditor()),
      action("New note", () => {
        go("overview");
        studio.openEntry({ kind: "note" }, true);
      }),
      ...items().map((t) => [
        "Task",
        t.label,
        () => openTask(t),
        [t.listName, t.description, ...(t.subtasks || []).map((s) => s.label)].join(" "),
      ]),
      ...get().lists.map((l) => [l.goalDate ? "List goal" : "List", l.name, () => choose(l.id)]),
      ...get().planner.map((e) => [
        e.kind,
        e.title,
        () => {
          go("overview");
          studio.openEntry(e);
        },
      ]),
      ...(extras().goals || []).map((g) => [
        "Life goal",
        g.name,
        () => {
          go("goals");
          progress(g);
        },
        g.category + " " + g.milestones.map((m) => m.label).join(" "),
      ]),
      ...(extras().journal || []).map((j) => [
        "Focus note",
        j.note,
        () => {
          go("overview");
          studio.openRoom();
          $("#journal-history").open = true;
        },
        j.label,
      ]),
    ];
    let index = 0;
    function mark() {
      [...results.children].forEach((node, i) => node.classList.toggle("sx-current", index === i));
      results.children[index]?.scrollIntoView({ block: "nearest" });
    }
    q.oninput = () => {
      const terms = q.value.toLowerCase().trim().split(/\s+/);
      const matches = all.filter(([kind, title, , info]) =>
        terms.every((t) => (kind + " " + title + " " + (info || "")).toLowerCase().includes(t)),
      );
      index = 0;
      results.replaceChildren(
        ...matches.map(([kind, title, run]) => {
          const b = btn(
            "",
            () => {
              dialog.close();
              run();
            },
            null,
            "sx-choice",
          );
          b.append(el("small", kind), el("span", title));
          return b;
        }),
      );
      if (!matches.length) results.append(hint("No matches. Try another word."));
      mark();
    };
    q.onkeydown = (e) => {
      if (!["ArrowUp", "ArrowDown", "Enter"].includes(e.key)) return;
      e.preventDefault();
      const n = results.querySelectorAll("button").length;
      if (!n) return;
      if (e.key === "Enter") results.children[index].click();
      else {
        index = (index + (e.key === "ArrowUp" ? -1 : 1) + n) % n;
        mark();
      }
    };
    q.oninput();
    show();
  }
  document.addEventListener("keydown", (e) => {
    if (
      get() &&
      (e.ctrlKey || e.metaKey) &&
      e.key.toLowerCase() === "k" &&
      !document.querySelector("dialog[open]")
    ) {
      e.preventDefault();
      palette();
    }
  });
  const commands = $("#commands");
  commands.onclick = palette;
  function render(home) {
    commands.disabled = false;
    nav.hidden = !home;
    space.hidden = !home || state.tab === "overview";
    intro.hidden = !home || !space.hidden || !!get().lists.length || !!extras().mode;
    if (!home) return;
    const links = tabs.map(([key, title, symbol]) => {
      const b = btn(
        title,
        () => {
          go(key);
          nav.querySelector("[aria-pressed=true]")?.focus({ preventScroll: true });
        },
        symbol,
      );
      b.dataset.tab = key;
      b.setAttribute("aria-pressed", key === state.tab);
      return b;
    });
    const recoverBtn = btn("Rescue my day", recover, "sparkles", "sx-button sx-rescue");
    recoverBtn.id = "rescue";
    const mode = btn(modes[extras().mode]?.name || "Workspace", modesDialog, "sliders-horizontal");
    mode.id = "workspace-mode";
    mode.title = "Choose workspace";
    const undo = extras().rescue;
    nav.replaceChildren(...links, recoverBtn, mode);
    if (undo)
      nav.append(
        btn(
          "Undo rescue",
          () => commit("/studio/undo", "POST", { undoId: undo.id }, "Original times restored"),
          "refresh-cw",
        ),
      );
    if (!intro.hidden)
      intro.replaceChildren(
        hint("Make Studio yours with a workspace for work, study or everyday life."),
        btn("Choose workspace", modesDialog, "sparkles", "sx-button sx-primary"),
      );
    space.replaceChildren();
    if (space.hidden) return;
    for (const s of ["#smart-day", "#coach", "#studio", ".welcome"]) $(s).hidden = true;
    if (state.tab === "week") week();
    else if (state.tab === "goals") goals();
    else board();
  }
  return { state, render };
}
