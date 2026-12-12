"use client";
import { useState, useRef, useEffect } from "react";
import {
  CheckCheck,
  Eye,
  EyeOff,
  LogOut,
  Plus,
  Pencil,
  Trash2,
  ListChecks,
  Check,
  Mail,
  LockKeyhole,
  X,
} from "lucide-react";
type Data = {
  email: string;
  lists: { id: string; name: string }[];
  tasks: { id: string; label: string; list: string; done: number }[];
};
function Brand() {
  return (
    <div className="brand">
      <i>
        <CheckCheck size={26} />
      </i>
      Devaro
    </div>
  );
}
export default function Page() {
  const [data, setData] = useState<Data | null>(null),
    [selected, pick] = useState(""),
    [ready, start] = useState(false),
    [signup, mode] = useState(false),
    [show, reveal] = useState(false),
    [error, warn] = useState(""),
    [busy, wait] = useState(false),
    [draft, type] = useState(""),
    [filter, view] = useState("All");
  const [modal, set] = useState({ action: "", target: "", value: "" });
  const dialog = useRef<HTMLDialogElement>(null);
  const channel = useRef<BroadcastChannel | null>(null);
  const taskField = useRef<HTMLInputElement>(null);
  const list = data?.lists.find((l) => l.id === selected) || data?.lists[0];
  const tasks = data?.tasks.filter((t) => t.list === list?.id) || [];
  const counts = new Map<string, number>();
  for (const task of data?.tasks ?? []) {
    if (!task.done) counts.set(task.list, (counts.get(task.list) ?? 0) + 1);
  }
  const open = counts.get(list?.id ?? "") ?? 0;
  function choose(key: string) {
    pick(key);
    // Remember only a view preference. The server always supplies the list data.
    try {
      if (key) sessionStorage.setItem("devaro-list", key);
      else sessionStorage.removeItem("devaro-list");
    } catch {
      // The app remains usable when browser storage is disabled.
    }
    type("");
    view("All");
    warn("");
  }
  function close() {
    dialog.current?.close();
    set({ action: "", target: "", value: "" });
    warn("");
  }
  function edit(action: string, target = "", value = "") {
    if (busy) return;
    warn("");
    set({ action, target, value });
  }
  useEffect(() => {
    if (modal.action) dialog.current?.showModal();
  }, [modal]);
  useEffect(() => {
    if (!list) return;
    const current = document.querySelector('nav [aria-current="true"]');
    current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [list?.id]);
  async function send(action: string, details: Record<string, string> = {}) {
    if (busy) return;
    if (action === "login" || action === "signup") {
      if (!details.email.trim() || !details.password.trim()) {
        warn("Enter both your email and password.");
        return;
      }
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(details.email.trim())) {
        warn("Enter a valid email address.");
        return;
      }
    }
    if (
      ["create", "rename", "add", "edit"].includes(action) &&
      !details.value?.trim()
    ) {
      warn(
        action === "add" || action === "edit"
          ? "Enter a task."
          : "Enter a list name.",
      );
      return;
    }
    // Free the field immediately so the next draft survives a slow save.
    let restoreDraft = action === "add";
    if (restoreDraft) type("");
    wait(true);
    warn("");
    try {
      const r = await fetch("/api", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...details }),
      });
      if (!r.headers.get("content-type")?.includes("application/json")) {
        warn(
          "The service didn’t return a valid response. Refresh to check your changes.",
        );
        return;
      }
      const result = (await r.json()) as Data & {
        error: string;
        selected: string;
      };
      if (r.ok && ["login", "signup", "logout"].includes(action)) {
        channel.current?.postMessage("account-changed");
      }
      if (r.status === 401 || (action === "logout" && r.ok)) {
        restoreDraft = false;
        close();
        setData(null);
        choose("");
        mode(false);
        reveal(false);
        if (action !== "read" && action !== "logout") warn(result.error);
        return;
      }
      if (!r.ok) {
        warn(result.error || "Something went wrong. Try again.");
        return;
      }
      restoreDraft = false;
      setData(result);
      close();
      if (result.selected || action === "remove") choose(result.selected);
      if (action === "add") {
        if (filter === "Done") view("All");
        taskField.current?.focus();
      }
    } catch {
      warn("Could not connect. Please try again.");
    } finally {
      if (restoreDraft) type((current) => current || details.value);
      wait(false);
      start(true);
    }
  }
  useEffect(() => {
    try {
      pick(sessionStorage.getItem("devaro-list") ?? "");
    } catch {
      // Default to the first list.
    }
    // Never keep a previous account's workspace visible across a cookie change.
    function resetAccount() {
      setData(null);
      start(false);
      choose("");
      window.location.reload();
    }
    function restore(event: PageTransitionEvent) {
      if (event.persisted) resetAccount();
    }
    if ("BroadcastChannel" in window) {
      channel.current = new BroadcastChannel("devaro-account");
      channel.current.onmessage = resetAccount;
    }
    window.addEventListener("pageshow", restore);
    send("read");
    return () => {
      window.removeEventListener("pageshow", restore);
      channel.current?.close();
      channel.current = null;
    };
  }, []);
  const alert = error && (
    <p className="error" role="alert">
      {error}
    </p>
  );
  if (!ready)
    return (
      <main className="loading">
        <Brand />
      </main>
    );
  if (!data)
    return (
      <main className="auth">
        <section className="scene">
          <Brand />
          <h1>
            Small steps.
            <br />
            <em>Big progress.</em>
          </h1>
          <p>One list, one task, one day at a time.</p>
        </section>
        <section className="right">
          <form
            key={String(signup)}
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              send(
                signup ? "signup" : "login",
                Object.fromEntries(new FormData(e.currentTarget)) as Record<
                  string,
                  string
                >,
              );
            }}
          >
            <h2>{signup ? "Create account" : "Welcome back"}</h2>
            <p>
              {signup
                ? "Sign up to start your first list."
                : "Sign in to manage your lists and tasks."}
            </p>
            <label htmlFor="email">Email address</label>
            <div className="field">
              <Mail />
              <input
                name="email"
                id="email"
                type="email"
                maxLength={254}
                placeholder="you@example.com"
                autoComplete="email"
                required
              />
            </div>
            <label htmlFor="password">Password</label>
            <div className="field">
              <LockKeyhole />
              <input
                name="password"
                id="password"
                type={show ? "text" : "password"}
                placeholder={
                  signup ? "At least 8 characters" : "Enter your password"
                }
                autoComplete={signup ? "new-password" : "current-password"}
                required
              />
              <button
                type="button"
                aria-label={show ? "Hide password" : "Show password"}
                onClick={() => reveal(!show)}
              >
                {show ? <EyeOff /> : <Eye />}
              </button>
            </div>
            {alert}
            <button className="primary wide" disabled={busy}>
              {busy ? "Please wait…" : signup ? "Create account" : "Sign in"}
            </button>
            <div className="switch">
              {signup ? "Already have an account?" : "Don’t have an account?"}{" "}
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  mode(!signup);
                  warn("");
                  reveal(false);
                }}
              >
                {signup ? "Sign in" : "Sign up"}
              </button>
            </div>
          </form>
          <small>
            Built by Team Devaro <span>•</span> ATF Warm Up
          </small>
        </section>
      </main>
    );
  const removing = ["remove", "delete"].includes(modal.action);
  const title = (
    {
      create: "New list",
      rename: "Rename list",
      edit: "Edit task",
      remove: "Delete list",
      delete: "Delete task",
    } as Record<string, string>
  )[modal.action];
  return (
    <main className="app">
      <header>
        <Brand />
        <span>{data.email}</span>
        <button disabled={busy} onClick={() => send("logout")}>
          <LogOut /> Sign out
        </button>
      </header>
      <div className={list ? "grid" : "grid first-list"}>
        {list && (
          <aside>
            <div className="row">
              <h3>My lists</h3>
              <button
                className="new"
                disabled={busy}
                onClick={() => edit("create")}
              >
                <Plus /> New list
              </button>
            </div>
            <nav aria-label="My lists">
              {data.lists.map((l) => (
                <button
                  key={l.id}
                  disabled={busy}
                  aria-current={list.id === l.id ? "true" : undefined}
                  className={list?.id === l.id ? "active" : ""}
                  onClick={() => choose(l.id)}
                >
                  <ListChecks />
                  <span>{l.name}</span>
                  <b>
                    {counts.get(l.id) ?? 0}
                    <span className="sr-only"> open tasks</span>
                  </b>
                </button>
              ))}
            </nav>
          </aside>
        )}
        <section className="panel">
          {!modal.action && alert}
          {!list ? (
            <div className="empty">
              <div className="landscape" aria-hidden="true" />
              <h2>Start your first list</h2>
              <p>Create a list, then add your first task.</p>
              <button className="primary" onClick={() => edit("create")}>
                <Plus /> Create list
              </button>
            </div>
          ) : (
            <>
              <div className="row">
                <h2>{list.name}</h2>
                <button
                  disabled={busy}
                  aria-label="Rename list"
                  onClick={() => edit("rename", list.id, list.name)}
                >
                  <Pencil />
                </button>
                <button
                  disabled={busy}
                  aria-label="Delete list"
                  onClick={() => edit("remove", list.id, list.name)}
                >
                  <Trash2 />
                </button>
              </div>
              <div className="summary">
                <p aria-live="polite">
                  {open} open · {tasks.length - open} completed
                </p>
                {tasks.length > 0 && (
                  <progress
                    aria-label="Tasks completed"
                    value={tasks.length - open}
                    max={tasks.length}
                  />
                )}
              </div>
              <form
                className="add"
                onSubmit={(e) => {
                  e.preventDefault();
                  send("add", { target: list.id, value: draft });
                }}
              >
                <input
                  ref={taskField}
                  value={draft}
                  onChange={(e) => type(e.target.value)}
                  maxLength={300}
                  placeholder="Add a task…"
                  aria-label="New task"
                />
                <button className="primary" disabled={busy}>
                  <Plus /> Add
                </button>
              </form>
              <div className="filters">
                {["All", "Open", "Done"].map((f) => (
                  <button
                    key={f}
                    aria-pressed={filter === f}
                    onClick={() => view(f)}
                  >
                    {f}
                  </button>
                ))}
              </div>
              {tasks
                .filter(
                  (t) => filter === "All" || !!t.done === (filter === "Done"),
                )
                .map((t) => (
                  <div className="row task" key={t.id}>
                    <button
                      className="tick"
                      role="checkbox"
                      aria-checked={!!t.done}
                      aria-label={t.label}
                      disabled={busy}
                      onClick={() => send("toggle", { target: t.id })}
                    >
                      {!!t.done && <Check />}
                    </button>
                    <span className={t.done ? "done" : ""}>{t.label}</span>
                    <button
                      disabled={busy}
                      aria-label={"Edit " + t.label}
                      onClick={() => edit("edit", t.id, t.label)}
                    >
                      <Pencil />
                    </button>
                    <button
                      disabled={busy}
                      aria-label={"Delete " + t.label}
                      onClick={() => edit("delete", t.id, t.label)}
                    >
                      <Trash2 />
                    </button>
                  </div>
                ))}
              {!(filter === "All"
                ? tasks.length
                : filter === "Open"
                  ? open
                  : tasks.length - open) && (
                <p className="hint">
                  {!tasks.length
                    ? "Add your first task above."
                    : filter === "Open"
                      ? "All tasks complete!"
                      : "No completed tasks yet."}
                </p>
              )}
            </>
          )}
        </section>
      </div>
      <dialog ref={dialog} onCancel={close} aria-labelledby="dialog-title">
        <div className="row">
          <h3 id="dialog-title">{title}</h3>
          <button aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        <form
          key={modal.action}
          onSubmit={(e) => {
            e.preventDefault();
            send(modal.action, {
              target: modal.target,
              value: String(new FormData(e.currentTarget).get("value") || ""),
            });
          }}
        >
          {removing ? (
            <p>
              Delete “{modal.value}”
              {modal.action === "remove" ? " and all its tasks" : ""}? This
              cannot be undone.
            </p>
          ) : (
            <input
              autoFocus
              aria-label={modal.action === "edit" ? "Task text" : "List name"}
              placeholder={modal.action === "edit" ? "Task text" : "List name"}
              name="value"
              maxLength={modal.action === "edit" ? 300 : 80}
              defaultValue={modal.value}
            />
          )}
          {alert}
          <footer>
            <button type="button" onClick={close}>
              Cancel
            </button>
            <button
              disabled={busy}
              className={"primary " + (removing ? "danger" : "")}
            >
              {removing
                ? "Delete"
                : modal.action === "create"
                  ? "Create list"
                  : "Save"}
            </button>
          </footer>
        </form>
      </dialog>
    </main>
  );
}
