import { vault, forgetOffline, unlock, seal, decrypt } from "./vault.js";
import { request } from "./api.js";
const $ = (s) => document.getElementById(s);
const message = (text) => ($("status").textContent = text);
const element = (tag, text) => {
  const n = document.createElement(tag);
  if (text) n.textContent = text;
  return n;
};
let key,
  state,
  remote,
  record,
  salt,
  version,
  busy = false,
  saved = true,
  conflict,
  idle,
  retry,
  backoff = 4000,
  reconnected = false;
function locked() {
  key = state = remote = null;
  location.replace("/assets/pocket.html");
}
function wake() {
  clearTimeout(idle);
  if (key) idle = setTimeout(locked, 5 * 60000);
}
addEventListener("pointerdown", wake);
addEventListener("keydown", wake);
addEventListener("pagehide", () => {
  key = null;
  state = null;
  remote = null;
  document.body.hidden = true;
});
addEventListener("pageshow", (e) => {
  if (e.persisted) location.reload();
});
function enable() {
  for (const button of document.querySelectorAll("button,input,select")) button.disabled = busy;
}
async function run(fn) {
  if (busy) return;
  busy = true;
  enable();
  try {
    await fn();
  } catch (e) {
    message(e.message);
  } finally {
    busy = false;
    enable();
    if (reconnected) {
      reconnected = false;
      if (navigator.onLine && state && !conflict) void run(sync);
    }
  }
}
async function persist() {
  saved = false;
  version = await seal(state, key, salt, version);
  saved = true;
  wake();
}
const slim = (t) => ({ id: t.id, label: t.label, done: t.done });
const same = (a, b) => a && b && a.done === b.done && a.label === b.label;
const base = (id) => state.base.find((t) => t.id === id);
const changes = () => state.items.filter((t) => !same(t, base(t.id)));
function button(text, fn) {
  const b = element("button", text);
  b.type = "button";
  b.onclick = () => run(fn);
  return b;
}
async function commit() {
  await persist();
  paint();
  if (navigator.onLine && !conflict) await sync();
}
function pending() {
  const count = changes().length;
  return count ? count + " pending change" + (count === 1 ? "" : "s") : "No pending changes";
}
function paint() {
  $("workspace").hidden = false;
  $("access").hidden = true;
  $("lock").hidden = false;
  $("clear").hidden = false;
  $("title").textContent = state.name;
  $("explain").textContent =
    "Private list · " + state.items.filter((t) => !t.done).length + " open";
  const rows = $("rows");
  rows.replaceChildren();
  message((navigator.onLine ? "Online" : "Offline") + " · " + pending());
  if (conflict) {
    const { local, server } = conflict,
      box = element("div");
    box.className = "conflict";
    box.append(
      element("strong", "Review a change"),
      element("p", "On this device · " + local.label + (local.done ? " (done)" : " (open)")),
      element(
        "p",
        server
          ? "Online · " + server.label + (server.done ? " (done)" : " (open)")
          : "The original is no longer in this list or a previous save could not be confirmed.",
      ),
    );
    async function resolve(copy) {
      state.items = state.items.filter((t) => t.id !== local.id);
      state.base = state.base.filter((t) => t.id !== local.id);
      if (server) {
        state.items.push(slim(server));
        state.base.push(slim(server));
      }
      if (copy) state.items.push({ ...local, id: crypto.randomUUID() });
      state.pending = null;
      conflict = null;
      await commit();
    }
    box.append(
      button("Use online version", () => resolve(false)),
      button("Keep both", () => resolve(true)),
    );
    rows.append(box);
  }
  for (const item of state.items) {
    const line = element("div");
    line.className = "item";
    const toggle = element("input");
    toggle.type = "checkbox";
    toggle.checked = item.done;
    toggle.setAttribute("aria-label", "Toggle " + item.label);
    toggle.onchange = () =>
      run(async () => {
        item.done = toggle.checked;
        await commit();
      });
    const title = element("span", item.label);
    const edit = button("Edit", () => {
      const value = element("input");
      value.maxLength = 300;
      value.value = item.label;
      value.setAttribute("aria-label", "Task name");
      const finish = button("Save", async () => {
        if (!value.value.trim()) throw Error("Enter a task name.");
        item.label = value.value.trim();
        await commit();
      });
      value.onkeydown = (e) => {
        if (e.key === "Enter") finish.click();
        if (e.key === "Escape") paint();
      };
      line.replaceChildren(value, finish, button("Cancel", paint));
      value.focus();
    });
    line.append(toggle, title, edit);
    rows.append(line);
  }
  if (state.pending || conflict) {
    for (const node of document.querySelectorAll("#add,#rows .item")) node.inert = true;
  } else $("add").inert = false;
  enable();
}
async function sync() {
  clearTimeout(retry);
  if (!state || !key || conflict) return;
  if ($("rows").querySelector('input:not([type="checkbox"])')) {
    message("Finish editing to sync your changes.");
    retry = setTimeout(() => run(sync), 4000);
    return;
  }
  if (!saved) await persist();
  if (!navigator.onLine) {
    message("Offline · " + pending() + " · Saved on this device.");
    return;
  }
  message("Syncing…");
  const headers = { "X-Account": state.account };
  try {
    let latest = await request("/lists", "GET", {}, headers);
    const list = () => latest.lists.find((l) => l.id === state.list);
    if (!list())
      throw Error("This list was removed online. Your copy stays here until you remove it.");
    for (const item of changes()) {
      const previous = base(item.id);
      const server = list().tasks.find((t) => t.id === item.id);
      if (!state.pending) {
        if (previous && same(server, item)) {
          Object.assign(previous, slim(item));
          continue;
        }
        if (previous && !same(server, previous)) {
          conflict = { local: item, server };
          paint();
          return;
        }
        state.pending = { id: crypto.randomUUID(), item: item.id, revision: latest.revision };
        await persist();
      }
      if (state.pending.item !== item.id) throw Error("Reopen your copy before syncing again.");
      const options = {
        ...headers,
        "X-Mutation": state.pending.id,
        "X-Revision": String(state.pending.revision),
      };
      try {
        latest = previous
          ? await request(
              "/tasks/" + item.id,
              "PATCH",
              { label: item.label, done: item.done },
              options,
            )
          : await request(
              "/lists/" + state.list + "/tasks",
              "POST",
              { label: item.label },
              options,
            );
      } catch (error) {
        if (error.status === 409 || error.status === 404) {
          const refreshed = await request("/lists", "GET", {}, headers);
          const other = refreshed.lists
            .find((l) => l.id === state.list)
            ?.tasks.find((t) => t.id === item.id);
          conflict = { local: item, server: other };
          paint();
          return;
        }
        throw error;
      }
      if (previous) Object.assign(previous, slim(item));
      else {
        item.id = latest.changedId;
        state.base.push({ ...slim(item), done: false });
      }
      state.pending = null;
      await persist();
    }
    if (changes().length) return sync();
    state.name = list().name;
    state.items = list().tasks.map(slim);
    state.base = state.items.map(slim);
    await persist();
    paint();
    backoff = 4000;
    message("Synced · " + new Date().toLocaleTimeString());
  } catch (error) {
    paint();
    // A browser can still report online when Wi-Fi loses internet access.
    // Retry the same mutation ID even when there is no new online event.
    if (error.retryable && navigator.onLine) {
      retry = setTimeout(() => run(sync), backoff);
      backoff = Math.min(60000, backoff * 2);
    }
    message(
      error.status === 401
        ? "Sign in to the original account to sync. Your changes are still on this device."
        : error.retryable
          ? "Connection lost · " + pending() + " · Saved here. Will retry."
          : error.message,
    );
  }
}
$("add").onsubmit = (e) => {
  e.preventDefault();
  run(async () => {
    const label = $("label").value.trim();
    if (!label) throw Error("Enter a task name.");
    state.items.unshift({ id: crypto.randomUUID(), label, done: false });
    $("label").value = "";
    await commit();
  });
};
$("lock").onclick = locked;
$("sync").onclick = () => run(sync);
$("clear").onclick = () =>
  run(async () => {
    if (
      confirm(
        "Remove this encrypted offline copy? Unsynced changes will be lost. Your online lists stay in place.",
      )
    ) {
      await forgetOffline();
      locked();
    }
  });
