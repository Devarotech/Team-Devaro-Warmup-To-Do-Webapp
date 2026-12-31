import { workspace } from "./workspace.js";
import { taskEditor } from "./task-editor.js";
import { createSix } from "./six.js";
import { modeLayout } from "./six-model.js";
import { isLite, setLite } from "./lite.js";

import { draftSteps } from "./assistant.js";
import { connections } from "./connections.js";
import { forgetOffline } from "./vault.js";
import { applyLayout, layoutEditor } from "./layout.js";
import { createStudio } from "./studio.js";
import { setupCalendarSubscription } from "./calendar-subscription.js";
import { setupDelivery } from "./notifications.js";
import { setupReminders, scheduleFields, scheduleTags } from "./reminders.js";
import { nextDue } from "./schedule.js";
import { accountChanged, request } from "./api.js";
import { connect } from "./sync.js";
import { dragHandle } from "./drag.js";
import { selectTasks, matchesDate, todayKey, dateLabel, orderAfterMove } from "./model.js";

const $ = (s) => document.querySelector(s);
const el = (tag, text, cls) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
};
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const use = document.createElementNS(svg.namespaceURI, "use");
  use.setAttribute("href", "/assets/icons.svg#" + name);
  svg.setAttribute("aria-hidden", "true");
  svg.append(use);
  return svg;
}
for (const parent of [document, $("#task-row").content]) {
  for (const node of parent.querySelectorAll("[data-icon]")) node.append(icon(node.dataset.icon));
}
const views = [
  ["overview", "Home", "layout-grid"],
  ["today", "Today", "calendar-check"],
  ["all", "All tasks", "list-checks"],
  ["upcoming", "Upcoming", "calendar-days"],
  ["overdue", "Overdue", "clock-3"],
  ["calendar", "Calendar", "calendar-range"],
];
const priorities = ["high", "medium", "low"];
const dates = { today: "Today", upcoming: "Upcoming", overdue: "Overdue", none: "No date" };
const colors = ["green", "blue", "purple", "orange", "rose", "teal"];
const mobile = matchMedia("(max-width: 820px)");
const dialog = $("#dialog"),
  fields = $("#fields"),
  editor = $("#editor");
const query = {
  selected: todayKey(),
  view: "overview",
  status: "All",
  priority: "",
  date: "",
  query: "",
};
let data,
  tasks = [],
  visible = [],
  today = todayKey(),
  toastTimer,
  dialogAction,
  revision;
const current = () => data.lists.find((l) => l.id === query.view);
const plural = (count, noun) => count + " " + noun + (count === 1 ? "" : "s");

function notice(message) {
  clearTimeout(toastTimer);
  $("#toast").textContent = message;
  $("#toast").hidden = false;
  toastTimer = setTimeout(() => ($("#toast").hidden = true), 4000);
}
function status(message, retry = true) {
  const box = $("#connection");
  box.hidden = !message;
  box.querySelector("span").textContent = message;
  $("#retry").hidden = !retry;
  box.querySelector("i").hidden = !retry;
  if (!retry) box.hidden = true;
  const syncInfo = $("#sync-info");
  syncInfo.textContent = message || "";
  syncInfo.hidden = retry || !message;
  $("#main").setAttribute("aria-busy", String(!retry));
}
function showConflict(latest) {
  if (!latest) return;
  const box = el("div", null, "draft-choice");
  box.dataset.conflict = "true";
  box.append(
    el("strong", "Saved on another device"),
    el(
      "p",
      [
        latest.label,
        latest.listName,
        latest.dueDate || "No date",
        latest.priority + " priority",
        latest.description,
        ...(latest.subtasks || []).map((s) => s.label),
      ]
        .filter(Boolean)
        .join(" · "),
    ),
  );
  const saved = el("button", "Open latest", "sx-button");
  saved.type = "button";
  saved.onclick = () => openTask(latest);
  const review = el("button", "Review my draft", "sx-button");
  review.type = "button";
  review.onclick = () => {
    box.remove();
    fields.querySelector("[name=label]").focus();
  };
  box.append(saved, review);
  fields.querySelector("[data-conflict]")?.remove();
  fields.prepend(box);
  review.focus();
}
function restored(op, error) {
  if (op.path.startsWith("/tasks/") && op.method === "PATCH" && op.body.label) {
    const t = tasks.find((t) => t.id === op.path.split("/")[2]);
    if (t) {
      openTask({ ...t, ...op.body });
      showConflict(t);
      $("#dialog-error").textContent = error + " Your edit is restored. Compare before saving.";
      return;
    }
  }
  if (op.path.endsWith("/tasks") && op.method === "POST" && data.lists.length) {
    openTask(null, { ...op.body, listId: op.path.split("/")[2] });
    $("#dialog-error").textContent = error + " Check for an existing copy before adding it.";
  } else notice(error);
}
setupCalendarSubscription(() => data.accountId);
const delivery = setupDelivery();
const reminders = setupReminders({
  openTask,
  change: (id, action) => sync.save("/tasks/" + id + "/reminder", "POST", { action }),
});
const studio = createStudio({
  el,
  icon,
  notice,
  openTask,
  choose,
  commit,
  options,
  onFilter: (name) => {
    query.status = name;
    paint();
    document.querySelector('[data-filter="' + name + '"]')?.focus({ preventScroll: true });
  },
  edit: {
    begin,
    show,
    fields,
    field,
    input,
    select,
    dialog,
    persist: (...args) => sync.save(...args),
    save: (...args) => sync.save(...args, revision),
  },
});
const sync = connect({ render, status, notice, restored });
const six = createSix({
  get: () => data,
  items: () => tasks,
  scoped: () => visible,
  switchTab: (tab) => desk.switchTab(tab),
  scopeName: () => $("#section-name").textContent,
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
  save: (...args) => sync.save(...args, revision),
  commit,
});
const desk = workspace({
  get: () => data,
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
  save: (...args) => sync.save(...args),
  notice,
  fields,
});
$("#retry").onclick = sync.retry;
const liteButton = $("#data-saver");
function labelLite() {
  liteButton.setAttribute("aria-pressed", String(isLite()));
  liteButton.querySelector("span").textContent = "Low data · " + (isLite() ? "On" : "Off");
}
labelLite();
liteButton.onclick = () => {
  setLite(!isLite());
  labelLite();
  drawer(false);
  notice(
    isLite()
      ? "Low data on. Slower background checks, manual weather and calendar refresh."
      : "Standard updates restored.",
  );
};
$("#account-security").onclick = async function () {
  if (this.disabled) return;
  this.disabled = true;
  try {
    const { accountSecurity } = await import("./security.js");
    accountSecurity({ get: () => data, el, begin, fields, dialog, input, show, notice });
    this.disabled = false;
    this.click();
  } catch {
    this.disabled = false;
    notice("Could not load account security. Please try again.");
  }
};
connections({
  get: () => data,
  el,
  icon,
  notice,
  busy: sync.busy,
  edit: {
    begin,
    input,
    fields,
    select,
    show,
    dialog,
    save: (...args) => sync.save(...args, revision),
    persist: (...args) => sync.save(...args),
  },
});

