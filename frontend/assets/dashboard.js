import { request, accountChanged } from "./api.js";

const $ = (selector) => document.querySelector(selector);
const draft = $("#draft");
const dialog = $("dialog");
const value = $("#value");
const filters = document.querySelectorAll(".filters button");
const storageKey = "devaro.currentList";
let lists = [],
  selected,
  filter = "All",
  busy = false,
  action,
  expires;
try {
  selected = sessionStorage.getItem(storageKey);
} catch {
  // Use the first list if browser storage has been disabled.
}

function current() {
  return lists.find((list) => list.id === selected);
}

function choose(id) {
  if (id !== selected) {
    draft.value = "";
    filter = "All";
    selected = id;
    try {
      if (id) sessionStorage.setItem(storageKey, id);
      else sessionStorage.removeItem(storageKey);
    } catch {
      // This preference is optional. All user data comes from the API.
    }
  }
  $("#page-error").textContent = "";
  render();
}

function listButton(list) {
  const button = $("#list-template").content.firstElementChild.cloneNode(true);
  button.querySelector(".name").textContent = list.name;
  button.querySelector(".count").textContent = list.openCount;
  button.title = list.name;
  if (list.id === selected) {
    button.setAttribute("aria-current", "true");
    button.classList.add("active");
  }
  button.onclick = () => {
    choose(list.id);
    $('nav [aria-current="true"]').focus({ preventScroll: true });
  };
  return button;
}

function taskRow(task) {
  const row = $("#task-template").content.firstElementChild.cloneNode(true);
  const label = row.querySelector("span");
  label.textContent = task.label;
  label.classList.toggle("done", task.done);
  const tick = row.querySelector(".tick");
  tick.dataset.id = task.id;
  tick.setAttribute("aria-checked", String(task.done));
  tick.setAttribute("aria-label", task.label);
  tick.onclick = async () => {
    await send("/tasks/" + task.id, "PATCH", { done: !task.done });
    const updated = [...document.querySelectorAll(".tick")].find((el) => el.dataset.id === task.id);
    (updated || $('.filters [aria-pressed="true"]')).focus({ preventScroll: true });
  };
  for (const kind of ["edit", "delete"]) {
    const button = row.querySelector("." + kind);
    button.setAttribute("aria-label", (kind === "edit" ? "Edit " : "Delete ") + task.label);
    button.onclick = () => openDialog(kind, task);
  }
  return row;
}

function renderTasks() {
  const { tasks, openCount } = current();
  $("#summary").textContent = openCount + " open · " + (tasks.length - openCount) + " completed";
  const progress = $("progress");
  progress.hidden = !tasks.length;
  progress.max = tasks.length || 1;
  progress.value = tasks.length - openCount;
  for (const button of filters)
    button.setAttribute("aria-pressed", String(filter === button.textContent));
  const visible = tasks.filter((task) => filter === "All" || task.done === (filter === "Done"));
  $("#tasks").replaceChildren(...visible.map(taskRow));
  $("#hint").hidden = visible.length > 0;
  $("#hint").textContent = !tasks.length
    ? "Add your first task above."
    : filter === "Open"
      ? "All tasks complete!"
      : "No completed tasks yet.";
}

function render() {
  const list = current();
  $("#workspace").hidden = false;
  $("#workspace").classList.toggle("first-list", !list);
  $("aside").hidden = $("#list").hidden = !list;
  $("#empty").hidden = Boolean(list);
  $("nav").replaceChildren(...lists.map(listButton));
  if (!list) return;
  $("#list-title").textContent = list.name;
  renderTasks();
  if (matchMedia("(max-width: 760px)").matches) {
    $('nav [aria-current="true"]').scrollIntoView({ block: "nearest", inline: "nearest" });
  }
}

// Each successful edit returns a consistent snapshot including the new open counts.
async function send(path, method, body) {
  if (busy) return false;
  busy = true;
  const message = dialog.open ? $("#dialog-error") : $("#page-error");
  message.textContent = "";
  const buttons = document.querySelectorAll("button");
  for (const button of buttons) button.disabled = true;
  try {
    const result = await request(path, method, body);
    if (result.signedOut) {
      accountChanged();
      location.replace("/login");
      return true;
    }
    lists = result.lists;
    $("#account-email").textContent = result.email;
    clearTimeout(expires);
    expires = setTimeout(() => location.replace("/"), result.expiresInMs);
    if (dialog.open) dialog.close();
    const creating = method === "POST" && path === "/lists";
    if (method === "POST" && path.endsWith("/tasks") && filter === "Done") filter = "All";
    choose(creating ? result.changedId : (current()?.id ?? lists[0]?.id));
    return true;
  } catch (error) {
    message.textContent = error.message;
    return false;
  } finally {
    busy = false;
    for (const button of buttons) button.disabled = false;
    $("#loading").hidden = true;
  }
}

function openDialog(kind, item = {}) {
  const task = kind === "edit" || kind === "delete";
  const removing = kind === "delete" || kind === "remove";
  const label = task ? "Task text" : "List name";
  const text = item.label ?? item.name ?? "";
  action = { kind, id: item.id, removing, task };
  $("#dialog-title").textContent = {
    create: "New list",
    rename: "Rename list",
    remove: "Delete list",
    edit: "Edit task",
    delete: "Delete task",
  }[kind];
  $("#dialog-error").textContent = "";
  value.hidden = removing;
  value.maxLength = task ? 300 : 80;
  value.setAttribute("aria-label", label);
  value.placeholder = label;
  value.value = text;
  $("#confirmation").hidden = !removing;
  $("#confirmation").textContent =
    "Delete “" + text + "”" + (task ? "" : " and all its tasks") + "? This cannot be undone.";
  $("#save").textContent = removing ? "Delete" : kind === "create" ? "Create list" : "Save";
  $("#save").classList.toggle("danger", removing);
  dialog.showModal();
  if (removing) $("#cancel").focus();
  else {
    value.focus();
    value.select();
  }
}

$("#new-list").onclick = $("#first-list").onclick = () => openDialog("create");
$("#rename-list").onclick = () => openDialog("rename", current());
$("#remove-list").onclick = () => openDialog("remove", current());
$("#cancel").onclick = $("#close").onclick = () => dialog.close();
dialog.oncancel = (event) => {
  if (busy) event.preventDefault();
};
$("#change").onsubmit = async (event) => {
  event.preventDefault();
  const { kind, id, task, removing } = action;
  if (!removing && !value.value.trim()) {
    $("#dialog-error").textContent = task ? "Enter a task." : "Enter a list name.";
    return;
  }
  const path = kind === "create" ? "/lists" : (task ? "/tasks/" : "/lists/") + id;
  const method = removing ? "DELETE" : kind === "create" ? "POST" : "PATCH";
  const body = removing ? {} : task ? { label: value.value } : { name: value.value };
  if (await send(path, method, body)) {
    (current() ? draft : $("#first-list")).focus({ preventScroll: true });
  }
};

for (const button of filters)
  button.onclick = () => {
    filter = button.textContent;
    renderTasks();
  };

$("#add").onsubmit = async (event) => {
  event.preventDefault();
  if (busy) return;
  const label = draft.value.trim();
  if (!label) {
    $("#page-error").textContent = "Enter a task.";
    draft.focus();
    return;
  }
  draft.value = "";
  const saved = await send("/lists/" + selected + "/tasks", "POST", { label });
  if (!saved && !draft.value) draft.value = label;
  draft.focus();
};

$("#logout").onclick = () => send("/auth/logout", "POST");
send("/lists", "GET");
