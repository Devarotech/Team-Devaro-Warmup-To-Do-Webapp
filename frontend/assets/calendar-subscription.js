import { request } from "./api.js";

export function setupCalendarSubscription(account) {
  const $ = (selector) => document.querySelector(selector);
  const center = $("#alarm-center"),
    panel = $("#calendar-export");
  const download = $("#mode-download"),
    subscribe = $("#mode-subscribe");
  const once = $("#calendar-once"),
    feed = $("#calendar-feed"),
    status = $("#feed-status");
  const titles = $("#feed-titles"),
    link = $("#feed-url"),
    retry = $("#feed-retry");
  const revoke = $("#feed-revoke"),
    confirm = $("#feed-confirm");
  let current = null,
    version = 0,
    busy = false;

  function confirming(value) {
    confirm.hidden = !value;
    revoke.hidden = value;
  }
  function clear() {
    current = null;
    link.value = "";
    titles.checked = false;
    $("#feed-secret").hidden = $("#feed-active").hidden = $("#feed-new").hidden = true;
    $("#feed-guide").open = false;
    confirming(false);
    status.textContent = "";
    retry.hidden = true;
  }
  function show({ subscription, path }) {
    clear();
    current = subscription;
    if (!current) {
      $("#feed-new").hidden = false;
      return;
    }
    $("#feed-active").hidden = false;
    $("#feed-scope").textContent = current.titles
      ? "Active link · Times and task titles"
      : "Active link · Times only";
    $("#feed-previous").hidden = Boolean(path);
    if (path) {
      link.value = new URL(path, location.origin).href;
      $("#feed-secret").hidden = false;
    }
  }
  async function manage(method = "GET", body = {}) {
    if (busy) return;
    busy = true;
    const generation = ++version;
    status.textContent = method === "GET" ? "Checking your subscription…" : "Saving…";
    retry.hidden = true;
    for (const el of feed.querySelectorAll("button,input")) el.disabled = true;
    try {
      const result = await request("/notifications/calendar", method, body, {
        "X-Account": account(),
      });
      if (version !== generation || !center.open || !panel.open) return;
      show(result);
      if (method === "DELETE")
        status.textContent = "Link revoked. You can remove the old calendar from your devices.";
    } catch (error) {
      if (version !== generation) return;
      clear();
      status.textContent = error.message;
      retry.hidden = false;
    } finally {
      if (version === generation) {
        busy = false;
        for (const el of feed.querySelectorAll("button,input")) el.disabled = false;
        if (method === "POST" && link.value) $("#feed-copy").focus();
        if (method === "DELETE" && !current) $("#feed-create").focus();
      }
    }
  }
  function mode(active) {
    download.setAttribute("aria-pressed", String(!active));
    subscribe.setAttribute("aria-pressed", String(active));
    once.hidden = active;
    feed.hidden = !active;
    if (active && !current && $("#feed-new").hidden) manage();
  }
  function reset() {
    version++;
    busy = false;
    clear();
    mode(false);
  }
  download.onclick = () => mode(false);
  subscribe.onclick = () => mode(true);
  panel.addEventListener("toggle", () => {
    if (!panel.open) reset();
  });
  center.addEventListener("close", reset);
  window.addEventListener("pagehide", reset);
  retry.onclick = () => manage();
  $("#feed-create").onclick = () => manage("POST", { titles: titles.checked });
  link.onclick = () => link.select();
  $("#feed-copy").onclick = async () => {
    if (!link.value) return;
    const generation = version;
    try {
      await navigator.clipboard.writeText(link.value);
      if (generation === version)
        status.textContent = "Link copied. Paste it into your calendar’s subscription settings.";
    } catch {
      if (generation !== version) return;
      link.focus();
      link.select();
      status.textContent =
        "Copy the selected link and paste it into your calendar’s subscription settings.";
    }
  };
  revoke.onclick = () => {
    confirming(true);
    status.textContent = "";
    $("#feed-keep").focus();
  };
  $("#feed-keep").onclick = () => {
    confirming(false);
    revoke.focus();
  };
  $("#feed-stop").onclick = () => manage("DELETE", { id: current.id });
}