function drawer(open) {
  open = mobile.matches && open;
  $("#side").classList.toggle("expanded", open);
  $("#side").inert = !data || (mobile.matches && !open);
  $("#main").inert = open;
  $("#shade").hidden = !open;
  $("#menu").setAttribute("aria-expanded", String(open));
  if (open) $("#close-side").focus();
}
$("#menu").onclick = () => drawer(true);
$("#close-side").onclick = $("#shade").onclick = () => {
  drawer(false);
  $("#menu").focus();
};
mobile.onchange = () => drawer(false);
drawer(false);
document.addEventListener("keydown", (e) => {
  if (document.querySelector("dialog[open]")) return;
  if (
    (e.ctrlKey || e.metaKey) &&
    !e.shiftKey &&
    e.key.toLowerCase() === "z" &&
    !$("#undo-bar").hidden &&
    !["INPUT", "TEXTAREA"].includes(e.target.tagName)
  ) {
    e.preventDefault();
    $("#undo").click();
    return;
  }
  if (e.key === "Escape" && !$("#shade").hidden) $("#close-side").click();
  if (
    e.key === "/" &&
    !e.target.closest("input,select,textarea,[contenteditable]") &&
    !e.ctrlKey &&
    !e.metaKey
  ) {
    e.preventDefault();
    drawer(false);
    desk.find();
  }
});
$("#logout").onclick = async () => {
  if (sync.busy()) return notice("Wait for your change to sync before signing out.");
  try {
    await request("/auth/logout", "POST");
    try {
      for (const k of Object.keys(sessionStorage))
        if (k.includes(data.accountId)) sessionStorage.removeItem(k);
    } catch {}
    await forgetOffline().catch(() => {});
    accountChanged();
    location.replace("/login");
  } catch (err) {
    notice(err.message);
  }
};
function reset() {
  Object.assign(query, { status: "All", date: "", priority: "", query: "" });
  $("#search").value = "";
  desk.closeSearch();
}
function choose(view = "all", status = "All", tab = "overview") {
  desk.record();
  six.state.tab = tab;
  reset();
  query.view = view;
  query.status = status;
  desk.record(true);
  try {
    sessionStorage.setItem("view." + data.accountId, view);
  } catch {}
  drawer(false);
  paint();
}
for (const link of document.querySelectorAll("#dock [data-go]")) {
  link.onclick = () => {
    choose(link.dataset.go);
    scrollTo(0, 0);
  };
}

