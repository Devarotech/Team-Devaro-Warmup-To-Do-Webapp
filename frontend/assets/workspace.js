import { selectTasks } from "./model.js";
import { shift } from "./intelligence.js";
import { widgets } from "./widgets.js";
import { modeLayout } from "./six-model.js";

const $ = (s) => document.querySelector(s);
export function workspace({
  get,
  query,
  el,
  choose,
  openTask,
  openList,
  paint,
  begin,
  action,
  show,
  drawer,
  studio,
  six,
  save,
  notice,
  fields,
}) {
  const viewport = window.visualViewport;
  if (viewport) {
    const resized = () =>
      document.documentElement.style.setProperty("--usable-height", viewport.height + "px");
    viewport.addEventListener("resize", resized);
    resized();
  }
  const picker = $("#settings"),
    finder = $("#finder"),
    search = $("#search"),
    results = $("#results");
  const capture = $("#capture"),
    label = $("#inline-title"),
    list = $("#inline-list"),
    due = $("#inline-due"),
    status = $("#entry-state");
  const home = () => query.view === "overview";
  const personal = () => get().lists.some((l) => l.id === query.view);
  const tab = () => six.state.tab;
  let tx = false,
    slot = "",
    owner,
    restoring = false,
    active = -1,
    kind = "All";
  let previous = null;
  function key() {
    return "desk." + get().accountId;
  }
  function record(push = false) {
    if (restoring || !get()) return;
    const state = {
      previous: query.query ? previous : null,
      owner: get().accountId,
      query: { ...query },
      tab: tab(),
      week: six.state.week,
    };
    history[push ? "pushState" : "replaceState"](state, "", location.href);
    try {
      sessionStorage.setItem(key(), JSON.stringify({ ...state, query: { ...query, query: "" } }));
    } catch {}
  }
  function restore(state) {
    if (!state || state.owner !== get().accountId) return;
    previous = state.previous || null;
    Object.assign(query, state.query);
    if (
      !["overview", "all", "today", "upcoming", "overdue", "calendar"].includes(query.view) &&
      !personal()
    )
      query.view = "overview";
    six.state.tab = state.tab || "overview";
    six.state.week = state.week;
    search.value = query.query || "";
    closeSearch();
  }
  function init() {
    owner = get().accountId;
    let saved;
    try {
      saved = JSON.parse(sessionStorage.getItem(key()));
    } catch {}
    restore(history.state?.owner === owner ? history.state : saved);
  }
  addEventListener("popstate", (e) => {
    if (!owner) return;
    restoring = true;
    restore(e.state);
    paint();
    restoring = false;
  });
  function switchTab(name) {
    record();
    six.state.tab = name;
    if (name === "month" && query.view === "calendar") six.state.tab = "overview";
    if (name === "week" && !six.state.week && query.view === "calendar") six.state.week = null;
    record(true);
    paint();
    scrollTo(0, 0);
  }
  function closeSearch() {
    finder.hidden = true;
    search.removeAttribute("aria-activedescendant");
    search.setAttribute("aria-expanded", "false");
  }
  function scope(text) {
    kind = text;
    drawResults();
  }
  function commands() {
    return [
      ["Tools", () => $("#toolbox").click()],
      ["Settings", () => settings()],
      ["Quick add · Ask Studio", () => $("#assistant").click()],
      ["Plan my day", () => $("#plan-day").click()],
      ["Life Goals", () => switchTab("goals")],
      ["List goals", () => $("#goals").click()],
      ["Insights", () => $("#analytics").click()],
      ["Badges", () => $("#achievements").click()],
      ["Daily review", () => $("#reflection").click()],
      ["Reminders", () => $("#reminders").click()],
      ["Shared boards", () => $("#team-open").click()],
      ["Customise", () => $("#customize").click()],
      ["Calendar sync", () => $("#calendar-sync").click()],
      ["Account security", () => $("#account-security").click()],
      ["Low data", () => $("#data-saver").click()],
      ["Offline tasks", () => $("#pocket-open").click()],
      ["Install Studio", () => $("#install-open").click()],
      ...Object.entries(widgets).map(([id, name]) => [name, () => reveal(id)]),
    ];
  }
  function mark() {
    [...results.children].forEach((node, i) => {
      node.classList.toggle("sx-current", i === active);
      node.setAttribute("aria-selected", String(i === active));
    });
    const selected = results.children[active];
    if (selected) {
      search.setAttribute("aria-activedescendant", selected.id);
      selected.scrollIntoView({ block: "nearest" });
    } else search.removeAttribute("aria-activedescendant");
  }
  function drawResults() {
    if (!get()) return;
    finder.hidden = false;
    search.setAttribute("aria-expanded", "true");
    const text = search.value.trim();
    const matches = $("#view-matches");
    matches.hidden = true;
    if (text && (kind === "All" || kind === "Tasks")) {
      const all = get().lists.flatMap((l) => l.tasks.map((t) => ({ ...t, listName: l.name })));
      const count = selectTasks(all, { query: text, status: "All", view: "all" }).length;
      if (count) {
        matches.hidden = false;
        matches.textContent =
          "View " + count + " matching " + (count === 1 ? "task" : "tasks") + " in workspace";
        matches.onclick = () => {
          record();
          if (!query.query)
            previous = { owner, query: { ...query }, tab: tab(), week: six.state.week };
          Object.assign(query, { query: text, view: "all", status: "All", priority: "", date: "" });
          six.state.tab = "overview";
          closeSearch();
          record(true);
          paint();
          $("#task-heading").focus();
          scrollTo(0, 0);
        };
      }
    }
    const term = search.value.toLowerCase().trim().split(/\s+/);
    const hits = [...six.actions(), ...commands().map(([name, fn]) => ["Action", name, fn])].filter(
      ([type, name, , info]) => {
        const category =
          type === "Action"
            ? "Commands"
            : type.startsWith("List")
              ? "Lists"
              : type === "Task"
                ? "Tasks"
                : "Other";
        return (
          (kind === "All" || category === kind) &&
          term.every((t) => (type + " " + name + " " + (info || "")).toLowerCase().includes(t))
        );
      },
    );
    for (const b of finder.querySelectorAll(".scope-tabs button"))
      b.setAttribute("aria-pressed", String(kind === b.textContent));
    $("#found").textContent = hits.length
      ? kind +
        " · " +
        hits.length +
        " matches across your workspace" +
        (hits.length > 40 ? " · Showing first 40" : "")
      : "No matches. Try another word or choose All.";
    active = hits.length ? 0 : -1;
    results.replaceChildren(
      ...hits.slice(0, 40).map(([type, name, run], i) => {
        const b = el("button", null, "sx-choice");
        b.id = "match-" + i;
        b.type = "button";
        b.setAttribute("role", "option");
        b.tabIndex = -1;
        b.append(el("small", type), el("span", name));
        b.onclick = () => {
          closeSearch();
          if (type === "List" || type === "List goal") search.value = "";
          else if (type === "Action") search.value = query.query || "";
          $("#clear-search").hidden = !search.value;
          run();
        };
        return b;
      }),
    );
    mark();
  }
  results.setAttribute("role", "listbox");
  results.setAttribute("aria-label", "Studio results");
  search.setAttribute("role", "combobox");
  search.setAttribute("aria-expanded", "false");
  search.setAttribute("aria-autocomplete", "list");
  for (const b of finder.querySelectorAll(".scope-tabs button"))
    b.onclick = () => {
      scope(b.textContent);
      search.focus();
    };
  // A closed dialog returns focus to this field. Only explicit interaction
  // should reopen the results and cover the navigation below the field.
  search.onclick = drawResults;
  search.oninput = () => {
    if (search.value) drawResults();
    else clear();
    $("#clear-search").hidden = !search.value;
  };
  search.onkeydown = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      if (!finder.hidden) closeSearch();
      else clear();
      return;
    }
    if (!["Enter", "ArrowUp", "ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    if (finder.hidden) {
      drawResults();
      return;
    }
    const n = results.children.length;
    if (!n) return;
    if (e.key === "Enter") {
      results.children[active].click();
      return;
    }
    active = (active + (e.key === "ArrowDown" ? 1 : -1) + n) % n;
    mark();
  };
  function clear() {
    if (query.query) {
      if (previous) restore(previous);
      else query.query = "";
      previous = null;
      record(true);
      paint();
    }
    search.value = "";
    kind = "All";
    $("#clear-search").hidden = true;
    closeSearch();
    search.focus();
  }
  $("#clear-search").onclick = clear;
  function find() {
    drawer(false);
    kind = "All";
    search.focus();
    search.select();
    drawResults();
  }
  $("#commands").onclick = find;
  if (navigator.platform.includes("Mac")) $("#commands").textContent = "⌘ K";
  document.addEventListener("keydown", (e) => {
    if (
      (e.metaKey || e.ctrlKey) &&
      e.key.toLowerCase() === "k" &&
      get() &&
      !document.querySelector("dialog[open]")
    ) {
      e.preventDefault();
      find();
    }
  });
  for (const event of ["pointerdown", "focusin"])
    document.addEventListener(event, (e) => {
      if (!e.target.closest(".search")) closeSearch();
    });
  function settings() {
    drawer(false);
    picker.showModal();
  }
  $("#preferences").onclick = $("#profile-menu").onclick = settings;
  $("#close-settings").onclick = () => picker.close();
  picker.addEventListener(
    "click",
    (e) => {
      if (e.target.closest("nav button")) picker.close();
    },
    true,
  );
  $("#settings-logout").onclick = () => $("#logout").click();
  $("#dock-more").onclick = () => drawer(true);
  $("#dock-add").onclick = () => {
    begin("Add", null, null);
    action("Task", "circle-check", () => openTask());
    action("List", "list-todo", () => openList());
    show();
  };
  function reveal(id) {
    choose("overview");
    const node = $("#studio ." + id);
    node.hidden = false;
    node.tabIndex = -1;
    node.focus({ preventScroll: true });
    node.scrollIntoView({ block: "center" });
  }
  $("#toolbox").onclick = () => {
    begin("Tools", null, null);
    for (const [title, fn] of commands().slice(2, 10)) action(title, "chevron-right", fn);
    action("Rescue my day", "sparkles", six.recover);
    action("Focus room", "headphones", () => studio.openRoom());
    for (const [id, name] of Object.entries(widgets))
      action(name, "chevron-right", () => reveal(id));
    show();
  };
  $("#progress-open").onclick = () => $("#analytics").click();
  $(".skip").onclick = (e) => {
    e.preventDefault();
    if (!get()) return;
    if (tab() !== "overview") switchTab("overview");
    if (home() && $(".overview-tasks").hidden) reveal("overview-tasks");
    const target = home() ? $("#my-work") : $("#task-heading");
    target.focus();
    target.scrollIntoView({ block: "start" });
  };
  $("#agenda-fold").onclick = (e) => {
    const b = e.currentTarget;
    const open = b.getAttribute("aria-expanded") !== "true";
    b.setAttribute("aria-expanded", String(open));
    b.textContent = open ? "Hide agenda" : "Show agenda";
  };
  const draftKey = () => owner && "capture." + owner;
  function store() {
    if (!owner) return;
    try {
      if (label.value)
        sessionStorage.setItem(
          draftKey(),
          JSON.stringify({ title: label.value, list: list.value, due: due.value }),
        );
      else sessionStorage.removeItem(draftKey());
    } catch {}
  }
  capture.oninput = () => {
    status.textContent = "";
    label.removeAttribute("aria-invalid");
    store();
  };
  function recover(body, listId) {
    label.value = body.label;
    list.value = listId;
    due.value = body.dueDate || "";
    store();
    status.textContent = "Review and retry";
    label.focus();
  }
  capture.onsubmit = async (e) => {
    e.preventDefault();
    if (tx) return;
    const text = label.value.trim();
    if (!text) {
      status.textContent = "Enter a task name.";
      label.setAttribute("aria-invalid", "true");
      label.focus();
      return;
    }
    if (!list.value) {
      openList();
      return;
    }
    const body = { label: text, dueDate: due.value || null, priority: query.priority || "medium" };
    tx = true;
    status.textContent = "Saving…";
    capture.setAttribute("aria-busy", "true");
    for (const control of capture.elements) control.disabled = true;
    try {
      const saved = await save("/lists/" + list.value + "/tasks", "POST", body);
      label.value = "";
      store();
      status.textContent = saved ? "Saved" : "Queued · keep tab open";
      if (saved) notice("Task added");
    } catch (err) {
      status.textContent = err.message + " Press Enter to retry.";
      store();
    } finally {
      for (const control of capture.elements) control.disabled = false;
      tx = false;
      capture.removeAttribute("aria-busy");
      label.focus({ preventScroll: true });
    }
  };
  // Keep one set of controls, including the selected energy and time budget,
  // as a user moves between a full desktop and a shorter or narrower window.
  const roomy = matchMedia("(min-width: 1120px) and (min-height: 850px)");
  const planShortcut = $("#plan-shortcut");
  planShortcut.onclick = () => $("#plan-day").click();
  function arrangeDay() {
    const controls = $("#day-controls"),
      choice = $("#next-choice");
    const expanded = roomy.matches;
    const pace = $("#pace");
    // Minimal and custom layouts may have no schedule to hold the controls.
    if (!expanded && $(".agenda").hidden) {
      if (pace.parentElement !== $("#studio")) $("#work-progress").after(pace);
    } else if (pace.parentElement === $("#studio")) $("#plan-undo").before(pace);
    const panel = expanded ? $("#smart-day") : pace;
    if (controls.parentElement !== panel) {
      panel.append(controls);
      if (expanded) controls.append(choice);
      else $("#focus-now").before(choice);
    }
    pace.hidden = expanded || controls.hidden;
    planShortcut.hidden = !expanded || controls.hidden;
    planShortcut.querySelector("span").textContent = $("#plan-day span").textContent;
    if (expanded && $("#coach").parentElement === $("#studio")) $("#smart-day").after($("#coach"));
  }
  roomy.addEventListener("change", () => {
    if (get()) paint();
  });
  function update(tasks, today) {
    const data = get(),
      isHome = home(),
      simple = tab() === "overview",
      listMode = simple && !isHome;
    const current = data.lists.find((l) => l.id === query.view);
    const section = query.query
      ? "Search results"
      : isHome
        ? "Home"
        : current?.name || $("#task-heading").textContent;
    $("#section-name").textContent = tab() === "goals" ? "Life Goals" : section;
    $("#profile-menu").textContent = $("#name").textContent.slice(0, 1).toUpperCase();
    $("#date").textContent = new Date().toLocaleDateString("en-GB", {
      weekday: "short",
      day: "numeric",
      month: "short",
    });
    $("#capture-actions").hidden = false;
    $("#fresh-task").hidden = !isHome;
    $("#add").hidden = isHome;
    $("#fresh-task span").textContent = data.lists.length ? "Add task" : "New list";
    $("#profile-menu").title = "Settings · " + $("#name").textContent;
    $("#clear-search").hidden = !search.value;
    $("#dashboard").classList.toggle("home-view", isHome && simple);
    const parent = isHome ? $(".overview-tasks") : $("#list-capture");
    if (parent !== capture.parentNode) {
      if (isHome) $("#quick-tasks").before(capture);
      else parent.append(capture);
    }
    capture.hidden = !data.lists.length || !simple;
    const last = list.value,
      place = query.view + "|" + query.selected + "|" + today;
    if (
      [...list.options].map((o) => [o.value, o.text]).toString() !==
      data.lists.map((l) => [l.id, l.name]).toString()
    ) {
      list.replaceChildren(...data.lists.map((l) => new Option(l.name, l.id)));
      if (data.lists.some((l) => l.id === last)) list.value = last;
    }
    if (!slot) {
      try {
        const draft = JSON.parse(sessionStorage.getItem(draftKey()));
        if (draft && data.lists.some((l) => l.id === draft.list))
          recover({ label: draft.title, dueDate: draft.due }, draft.list);
      } catch {}
    }
    if (slot !== place && !label.value) {
      if (current) list.value = current.id;
      due.value =
        query.view === "calendar"
          ? query.selected
          : query.view === "upcoming"
            ? shift(today, 1)
            : ["all", "overdue"].includes(query.view)
              ? ""
              : today;
      status.textContent = "";
    }
    slot = place;
    const done = tasks.filter((t) => t.done).length,
      open = tasks.length - done;
    const progress = $("#work-progress");
    progress.hidden = !isHome || !simple || !tasks.length;
    $("#progress-heading").textContent = done + " of " + tasks.length + " tasks complete";
    $("#progress-detail").textContent =
      open + " open · " + tasks.filter((t) => !t.done && t.dueDate === today).length + " due today";
    $("#progress-bar").max = tasks.length || 1;
    $("#progress-bar").value = done;
    const hidden = modeLayout(data)?.hidden || [];
    if (isHome && simple && hidden.includes("overview-tasks") && !data.lists.length)
      $(".overview-tasks").hidden = false;
    $("#plan-help").hidden = !open;
    $("#rescue").hidden = !open;
    $("#intro").hidden = !isHome;
    $("#coach").hidden = !isHome || !simple;
    if (isHome && simple) {
      const visible = [...document.querySelectorAll("#studio>.pane:not([hidden])")];
      $(".overview-tasks").classList.toggle(
        "standalone",
        visible[0]?.matches(".overview-tasks") && !visible[1]?.matches(".agenda"),
      );
      // Keep progress between whole rows of the saved dashboard.
      const classic =
        visible[0]?.matches(".mini-calendar") &&
        visible[1]?.matches(".agenda") &&
        visible[2]?.matches(".weather");
      const tasksFirst = visible[0]?.matches(".overview-tasks") && visible[1]?.matches(".agenda");
      const anchor = classic
        ? visible[3]?.matches(".overview-tasks") && visible[4]?.matches(".timer")
          ? visible[4]
          : visible[2]
        : tasksFirst
          ? visible[1]
          : visible[0];
      if (anchor) {
        anchor.after(progress);
        if (!roomy.matches) progress.after($("#coach"));
      }
      arrangeDay();
      $(".timer").classList.toggle(
        "single-timer",
        visible.at(-1)?.classList.contains("timer") &&
          visible.length <= 3 &&
          visible[0]?.classList.contains("overview-tasks") &&
          visible.every((n) => n.matches(".overview-tasks,.agenda,.timer")),
      );
    }
    $("#metrics").hidden = true;
    $("#insights").hidden = query.view !== "all" || !simple;
    if (!simple) {
      $("#studio").hidden =
        $(".board").hidden =
        $("#smart-day").hidden =
        $(".welcome").hidden =
          true;
    }
    record();
  }
  return { update, init, record, switchTab, recover, find, closeSearch };
}
