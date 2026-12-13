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
  ["all", "All tasks", "layout-grid"],
  ["today", "Today", "calendar-check"],
  ["upcoming", "Upcoming", "calendar-days"],
  ["overdue", "Overdue", "clock-3"],
];
const priorities = ["high", "medium", "low"];
const dates = { today: "Today", upcoming: "Upcoming", overdue: "Overdue", none: "No date" };
const colors = ["green", "blue", "purple", "orange", "rose", "teal"];
const mobile = matchMedia("(max-width: 820px)");
const dialog = $("#dialog"),
  fields = $("#fields"),
  editor = $("#editor");
const query = { view: "all", status: "All", priority: "", date: "", query: "" };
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
  $("#main").setAttribute("aria-busy", String(!retry));
}
function restored(op, error) {
  if (op.path.endsWith("/tasks") && op.method === "POST" && data.lists.length) {
    openTask(null, { ...op.body, listId: op.path.split("/")[2] });
    $("#dialog-error").textContent = error + " Check for an existing copy before adding it.";
  } else notice(error);
}
const sync = connect({ render, status, notice, restored });
$("#retry").onclick = sync.retry;

function drawer(open) {
  open = mobile.matches && open;
  $("#side").classList.toggle("expanded", open);
  $("#side").inert = mobile.matches && !open;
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
  if (dialog.open) return;
  if (e.key === "Escape" && !$("#shade").hidden) $("#close-side").click();
  if (e.key === "/" && e.target.tagName !== "INPUT" && !e.ctrlKey && !e.metaKey) {
    e.preventDefault();
    drawer(false);
    $("#search").focus();
  }
});
$("#logout").onclick = async () => {
  if (sync.busy()) return notice("Wait for your change to sync before signing out.");
  try {
    await request("/auth/logout", "POST");
    accountChanged();
    location.replace("/login");
  } catch (err) {
    notice(err.message);
  }
};
function reset() {
  Object.assign(query, { status: "All", date: "", priority: "", query: "" });
  $("#search").value = "";
}
function choose(view = "all", status = "All") {
  reset();
  query.view = view;
  query.status = status;
  try {
    sessionStorage.setItem("view." + data.accountId, view);
  } catch {}
  drawer(false);
  paint();
}
function render(state) {
  if (!data) {
    try {
      query.view = sessionStorage.getItem("view." + state.accountId) || "all";
    } catch {}
  }
  data = state;
  if (!current() && !views.some((v) => v[0] === query.view)) query.view = "all";
  tasks = data.lists
    .flatMap((list) =>
      list.tasks.map((t) => ({ ...t, listId: list.id, listName: list.name, color: list.color })),
    )
    .sort((a, b) => a.position - b.position);
  const name = data.displayName || cap(data.email.split("@")[0].split(/[._+-]/)[0]) || "there";
  $("#name").textContent = name;
  $("#email").textContent = data.email;
  $("#email").title = data.email;
  $("#avatar").textContent = name.slice(0, 1).toUpperCase();
  $("#loading").hidden = true;
  $("#dashboard").hidden = false;
  paint();
}
function navButton(id, title, graphic, count) {
  const button = el("button");
  const label = el("span", title, "nav-title");
  button.title = title;
  if (id === query.view) button.setAttribute("aria-current", "page");
  const badge = el("span", count, "badge");
  badge.setAttribute("aria-label", plural(count, "open task"));
  button.append(graphic, label, badge);
  button.onclick = () => {
    choose(id);
    $("#task-heading").focus({ preventScroll: true });
  };
  return button;
}
function paint() {
  const open = tasks.filter((t) => !t.done);
  const due = open.filter((t) => matchesDate(t, "today", today)).length;
  const late = open.filter((t) => matchesDate(t, "overdue", today)).length;
  const now = new Date(),
    hour = now.getHours();
  $("#date").textContent = now.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
  $("#greeting").textContent =
    `Good ${hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening"}, ${$("#name").textContent}!`;
  $("#intro").textContent = !tasks.length
    ? "What would you like to get done today?"
    : !open.length
      ? "You’re all caught up. Enjoy the rest of your day!"
      : due
        ? `You have ${plural(due, "task")} due today${late ? " and " + late + " overdue" : ""}.`
        : late
          ? `You have ${plural(late, "overdue task")} to catch up on.`
          : "You’re on track. Nothing is due today.";
  $("#views").replaceChildren(
    ...views.map(([id, title, name]) =>
      navButton(
        id,
        title,
        icon(name),
        id === "all" ? open.length : open.filter((t) => matchesDate(t, id, today)).length,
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
  $("#task-heading").textContent = list?.name ?? views.find((v) => v[0] === query.view)[1];
  $("#rename").hidden = $("#del-list").hidden = !list;
  $("#add span").textContent = data.lists.length ? "Add task" : "New list";
  $("#add").hidden = !data.lists.length;
  paintRows();
}
function taskRow(task) {
  const row = $("#task-row").content.firstElementChild.cloneNode(true);
  row.dataset.id = task.id;
  row.classList.toggle("done", task.done);
  const tick = row.querySelector(".tick");
  tick.setAttribute("aria-checked", String(task.done));
  tick.setAttribute("aria-label", task.label);
  tick.onclick = async () => {
    const saved = await commit(
      "/tasks/" + task.id,
      "PATCH",
      { done: !task.done },
      task.done ? "Task reopened" : "Task completed",
    );
    if (saved) focusRow(task.id, ".tick");
  };
  const text = row.querySelector(".label");
  text.textContent = task.label;
  text.title = "Edit task";
  text.setAttribute("aria-label", "Edit " + task.label);
  text.onclick = () => openTask(task);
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
$("#search").oninput = (e) => {
  query.query = e.target.value;
  if (data) paintRows();
};
$("#reset").onclick = () => {
  reset();
  paintRows();
};
for (const b of document.querySelectorAll(".tabs button"))
  b.onclick = () => {
    query.status = b.textContent;
    paintRows();
  };
setInterval(() => {
  if (data && today !== todayKey()) {
    today = todayKey();
    paint();
  }
}, 60000);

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
  if (dialog.open) dialog.close();
  revision = data.revision;
  dialogAction = submit;
  fields.replaceChildren();
  $("#dialog-title").textContent = title;
  $("#save").hidden = !button;
  $("#save").textContent = button || "Save";
  $("#save").classList.toggle("danger", danger);
  $("#dialog-error").textContent = "";
  $("#cancel").textContent = "Cancel";
}
function show() {
  dialog.showModal();
  const target = fields.querySelector("input,select,button") || $("#cancel");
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
$("#close").onclick = $("#cancel").onclick = () => dialog.close();
dialog.oncancel = (e) => {
  if ($("#save").disabled) e.preventDefault();
};
editor.onsubmit = async (e) => {
  e.preventDefault();
  if (!dialogAction || $("#save").disabled) return;
  const form = Object.fromEntries(new FormData(editor));
  $("#dialog-error").textContent = "";
  for (const b of editor.querySelectorAll("button")) b.disabled = true;
  try {
    const result = await dialogAction(form);
    dialog.close();
    if (result === null) notice("Change pending. We’ll retry when connected.");
  } catch (err) {
    $("#dialog-error").textContent = err.message;
    if (err.status === 409) revision = data.revision;
  } finally {
    for (const b of editor.querySelectorAll("button")) b.disabled = false;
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
function openTask(task, draft) {
  if (!data.lists.length) return openList();
  const item = task || draft || {};
  const preferred = data.lists.find((l) => l.id === item.listId) || current() || data.lists[0];
  begin(task ? "Edit task" : "New task", task ? "Save changes" : "Add task", async (form) => {
    form.dueDate = form.dueDate || null;
    const dest = form.listId;
    if (!task) delete form.listId;
    const result = await sync.save(
      task ? "/tasks/" + task.id : "/lists/" + dest + "/tasks",
      task ? "PATCH" : "POST",
      form,
      revision,
    );
    if (result) {
      if (!visible.some((t) => t.id === result.changedId)) choose(dest);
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
    query.view === "today" ? today : query.view === "upcoming" ? todayKey(tomorrow) : "";
  input("Due date", "dueDate", task ? task.dueDate : (item.dueDate ?? defaultDate), null, "date");
  select(
    "Priority",
    "priority",
    priorities.map((p) => [p, cap(p)]),
    item.priority || query.priority || "medium",
  );
  if (task) {
    const remove = el("button", "Delete task", "danger-link");
    remove.type = "button";
    remove.onclick = () => deleteTask(task);
    fields.append(remove);
  }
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
        notice(message);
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
    "Delete “" + task.label + "”? This cannot be undone.",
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
    paintRows();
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
    paintRows();
  });
  show();
};
$("#add").onclick = () => openTask();
$("#new-list").onclick = $("#add-list").onclick = () => {
  if (data) openList();
};
$("#rename").onclick = () => openList(current());
$("#del-list").onclick = () => {
  const l = current();
  confirmChange(
    "Delete list",
    "Delete “" + l.name + "” and all its tasks? This cannot be undone.",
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
      " from this view? Tasks outside your current filters will stay. This cannot be undone.",
    "Clear completed",
    "/tasks/clear",
    "POST",
    { ids },
    "Completed tasks cleared",
  );
};
