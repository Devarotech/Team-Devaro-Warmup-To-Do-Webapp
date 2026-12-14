// Notification-only worker. Never cache authenticated pages or task data.
self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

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
      .showNotification("Devaro Tasks", {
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