$("access").onsubmit = (e) => {
  e.preventDefault();
  run(async () => {
    const pass = $("pass").value;
    $("pass").value = "";
    salt = record?.salt || crypto.getRandomValues(new Uint8Array(16));
    const candidate = await unlock(pass, salt);
    if (record) {
      state = await decrypt(record, candidate);
      version = record.version;
    } else {
      const list = remote.lists.find((l) => l.id === $("lists").value);
      state = {
        account: remote.accountId,
        list: list.id,
        name: list.name,
        items: list.tasks.map(slim),
        base: list.tasks.map(slim),
      };
    }
    key = candidate;
    await persist();
    paint();
    if (navigator.onLine) await sync();
  });
};
addEventListener("online", () => {
  if (busy) reconnected = true;
  else void run(sync);
});
addEventListener("offline", () => {
  if (state && !busy) message("Offline · " + pending());
});
run(async () => {
  record = await vault();
  if (record) {
    $("pick").hidden = true;
    $("clear").hidden = false;
    $("terms").hidden = true;
    $("enter").textContent = "Unlock tasks";
    message("Unlock with your offline passphrase. This page locks after 5 minutes of inactivity.");
  } else {
    if (!navigator.onLine) throw Error("Reconnect and enable offline tasks first.");
    if (!navigator.serviceWorker || !crypto.subtle)
      throw Error("Offline tasks need a secure browser with service workers.");
    await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
    await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((_, reject) =>
        setTimeout(() => reject(Error("Offline setup took too long. Reload to try again.")), 15000),
      ),
    ]);
    remote = await request("/lists");
    if (!remote.lists.length) throw Error("Create your first list in Studio, then return here.");
    for (const l of remote.lists) $("lists").append(new Option(l.name, l.id));
    message("Save task names and completion status on a trusted device.");
  }
  $("access").hidden = false;
});