function render(state) {
  if (!data) {
    try {
      query.view = sessionStorage.getItem("view." + state.accountId) || "overview";
    } catch {}
  }
  const initial = !data;
  data = state;
  if (initial) {
    drawer(false);
    $("#profile-menu").disabled = $("#menu").disabled = false;
    desk.init();
  }
  data.clockOffset = data.serverNow ? data.serverNow - Date.now() : 0;
  showUndo(state.undo);
  preferences();
  applyLayout(modeLayout(data));
  if (!current() && !views.some((v) => v[0] === query.view)) query.view = "all";
  tasks = data.lists
    .flatMap((list) =>
      list.tasks.map((t) => ({ ...t, listId: list.id, listName: list.name, color: list.color })),
    )
    .sort((a, b) => a.position - b.position);
  const name = data.displayName || cap(data.email.split("@")[0].split(/[._+-]/)[0]) || "there";
  $("#name").textContent = name;
  $("#email").textContent = data.email.endsWith("@preview.invalid") ? "Demo workspace" : data.email;
  $("#email").title = $("#email").textContent;
  if (!$("#avatar img")) $("#avatar").textContent = name.slice(0, 1).toUpperCase();
  $("#loading").hidden = true;
  $("#dashboard").hidden = false;
  reminders.update(tasks);
  delivery.bind(data);
  paint();
}
function navButton(id, title, graphic, count) {
  const button = el("button");
  const label = el("span", title, "nav-title");
  button.title = title;
  if (id === query.view) button.setAttribute("aria-current", "page");
  const badge = el("span", count, "badge");
  badge.append(el("span", count === 1 ? " open task" : " open tasks", "visually-hidden"));
  button.append(graphic, label);
  if (id !== "overview" && id !== "calendar") button.append(badge);
  button.onclick = () => {
    choose(id);
    if (id === "overview") $("#my-work").focus({ preventScroll: true });
    else if (id === "calendar") $("#days [aria-pressed=true]").focus();
    else $("#task-heading").focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  };
  return button;
}
function salutation(now) {
  const hour = now.getHours();
  return "Good " + (hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening") + ", ";
}
function paint() {
  $("#dock").hidden = false;
  for (const link of document.querySelectorAll("#dock [data-go]")) {
    link.setAttribute("aria-pressed", String(query.view === link.dataset.go));
  }
  const open = tasks.filter((t) => !t.done);
  const due = open.filter((t) => matchesDate(t, "today", today)).length;
  const late = open.filter((t) => matchesDate(t, "overdue", today)).length;
  const now = new Date();
  $("#date").textContent = now.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
  const summary = !tasks.length
    ? "What would you like to get done today?"
    : !open.length
      ? "You’re all caught up. Enjoy the rest of your day!"
      : due
        ? `You have ${plural(due, "task")} due today${late ? " and " + late + " overdue" : ""}.`
        : late
          ? `You have ${plural(late, "overdue task")} to catch up on.`
          : "You’re on track. Nothing is due today.";
  const intro = $("#intro");
  if (due || late) {
    const short = [due && due + " due today", late && late + " overdue"]
      .filter(Boolean)
      .join(" · ");
    intro.replaceChildren(el("span", summary), el("span", short, "short-summary"));
  } else intro.textContent = summary;
  $("#views").replaceChildren(
    ...views.map(([id, title, name]) =>
      navButton(
        id,
        title,
        icon(name),
        id === "calendar"
          ? open.filter((t) => t.dueDate).length
          : id === "all"
            ? open.length
            : open.filter((t) => matchesDate(t, id, today)).length,
      ),
    ),
  );
  $("#my-lists").replaceChildren(
    ...data.lists.map((list) =>
      navButton(list.id, list.name, el("i", null, "dot " + list.color), list.openCount),
    ),
  );
  $("#metrics").replaceChildren(
    ...[
      ["Total tasks", tasks.length, "layers", "all", "All"],
      ["Open", open.length, "circle-dashed", "all", "Open"],
      ["Completed", tasks.length - open.length, "circle-check", "all", "Done"],
      ["Overdue", late, "clock-3", "overdue", "All"],
    ].map(([title, total, symbol, view, filter]) => {
      const b = el("button");
      const shape = el("i");
      shape.append(icon(symbol));
      b.append(shape, el("span", title), el("strong", total));
      b.onclick = () => choose(view, filter);
      return b;
    }),
  );
  const list = current();
  $("#task-heading").textContent = query.query
    ? "Search results"
    : (list?.name ?? views.find((v) => v[0] === query.view)[1]);
  $("#calendar").hidden = query.view !== "calendar";
  const home = query.view === "overview";
  visible = selectTasks(tasks, query, today);
  $("#studio").hidden = !home;
  $("#smart-day").hidden = !home;
  $("#coach").hidden = !home;
  $(".board").hidden = home;
  $(".welcome").hidden = query.view === "calendar";
  $("#metrics").hidden = home || query.view === "calendar";
  $("#clock").hidden = !home;
  if (home) {
    $("#greeting").replaceChildren(salutation(now), el("span", $("#name").textContent), " 👋");
  } else $("#greeting").textContent = salutation(now) + $("#name").textContent + "!";
  studio.render(data, tasks, today, visible, query.status);
  if (home && !data.lists.length) $("#start-list").append($("#empty"));
  else $(".board footer").before($("#empty"));
  $("#insights").hidden = query.view !== "all";
  if (query.view === "all") insights();
  if (query.view === "calendar") drawMonth();
  $("#rename").hidden = $("#del-list").hidden = !list;
  $("#add span").textContent = data.lists.length ? "Add task" : "New list";
  $("#add").hidden = !data.lists.length;
  if (!home || !data.lists.length) paintRows();
  $("#calendar").hidden =
    six.state.tab !== "month" && !(query.view === "calendar" && six.state.tab === "overview");
  if (six.state.tab === "month") {
    drawMonth();
    $("#task-heading").textContent = list?.name ?? views.find((v) => v[0] === query.view)[1];
  }
  desk.update(tasks, today);
  six.render(home);
  if (six.state.tab === "month") {
    const dayItems = visible.filter(
      (t) => t.dueDate === query.selected || t.block?.day === query.selected,
    );
    const unscheduled = visible.filter((t) => !t.dueDate && !t.block);
    const panel = el("section", null, "day-matches");
    panel.append(
      el("h2", dayTitle(query.selected)),
      el(
        "p",
        dayItems.length + " matching tasks · " + unscheduled.length + " undated tasks in List",
      ),
    );
    for (const t of dayItems) {
      const b = el("button", t.label, "sx-button");
      b.onclick = () => openTask(t);
      panel.append(b);
    }
    $("#six-space").hidden = false;
    $("#six-space").append(panel);
    $("#calendar").after($("#six-space"));
  } else $("#switch-zone").after($("#six-space"));
}
function taskRow(task) {
  const row = $("#task-row").content.firstElementChild.cloneNode(true);
  row.dataset.id = task.id;
  row.classList.toggle("done", task.done);
  const tick = row.querySelector(".tick");
  tick.setAttribute("aria-checked", String(task.done));
  tick.setAttribute("aria-label", task.label);
  tick.onclick = async () => {
    const next = nextDue(task.dueDate, task.schedule?.repeat, task.schedule?.anchorDay);
    const saved = await commit(
      "/tasks/" + task.id,
      "PATCH",
      { done: !task.done },
      task.done
        ? "Task reopened"
        : next
          ? "Completed · Next due " + dateLabel(next, today)
          : "Task completed",
    );
    if (saved) focusRow(task.id, ".tick");
  };
  const text = row.querySelector(".label");
  text.textContent = task.label;
  text.title = "Edit task";
  text.setAttribute("aria-label", "Edit " + task.label);
  text.onclick = () => openTask(task);
  const actionGroup = el("div", null, "task-actions");
  const star = el("button", null, "icon star");
  star.append(icon("star"));
  star.setAttribute("aria-label", (task.starred ? "Unstar " : "Star ") + task.label);
  star.setAttribute("aria-pressed", String(task.starred));
  star.onclick = () =>
    commit("/tasks/" + task.id, "PATCH", { starred: !task.starred }, "Star updated");
  actionGroup.append(star);
  if (!task.done) {
    const focus = el("button", null, "icon row-focus");
    focus.append(icon("circle-play"));
    focus.setAttribute("aria-label", "Focus on " + task.label);
    focus.onclick = () => studio.startFocus(task);
    actionGroup.append(focus);
  }
  const moreButton = row.querySelector(".more");
  moreButton.before(actionGroup);
  actionGroup.append(moreButton);
  if (task.description || task.subtasks.length) details(row, task);
  if (task.schedule) scheduleTags(row, task, icon, () => openTask(task));
  const tag = row.querySelector(".tag");
  tag.classList.add(task.color);
  tag.querySelector("span").textContent = task.listName;
  tag.title = task.listName;
  const due = row.querySelector(".due");
  due.querySelector("span").textContent = dateLabel(task.dueDate, today) || "No date";
  due.title = task.dueDate || "No due date";
  if (matchesDate(task, "overdue", today)) {
    due.title = "Overdue · " + task.dueDate;
    due.setAttribute("aria-label", due.title);
  }
  due.classList.toggle("late", Boolean(matchesDate(task, "overdue", today)));
  due.classList.toggle("today", task.dueDate === today && !task.done);
  const flag = row.querySelector(".priority");
  flag.classList.add(task.priority);
  flag.querySelector("span").textContent = cap(task.priority);
  flag.title = cap(task.priority) + " priority";
  const grip = row.querySelector(".grip"),
    more = row.querySelector(".more");
  dragHandle(grip, row, (id) => reorder(task.id, id));
  more.onclick = grip.onclick = () => options(task);
  grip.setAttribute("aria-label", "Move " + task.label);
  more.setAttribute("aria-label", "Options for " + task.label);
  row.onkeydown = (e) => {
    if (e.altKey && ["ArrowUp", "ArrowDown"].includes(e.key)) {
      e.preventDefault();
      const index = visible.indexOf(task);
      const dest = visible[index + (e.key === "ArrowUp" ? -1 : 1)];
      if (dest) reorder(task.id, dest.id);
    }
  };
  return row;
}
function paintRows() {
  visible = selectTasks(tasks, query, today);
  for (const b of document.querySelectorAll(".tabs button"))
    b.setAttribute("aria-pressed", String(b.textContent === query.status));
  const filters = [query.priority && cap(query.priority) + " priority", dates[query.date]].filter(
    Boolean,
  );
  $("#filter-count").textContent = filters.length;
  $("#filter-count").hidden = !filters.length;
  $("#criteria").hidden = !filters.length && !query.query;
  $("#criteria span").textContent = [...filters, query.query && "“" + query.query + "”"]
    .filter(Boolean)
    .join(" · ");
  $("#tasks").replaceChildren(...visible.map(taskRow));
  const done = visible.filter((t) => t.done).length;
  $("#count").textContent = plural(visible.length, "task") + " · " + done + " completed";
  $("#clear").hidden = !done;
  $("#empty").hidden = !!visible.length;
  const first = !data.lists.length,
    filtered = !!(filters.length || query.query || query.status !== "All");
  $("#empty h3").textContent = first
    ? "Create your first list"
    : filtered
      ? "No matching tasks"
      : query.view === "overdue"
        ? "Nothing overdue"
        : "No tasks here yet";
  $("#empty p").textContent = first
    ? "Group your tasks into lists for work, school or home."
    : filtered
      ? "Try a different search or reset your filters."
      : "Add a task or explore your other lists.";
  $("#empty-action").textContent = first
    ? "Create list"
    : filtered
      ? "Reset filters"
      : query.view === "overdue"
        ? "View all tasks"
        : "Add task";
  $("#empty-action").onclick = () =>
    first
      ? openList()
      : filtered
        ? choose(query.view)
        : query.view === "overdue"
          ? choose()
          : openTask();
}
function focusRow(id, selector) {
  const row = [...document.querySelectorAll(".task")].find((r) => r.dataset.id === id);
  (row?.querySelector(selector) || $("#task-heading")).focus({ preventScroll: true });
}
async function commit(path, method, body, message, version) {
  try {
    const result = await sync.save(path, method, body, version);
    notice(result ? message : "Change pending. We’ll retry when connected.");
    return result;
  } catch (err) {
    notice(err.message);
  }
}
async function reorder(from, to) {
  const a = visible.findIndex((t) => t.id === from),
    b = visible.findIndex((t) => t.id === to);
  if (a < 0 || b < 0 || a === b) return;
  const ids = orderAfterMove(visible, a, b);
  if (await commit("/tasks/order", "POST", { ids }, "Task moved")) focusRow(from, ".grip");
}
$("#reset").onclick = () => {
  reset();
  paint();
};
for (const b of document.querySelectorAll(".tabs button"))
  b.onclick = () => {
    query.status = b.textContent;
    paint();
  };
function updateDay() {
  if (data && today !== todayKey()) {
    if (query.selected === today) query.selected = todayKey();
    today = todayKey();
    paint();
  } else if (data && query.view === "overview") {
    const prefix = $("#greeting").firstChild;
    const current = salutation(new Date());
    if (prefix?.nodeType === Node.TEXT_NODE && prefix.data !== current) prefix.data = current;
  }
}
setInterval(updateDay, 15000);
addEventListener("focus", updateDay);
document.addEventListener("visibilitychange", updateDay);

function field(label, node) {
  const wrapper = el("label", label);
  wrapper.append(node);
  fields.append(wrapper);
  return node;
}
function input(label, name, value, limit, type = "text") {
  const node = el("input");
  node.type = type;
  node.name = name;
  node.value = value || "";
  if (limit) {
    node.maxLength = limit;
    node.required = true;
  }
  if (type === "date") {
    node.min = "1000-01-01";
    node.max = "9999-12-31";
  }
  return field(label, node);
}
function select(label, name, choices, selected) {
  const node = el("select");
  node.name = name;
  for (const [value, title] of choices) node.add(new Option(title, value));
  node.value = selected;
  return field(label, node);
}
function begin(title, button, submit, danger = false) {
  drawer(false);
  fields.cleanup?.();
  delete fields.cleanup;
  delete dialog.protect;
  delete dialog.saved;
  if (dialog.open) dialog.close();
  revision = data.revision;
  dialogAction = submit;
  fields.replaceChildren();
  delete dialog.dataset.task;
  $("#dialog-title").textContent = title;
  $("#save").disabled = false;
  $("#save").hidden = !button;
  $("#save").textContent = button || "Save";
  $("#save").classList.toggle("danger", danger);
  $("#dialog-error").textContent = "";
  $("#cancel").textContent = "Cancel";
}
function show() {
  dialog.showModal();
  const target =
    (dialog.dataset.task && fields.querySelector("[name=label]")) ||
    fields.querySelector("input,select,textarea,button") ||
    $("#cancel");
  target.focus();
  if (target.type === "text") target.select();
}
function action(title, symbol, handler, disabled = false) {
  const button = el("button", title, "option");
  button.prepend(icon(symbol));
  button.type = "button";
  button.disabled = disabled;
  button.onclick = () => {
    dialog.close();
    handler();
  };
  fields.append(button);
}
function closeEditor() {
  if (!editor.dataset.busy && !dialog.protect?.()) dialog.close();
}
$("#close").onclick = $("#cancel").onclick = closeEditor;
dialog.oncancel = (e) => {
  if (editor.dataset.busy || dialog.protect?.()) e.preventDefault();
};
editor.onsubmit = async (e) => {
  e.preventDefault();
  if (!dialogAction || $("#save").disabled || editor.dataset.busy) return;
  const form = Object.fromEntries(new FormData(editor));
  $("#dialog-error").textContent = "";
  editor.dataset.busy = "yes";
  const disabled = [...editor.querySelectorAll("button:not(:disabled)")];
  for (const b of disabled) b.disabled = true;
  try {
    const result = await dialogAction(form);
    if (result === false) return;
    dialog.saved?.();
    delete dialog.saved;
    dialog.close();
    if (result === null) notice("Change pending. We’ll retry when connected.");
  } catch (err) {
    $("#dialog-error").textContent = err.message;
    if (err.status === 409) {
      revision = data.revision;
      if (dialog.dataset.task) {
        $("#dialog-error").textContent += " Compare your draft with the latest task before saving.";
        showConflict(tasks.find((t) => t.id === dialog.dataset.task));
      }
    }
  } finally {
    delete editor.dataset.busy;
    for (const b of disabled) b.disabled = false;
  }
};

function openList(list) {
  begin(list ? "Rename list" : "New list", list ? "Save changes" : "Create list", async (form) => {
    const result = await sync.save(
      list ? "/lists/" + list.id : "/lists",
      list ? "PATCH" : "POST",
      form,
      revision,
    );
    if (result) {
      choose(result.changedId);
      notice(list ? "List updated" : "List created");
      $("#add").focus();
    }
    return result;
  });
  input("List name", "name", list?.name, 80).placeholder = "e.g. Personal";
  const palette = el("fieldset");
  palette.append(el("legend", "List color"));
  for (const color of colors) {
    const label = el("label", null, "swatch " + color);
    const radio = el("input");
    radio.type = "radio";
    radio.name = "color";
    radio.value = color;
    radio.setAttribute("aria-label", cap(color));
    radio.checked = color === (list?.color ?? colors[data.lists.length % colors.length]);
    label.title = cap(color);
    label.append(radio, icon("check"));
    palette.append(label);
  }
  fields.append(palette);
  show();
}
function dateShortcuts(input) {
  const group = el("div", null, "date-shortcuts");
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", "Quick due dates");
  const buttons = [];
  function update() {
    const now = new Date();
    for (const [button, days] of buttons) {
      const next = new Date(now);
      next.setDate(next.getDate() + days);
      button.dataset.date = todayKey(next);
      button.setAttribute("aria-pressed", String(input.value === button.dataset.date));
    }
  }
  for (const [label, days] of [
    ["Today", 0],
    ["Tomorrow", 1],
    ["In 7 days", 7],
  ]) {
    const button = el("button", label);
    button.type = "button";
    button.onclick = () => {
      update();
      input.value = button.dataset.date;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    };
    group.append(button);
    buttons.push([button, days]);
  }
  for (const event of ["input", "change"]) input.addEventListener(event, update);
  fields.append(group);
  update();
}

function openTask(task, draft) {
  if (!data.lists.length) return openList();
  const item = task || draft || {};
  const preferred = data.lists.find((l) => l.id === item.listId) || current() || data.lists[0];
  begin(task ? "Edit task" : "New task", task ? "Save changes" : "Add task", async (form) => {
    form.dueDate = form.dueDate || null;
    form.estimate = Number(form.estimate);
    if (!item.done) form.schedule = readSchedule();
    form.subtasks = [...fields.querySelectorAll(".step")].map((row) => ({
      label: row.querySelector("input[type=text]").value.trim(),
      done: row.querySelector("input[type=checkbox]").checked,
    }));
    const dest = form.listId;
    if (!task) delete form.listId;
    const result = await sync.save(
      task ? "/tasks/" + task.id : "/lists/" + dest + "/tasks",
      task ? "PATCH" : "POST",
      form,
      revision,
    );
    if (result) {
      if (!task && query.view !== "overview" && !visible.some((t) => t.id === result.changedId))
        choose(dest);
      notice(task ? "Task updated" : "Task added");
    }
    return result;
  });
  input("Task name", "label", item.label, 300).placeholder = "What needs to get done?";
  select(
    "List",
    "listId",
    data.lists.map((l) => [l.id, l.name]),
    preferred.id,
  );
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const defaultDate =
    query.view === "calendar" || six.state.tab === "month"
      ? query.selected
      : query.view === "today"
        ? today
        : query.view === "upcoming"
          ? todayKey(tomorrow)
          : "";
  const dueInput = input(
    "Due date",
    "dueDate",
    task ? task.dueDate : (item.dueDate ?? defaultDate),
    null,
    "date",
  );
  if (!item.done) dateShortcuts(dueInput);
  select(
    "Priority",
    "priority",
    priorities.map((p) => [p, cap(p)]),
    item.priority || query.priority || "medium",
  );
  const estimate = input("Estimated minutes", "estimate", item.estimate || 25, null, "number");
  estimate.required = true;
  estimate.min = "5";
  estimate.max = "480";
  select(
    "Energy needed",
    "effort",
    [
      ["auto", "Estimate from duration"],
      ["low", "Low · light task"],
      ["medium", "Medium · steady work"],
      ["high", "High · deep work"],
    ],
    item.effort || "auto",
  );
  if (item.block) {
    const { start, end, day } = item.block;
    fields.append(
      el(
        "p",
        `Planned for ${dateLabel(day, today)}, ${start} – ${end}. Changing the estimate removes this time block.`,
      ),
    );
    action("Remove time block", "calendar-clock", () =>
      commit("/tasks/" + task.id, "PATCH", { unschedule: true }, "Time block removed", revision),
    );
  }
  const readSchedule = item.done ? null : scheduleFields(fields, item, today, delivery.channels);
  taskFields(item);
  if (task) {
    const remove = el("button", "Delete task", "danger-link");
    remove.type = "button";
    remove.onclick = () => deleteTask(task);
    fields.append(remove);
  }
  taskEditor({ fields, dialog, item, el, account: data.accountId });
  show();
}
function confirmChange(title, explanation, button, path, method, body, message, after) {
  begin(
    title,
    button,
    async () => {
      const result = await sync.save(path, method, body, revision);
      if (result) {
        after?.();
        if (!result.undo) notice(message);
      }
      return result;
    },
    true,
  );
  fields.append(el("p", explanation));
  show();
}
function deleteTask(task) {
  confirmChange(
    "Delete task",
    "Delete “" + task.label + "”? You can undo the latest deletion for 60 seconds.",
    "Delete",
    "/tasks/" + task.id,
    "DELETE",
    {},
    "Task deleted",
  );
}
function options(task) {
  const index = visible.indexOf(task);
  begin("Task options", null, null);
  fields.append(el("p", task.label));
  action("Edit task", "pencil", () => openTask(task));
  if (!task.done)
    action("Start focus", "circle-play", () => {
      studio.startFocus(task);
    });
  if (task.block && !task.done)
    action("Add to Google Calendar", "calendar-days", () => {
      const stamp = (t) => task.block.day.replaceAll("-", "") + "T" + t.replace(":", "") + "00";
      const url = new URL("https://calendar.google.com/calendar/render");
      url.search = new URLSearchParams({
        action: "TEMPLATE",
        text: task.label,
        dates: stamp(task.block.start) + "/" + stamp(task.block.end),
        ctz: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
      begin("Add to Google Calendar", null, null);
      const link = el("a", "Open Google Calendar", "coach-action");
      link.href = url.href;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      fields.append(
        el(
          "p",
          "Google will receive this task’s title and scheduled time. Review and save there. This creates a separate event.",
        ),
        link,
      );
      show();
    });
  action("Move up", "arrow-up", () => reorder(task.id, visible[index - 1].id), index === 0);
  action(
    "Move down",
    "arrow-down",
    () => reorder(task.id, visible[index + 1].id),
    index === visible.length - 1,
  );
  action("Delete task", "trash-2", () => deleteTask(task));
  show();
}
$("#filter").onclick = () => {
  begin("Filter tasks", "Apply filters", (form) => {
    Object.assign(query, form);
    paint();
  });
  select(
    "Priority",
    "priority",
    [["", "Any priority"], ...priorities.map((p) => [p, cap(p)])],
    query.priority,
  );
  select("Due date", "date", [["", "Any date"], ...Object.entries(dates)], query.date);
  action("Reset filters", "refresh-cw", () => {
    reset();
    paint();
  });
  show();
};
$("#add").onclick = () => openTask();
$("#fresh-task").onclick = () => openTask(null, { dueDate: today });
$("#new-list").onclick = $("#add-list").onclick = () => {
  if (data) openList();
};
$("#rename").onclick = () => openList(current());
$("#del-list").onclick = () => {
  const l = current();
  confirmChange(
    "Delete list",
    "Delete “" + l.name + "” and all its tasks? You can undo the latest deletion for 60 seconds.",
    "Delete",
    "/lists/" + l.id,
    "DELETE",
    {},
    "List deleted",
    () => choose(),
  );
};
$("#clear").onclick = () => {
  const ids = visible.filter((t) => t.done).map((t) => t.id);
  if (!ids.length) return;
  confirmChange(
    "Clear completed",
    "Remove " +
      plural(ids.length, "completed task") +
      " from this view? Tasks outside your current filters will stay. You can undo the latest deletion for 60 seconds.",
    "Clear completed",
    "/tasks/clear",
    "POST",
    { ids },
    "Completed tasks cleared",
  );
};

// Calendar uses local noon to preserve dates across daylight-saving changes.
const localDay = (key) => new Date(key + "T12:00:00");
const dayTitle = (key) =>
  localDay(key).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
function pickDay(key, focus = true) {
  if (key < "1000-01-01" || key > "9999-12-31" || key.length !== 10) return;
  query.selected = key;
  if (query.view === "calendar" || six.state.tab === "month") {
    paint();
  } else choose("calendar");
  if (focus) $("#days [aria-pressed=true]").focus();
}
function shiftMonth(delta) {
  const d = localDay(query.selected),
    day = d.getDate();
  d.setMonth(d.getMonth() + delta, 1);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  pickDay(todayKey(d), false);
}
$("#prev").onclick = () => shiftMonth(-1);
$("#next").onclick = () => shiftMonth(1);
$("#go-today").onclick = () => pickDay(today);
$("#days").onkeydown = (e) => {
  const offset = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 7, ArrowUp: -7 }[e.key];
  if (!offset) return;
  e.preventDefault();
  const date = localDay(query.selected);
  date.setDate(date.getDate() + offset);
  pickDay(todayKey(date));
};
function drawMonth() {
  const d = localDay(query.selected);
  $("#month").textContent = d.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  $("#task-heading").textContent = dayTitle(query.selected);
  const scoped = six.state.tab === "month" ? visible : tasks;
  studio.calendarEvents(
    {
      ...data,
      lists: data.lists.map((l) => ({ ...l, tasks: scoped.filter((t) => t.listId === l.id) })),
    },
    query.selected,
  );
  const eventDates = new Set(
    (data.planner || []).filter((e) => e.kind === "event").map((e) => e.day),
  );
  const dates = $("#days");
  dates.replaceChildren();
  const month = d.getMonth();
  d.setDate(1);
  const grouped = new Map();
  for (const t of scoped)
    for (const key of new Set([t.dueDate, t.block?.day].filter(Boolean))) {
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key).push(t);
    }
  for (let blank = 0; blank < (d.getDay() + 6) % 7; blank++) dates.append(el("span"));
  while (d.getMonth() === month) {
    const key = todayKey(d),
      selected = query.selected === key;
    const group = grouped.get(key) ?? [],
      open = group.filter((t) => !t.done);
    const btn = el("button", d.getDate());
    btn.dataset.date = key;
    btn.setAttribute("aria-pressed", String(selected));
    btn.tabIndex = selected ? 0 : -1;
    btn.append(
      el(
        "span",
        d.toLocaleDateString("en-US", { month: "long", year: "numeric" }) +
          (group.length ? ", " : ", no tasks"),
        "visually-hidden",
      ),
    );
    if (key === today) btn.setAttribute("aria-current", "date");
    if (group.length) {
      const mark = el("small", group.length);
      if (key < today && open.length) mark.className = "past";
      if (!open.length) mark.className = "finished";
      btn.append(
        mark,
        el(
          "span",
          (group.length === 1 ? " task, " : " tasks, ") + open.length + " open",
          "visually-hidden",
        ),
      );
      btn.title = group.map((t) => t.label).join("\n");
    }
    if (eventDates.has(key)) {
      btn.classList.add("has-event");
      btn.append(el("span", ", scheduled events", "visually-hidden"));
    }
    btn.onclick = () => pickDay(key);
    dates.append(btn);
    d.setDate(d.getDate() + 1);
  }
}
function insights() {
  const due = tasks.filter((t) => t.dueDate === today);
  const complete = due.filter((t) => t.done).length;
  const pct = due.length ? Math.round((100 * complete) / due.length) : 0;
  $("#arc").setAttribute("stroke-dasharray", pct + " 100");
  $(".ring b").textContent = pct + "%";
  $("#daily-label").textContent = due.length
    ? complete + " of " + due.length + " done"
    : "Nothing due";
  $("#daily").onclick = () => choose("today");
  const week = [];
  for (let offset = -6; offset <= 0; offset++) {
    const d = localDay(today);
    d.setDate(d.getDate() + offset);
    const key = todayKey(d);
    const n = tasks.filter(
      (t) => t.done && t.completedAt && todayKey(new Date(t.completedAt)) === key,
    ).length;
    week.push({ d, key, n });
  }
  const total = week.reduce((sum, t) => sum + t.n, 0);
  $("#week-total").textContent = total + " done";
  const max = Math.max(1, ...week.map((t) => t.n));
  $("#weekly").replaceChildren(
    ...week.map(({ d, key, n }) => {
      const col = el("span");
      col.title = dayTitle(key) + ", " + plural(n, "completed task");
      col.setAttribute("role", "img");
      col.setAttribute("aria-label", col.title);
      const bar = el("i");
      bar.style.height = (n ? Math.round((30 * n) / max) : 3) + "px";
      if (!n) bar.className = "zero";
      col.append(el("b", n), bar, el("small", d.toLocaleDateString("en-US", { weekday: "short" })));
      return col;
    }),
  );
  const upcoming = tasks
    .filter((t) => !t.done && t.dueDate >= today)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    .slice(0, 3);
  $("#up-next").replaceChildren(
    ...upcoming.map((t) => {
      const b = el("button");
      b.title = t.label;
      b.append(
        el("i", null, "dot " + t.color),
        el("span", t.label),
        el("small", dateLabel(t.dueDate, today)),
      );
      b.onclick = () => openTask(t);
      return b;
    }),
  );
  if (!upcoming.length) $("#up-next").textContent = "No deadlines ahead.";
}

function taskFields(item) {
  const area = el("textarea");
  area.maxLength = 1500;
  area.rows = 2;
  area.name = "description";
  area.value = item.description || "";
  area.placeholder = "Context, links or notes";
  field("Description (optional)", area);
  const box = el("div", null, "steps"),
    add = el("button", "+ Add subtask", "add-step");
  add.type = "button";
  const refresh = () => {
    add.hidden = box.childElementCount >= 30;
    [...box.children].forEach((node, i) => {
      for (const [selector, label] of [
        ["input[type=text]", "Subtask "],
        ["input[type=checkbox]", "Complete subtask "],
        ["button", "Remove subtask "],
      ]) {
        node.querySelector(selector).setAttribute("aria-label", label + (i + 1));
      }
    });
  };
  function step(value) {
    const row = el("div", null, "step"),
      check = el("input"),
      label = el("input"),
      remove = el("button", null, "icon");
    check.type = "checkbox";
    check.checked = value?.done ?? false;
    label.type = "text";
    label.required = true;
    label.maxLength = 180;
    label.value = value?.label ?? "";
    label.placeholder = "Next step";
    remove.append(icon("x"));
    remove.type = "button";
    remove.onclick = () => {
      row.remove();
      refresh();
      add.focus();
    };
    row.append(check, label, remove);
    box.append(row);
    refresh();
    if (!value) label.focus();
  }
  add.onclick = () => step();
  fields.append(box, add);
  const suggest = el("button", "Suggest steps", "coach-action");
  suggest.type = "button";
  suggest.prepend(icon("sparkles"));
  const hint = el("p");
  hint.setAttribute("role", "status");
  suggest.onclick = async () => {
    const title = fields.querySelector('[name="label"]').value.trim();
    if (!title) {
      hint.textContent = "Name your task first.";
      return;
    }
    if (box.children.length >= 30) return;
    suggest.disabled = true;
    hint.textContent = "Preparing a checklist on this device…";
    const { steps, source } = await draftSteps(title);
    if (!box.isConnected) return;
    const existing = new Set([...box.querySelectorAll('input[type="text"]')].map((n) => n.value));
    const drafts = steps.filter((s) => !existing.has(s)).slice(0, 30 - box.children.length);
    for (const label of drafts) step({ label });
    hint.textContent = source + " · " + drafts.length + " steps added. Edit before saving.";
    suggest.disabled = false;
  };
  fields.append(suggest, hint);
  for (const s of item.subtasks ?? []) step(s);
}
const expanded = new Set();
function details(row, task) {
  const panel = el("div", null, "details"),
    toggle = el("button", null, "expand"),
    body = el("div", null, "checklist");
  const n = task.subtasks.length;
  const progress = task.subtasks.filter((s) => s.done).length;
  toggle.append(
    icon("list-tree"),
    document.createTextNode(
      n ? progress + " of " + n + " steps" + (task.description ? " · Notes" : "") : "View notes",
    ),
  );
  toggle.setAttribute("aria-label", toggle.textContent + " for " + task.label);
  body.id = "steps-" + task.id;
  toggle.setAttribute("aria-controls", body.id);
  const update = () => {
    body.hidden = !expanded.has(task.id);
    toggle.setAttribute("aria-expanded", String(!body.hidden));
  };
  toggle.onclick = () => {
    if (body.hidden) expanded.add(task.id);
    else expanded.delete(task.id);
    update();
  };
  if (task.description) body.append(el("p", task.description));
  task.subtasks.forEach((s, i) => {
    const check = el("input");
    check.type = "checkbox";
    check.checked = s.done;
    check.onchange = async () => {
      const subtasks = task.subtasks.map((step, index) =>
        index === i ? { ...step, done: check.checked } : step,
      );
      check.checked = s.done;
      if (await commit("/tasks/" + task.id, "PATCH", { subtasks }, "Checklist updated")) {
        document
          .getElementById(body.id)
          ?.querySelectorAll("input")
          [i]?.focus({ preventScroll: true });
      }
    };
    const label = el("label");
    label.append(check, el("span", s.label));
    body.append(label);
  });
  update();
  panel.append(toggle, body);
  row.append(panel);
}

let undoTimer, dismissedId;
function showUndo(undo) {
  clearTimeout(undoTimer);
  const bar = $("#undo-bar");
  bar.hidden = !undo || dismissedId === undo.id;
  if (bar.hidden) return;
  $("#undo-bar span").textContent = undo.title;
  $("#dismiss").onclick = () => {
    dismissedId = undo.id;
    bar.hidden = true;
  };
  $("#undo").onclick = async () => {
    const result = await commit("/undo/" + undo.id, "POST", {}, "Restored");
    if (!result) return;
    const list = result.lists.find(
      (l) => l.id === result.changedId || l.tasks.some((t) => t.id === result.changedId),
    );
    choose(list?.id);
    focusRow(result.changedId, ".label");
  };
  undoTimer = setTimeout(() => {
    bar.hidden = true;
  }, undo.ms);
}
function collapse(collapsed) {
  document.body.classList.toggle("collapsed", collapsed);
  $("#collapse").setAttribute("aria-expanded", String(!collapsed));
}
$("#collapse").onclick = () => {
  const next = !document.body.classList.contains("collapsed");
  collapse(next);
  try {
    localStorage.setItem("devaro.collapse", String(next));
  } catch {}
};
try {
  collapse(localStorage.getItem("devaro.collapse") === "true");
} catch {}
function preferences() {
  try {
    document.documentElement.dataset.accent =
      localStorage.getItem("accent." + data.accountId) || "sky";
    const src = localStorage.getItem("photo." + data.accountId);
    if (src?.startsWith("data:image/jpeg;base64,")) {
      const img = el("img");
      img.src = src;
      img.alt = "";
      $("#avatar").replaceChildren(img);
    } else $("#avatar").textContent = $("#name").textContent.slice(0, 1).toUpperCase();
  } catch {}
}
$("#avatar").onclick = $("#customize").onclick = () => {
  if (!data) return;
  begin("Personalize dashboard", "Apply", async (form) => {
    let photo;
    if (form.photo?.size) {
      if (form.photo.size > 5000000) throw new Error("Choose an image up to 5 MB.");
      const img = await createImageBitmap(form.photo);
      const canvas = el("canvas");
      canvas.width = canvas.height = 100;
      const side = Math.min(img.width, img.height);
      canvas
        .getContext("2d")
        .drawImage(
          img,
          (img.width - side) / 2,
          (img.height - side) / 2,
          side,
          side,
          0,
          0,
          100,
          100,
        );
      img.close();
      photo = canvas.toDataURL("image/jpeg", 0.85);
    }
    const layout = readLayout(form);
    const result = await sync.save("/layout", "POST", layout, revision);
    if (!result) return null;
    if (layout.palette !== previous) applyLayout(layout, true);
    if (photo) localStorage.setItem("photo." + data.accountId, photo);
    if (form.remove && !photo) localStorage.removeItem("photo." + data.accountId);
    localStorage.setItem("accent." + data.accountId, form.accent);
    preferences();
    notice("Preferences saved");
  });
  const previous = data.layout?.palette;
  const readLayout = layoutEditor(modeLayout(data), { el, fields, icon, select });
  select(
    "Accent color",
    "accent",
    [
      ["sky", "Sky blue"],
      ["forest", "Forest"],
      ["indigo", "Indigo"],
      ["berry", "Berry"],
      ["ocean", "Ocean"],
    ],
    document.documentElement.dataset.accent || "sky",
  );
  const file = input("Profile photo", "photo", null, null, "file");
  file.accept = "image/jpeg,image/png,image/webp";
  if ($("#avatar img")) input("Remove photo", "remove", "yes", null, "checkbox");
  fields.append(
    el("p", "Your dashboard syncs across devices. Your photo and accent stay in this browser."),
  );
  show();
};
