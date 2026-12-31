import { isLite } from "./lite.js";
import { request } from "./api.js";

// Keep one unacknowledged mutation in this tab. Never cache the full list data.
// The account and revision travel with a retry even after an interruption.
export function connect({ render, status, notice, restored }) {
  let state,
    pending,
    writing = false,
    loading = false,
    backoff = 1000,
    timer,
    expire;
  const key = () => "devaro.inflight." + state.accountId;
  function keep(value) {
    pending = value;
    try {
      if (value) sessionStorage.setItem(key(), JSON.stringify(value));
      else sessionStorage.removeItem(key());
    } catch {
      /* Memory-only retry when storage is disabled. */
    }
  }
  function accept(data) {
    if (state && (state.accountId !== data.accountId || data.revision < state.revision)) return;
    clearTimeout(expire);
    expire = setTimeout(() => location.replace("/login"), data.expiresInMs);
    if (!data.unchanged) {
      state = data;
      render(data);
    }
  }
  function connected() {
    clearTimeout(timer);
    backoff = 1000;
    status("");
  }
  function interrupted() {
    clearTimeout(timer);
    status(
      pending
        ? "Change pending. Keep this tab open. We’ll retry automatically."
        : "Connection lost. Reconnecting…",
    );
    timer = setTimeout(retry, backoff);
    backoff = Math.min(30000, backoff * 2);
  }
  async function refresh() {
    if (loading || pending || writing) return;
    loading = true;
    try {
      const data = await request(
        "/lists" + (state ? "?since=" + state.revision : ""),
        "GET",
        {},
        state ? { "X-Account": state.accountId } : {},
      );
      if (pending || writing) return;
      const first = !state;
      accept(data);
      connected();
      if (first) {
        let saved;
        try {
          saved = JSON.parse(sessionStorage.getItem(key()));
        } catch {}
        if (saved && saved.account === state.accountId) {
          pending = saved;
          retry();
        }
      }
    } catch (error) {
      if (!pending) interrupted();
    } finally {
      loading = false;
    }
  }
  async function deliver(isRetry) {
    if (!pending || writing) return;
    writing = true;
    const op = pending;
    status("Saving…", false);
    try {
      const data = await request(op.path, op.method, op.body, {
        "X-Mutation": op.id,
        "X-Revision": String(op.revision),
        "X-Account": op.account,
      });
      keep(null);
      connected();
      accept(data);
      if (isRetry) {
        const entry = document.querySelector("#entry-state");
        if (
          entry?.textContent.startsWith("Queued") &&
          op.method === "POST" &&
          op.path.endsWith("/tasks")
        )
          entry.textContent = "Saved";
        notice("Reconnected. Change saved.");
      }
      return data;
    } catch (error) {
      if (error.retryable) {
        interrupted();
        return null;
      }
      keep(null);
      connected();
      if (error.status === 409 || error.status === 404) {
        writing = false;
        await refresh();
      }
      if (isRetry) {
        const entry = document.querySelector("#entry-state");
        if (entry?.textContent.startsWith("Queued"))
          entry.textContent = "Not saved · review changes";
        restored(op, error.message);
        return null;
      }
      throw error;
    } finally {
      writing = false;
    }
  }
  function retry() {
    if (pending) void deliver(true);
    else void refresh();
  }
  async function save(path, method, body = {}, revision = state.revision) {
    if (pending || writing) throw new Error("Wait for the pending change to sync first.");
    keep({ id: crypto.randomUUID(), path, method, body, revision, account: state.accountId });
    return deliver(false);
  }
  addEventListener("offline", interrupted);
  addEventListener("online", retry);
  addEventListener("focus", () => {
    if (!pending) refresh();
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && !pending) refresh();
  });
  let tick = 0;
  setInterval(() => {
    if (isLite() && ++tick % 4 !== 0) return;
    if (!document.hidden && navigator.onLine) refresh();
  }, 45000);
  refresh();
  return { retry, save, busy: () => Boolean(pending || writing) };
}
