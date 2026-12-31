// Only the static, empty offline screen is cached. Account pages and API
// responses never enter Cache Storage, even when the user opts into offline use.
const cacheName = "studio-offline-v5-1";
const shell = ["pocket.html", "pocket.js", "pocket.css", "vault.js", "api.js", "favicon.svg"].map(
  (x) => "/assets/" + x,
);
self.addEventListener("install", (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName);
      await cache.addAll(shell);
      await self.skipWaiting();
    })(),
  ),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith("studio-offline-") && key !== cacheName) await caches.delete(key);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || event.request.method !== "GET") return;
  const path = url.pathname;
  const entry = event.request.mode === "navigate" && ["/dashboard", "/"].includes(path);
  if (!entry && !shell.includes(path)) return;
  event.respondWith(
    fetch(event.request).catch(async () => {
      const cache = await caches.open(cacheName);
      return (await cache.match(entry ? shell[0] : path)) || Response.error();
    }),
  );
});

self.addEventListener("push", (event) => {
  let message;
  try {
    message = event.data?.json();
  } catch {
    message = null;
  }
  const test = message?.kind === "test";
  const tag = typeof message?.tag === "string" ? message.tag : "devaro-reminder";
  event.waitUntil(
    self.registration
      .showNotification("Devaro Studio", {
        body: test
          ? "Push notifications are working on this device."
          : "A task reminder is due. Open Devaro to review it.",
        tag,
        icon: "/assets/devaro-192.png",
      })
      .then(async () => {
        if (typeof message?.receipt !== "string") return;
        try {
          const response = await self.fetch("/api/notifications/push/confirm", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "same-origin",
            redirect: "error",
            body: JSON.stringify({ receipt: message.receipt }),
            signal: AbortSignal.timeout(8000),
          });
          if (!response.ok) return;
          const windows = await self.clients.matchAll({
            type: "window",
            includeUncontrolled: true,
          });
          for (const tab of windows) tab.postMessage({ action: "delivery-confirmed" });
        } catch {
          // Confirmation is best effort. Offline devices can still show alerts.
        }
      }),
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const tabs = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const existing = tabs.find((tab) => {
        const url = new URL(tab.url);
        return url.origin === self.location.origin && url.pathname === "/dashboard";
      });
      if (existing) {
        await existing.focus();
        existing.postMessage({ action: "open-reminders" });
      } else await self.clients.openWindow("/dashboard#reminders");
    })(),
  );
});
