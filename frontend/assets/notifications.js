import { setupDeliveryActivity } from "./delivery-activity.js";
import { request } from "./api.js";
const $ = (s) => document.querySelector(s);

function decodeKey(value) {
  const bytes = atob(
    value.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - (value.length % 4)) % 4),
  );
  return Uint8Array.from(bytes, (c) => c.charCodeAt(0));
}
function pushSupport() {
  const apple =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (apple && !navigator.standalone && !matchMedia("(display-mode: standalone)").matches)
    return "In Safari, use Share → Add to Home Screen, then open Devaro from the Home Screen.";
  if (
    !isSecureContext ||
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    !("Notification" in window)
  )
    return "Push is unavailable in this browser. Try a supported browser on HTTPS.";
  if (Notification.permission === "denied")
    return "Notifications are blocked. Allow them in your browser’s site settings, then reopen this panel.";
  return "";
}

export function setupDelivery() {
  const panel = $("#delivery"),
    stateText = $("#delivery-status"),
    retry = $("#delivery-retry");
  const push = $("#push-toggle"),
    test = $("#push-test"),
    email = $("#email-toggle"),
    cancel = $("#email-cancel"),
    pin = $("#email-pin");
  let current,
    settings,
    busy = false,
    initialized = false;
  const call = (path = "", method = "GET", body = {}) =>
    request("/notifications" + path, method, body, { "X-Account": current.accountId });
  const activity = setupDeliveryActivity(panel, call);
  function draw() {
    if (!settings) return;
    const { pushEnabled, emailAvailable, emailEnabled, pending, publicKey, testOnly } = settings;
    const issue = pushSupport() || (!publicKey ? "Push setup is unavailable on this server." : "");
    push.disabled = busy || (!pushEnabled && !!issue);
    push.textContent = pushEnabled ? "Turn off push" : "Enable push";
    test.hidden = !pushEnabled || !!issue;
    test.disabled = busy;
    $("#push-help").textContent =
      issue ||
      (pushEnabled
        ? "Private alerts are on until you sign out or your session expires."
        : "Get alerts even when the tab is closed. Task names stay private.");
    email.hidden = !emailAvailable && !emailEnabled;
    email.disabled = busy;
    email.textContent = emailEnabled ? "Turn off email" : pending ? "Resend code" : "Verify email";
    cancel.hidden = !pending || !emailAvailable || emailEnabled;
    cancel.disabled = busy;
    $("#verify-email").hidden = cancel.hidden;
    $("#email-confirm").disabled = busy;
    pin.disabled = busy;
    $("#email-help").textContent = !emailAvailable
      ? "Email is unavailable until the app owner connects a sender."
      : emailEnabled
        ? "Sending task reminders to " + current.email + "."
        : pending
          ? "Enter the code sent to " + current.email + ". It expires in 15 minutes."
          : testOnly
            ? "Test mode. Only the Resend account owner can receive email."
            : "Confirm " + current.email + " to receive reminder emails with task names.";
    const names = [];
    if (pushEnabled && !issue) names.push("Push on");
    if (emailEnabled && emailAvailable) names.push("Email on");
    $("#delivery-summary").textContent = names.join(" · ");
  }
  async function perform(operation) {
    if (busy || !current) return;
    busy = true;
    retry.hidden = true;
    stateText.textContent = "";
    draw();
    try {
      stateText.textContent = (await operation()) || "";
    } catch (error) {
      stateText.textContent = error.message || "Unable to update delivery settings.";
      retry.hidden = false;
      if (error.status === 410) {
        settings = await call().catch(() => settings);
      }
    } finally {
      busy = false;
      draw();
      activity.sync(settings);
    }
  }
  const refresh = () =>
    perform(async () => {
      settings = await call();
      if (settings.pushEnabled && !pushSupport()) {
        const worker = await navigator.serviceWorker.getRegistration("/");
        const active = await worker?.pushManager?.getSubscription();
        if (active) worker.update().catch(() => {});
        if (!active) {
          settings = await call("/push", "DELETE");
          return "Subscription expired. Enable push again.";
        }
      }
    });
  $("#alarm-center").addEventListener("close", () => {
    panel.open = false;
  });
  panel.ontoggle = () => {
    if (panel.open) refresh();
    else activity.clear();
  };
  retry.onclick = refresh;

  push.onclick = () =>
    perform(async () => {
      if (settings.pushEnabled) {
        settings = await call("/push", "DELETE");
        if ("serviceWorker" in navigator) {
          const reg = await navigator.serviceWorker.getRegistration("/");
          const sub = await reg?.pushManager?.getSubscription();
          if (sub) await sub.unsubscribe().catch(() => false);
        }
        return "Push notifications turned off.";
      }
      // Ask only on a direct button press, including Safari's required user gesture.
      const permission = await Notification.requestPermission();
      if (permission !== "granted")
        return "Permission was not granted. In-app reminders are still on.";
      await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
      const reg = await navigator.serviceWorker.ready;
      const existing = await reg.pushManager.getSubscription();
      if (existing) await existing.unsubscribe();
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: decodeKey(settings.publicKey),
      });
      try {
        settings = await call("/push", "POST", sub.toJSON());
      } catch (error) {
        await sub.unsubscribe().catch(() => false);
        throw error;
      }
      return "Push enabled. Send a test to check this device.";
    });
  test.onclick = () =>
    perform(async () => {
      activity.sending();
      await call("/push/test", "POST");
    });
  const stopEmail = async () => {
    settings = await call("/email", "DELETE");
    pin.value = "";
    return "Email reminders are off.";
  };
  cancel.onclick = () => perform(stopEmail);
  email.onclick = () =>
    perform(async () => {
      if (settings.emailEnabled) return stopEmail();
      settings = await call("/email/code", "POST");
      pin.value = "";
      requestAnimationFrame(() => pin.focus());
      return "Check your email for the verification code.";
    });
  $("#verify-email").onsubmit = (e) => {
    e.preventDefault();
    perform(async () => {
      settings = await call("/email/verify", "POST", { code: pin.value });
      pin.value = "";
      return "Email verified. Future reminders will arrive by email.";
    });
  };
  function openFromPush() {
    if (!initialized) return;
    const other = document.querySelector("dialog[open]");
    if (other && other.id !== "alarm-center") {
      other.addEventListener("close", openFromPush, { once: true });
      return;
    }
    if (!other) $("#reminders").click();
    if (location.hash === "#reminders") history.replaceState(null, "", "/dashboard");
  }
  if ("serviceWorker" in navigator)
    navigator.serviceWorker.addEventListener("message", (e) => {
      if (e.data?.action === "open-reminders") openFromPush();
      if (e.data?.action === "delivery-confirmed" && !busy) activity.sync(settings);
    });
  return {
    async channels() {
      const state = await call();
      return [
        state.pushEnabled &&
        state.publicKey &&
        !pushSupport() &&
        Notification.permission === "granted"
          ? "Push enabled"
          : null,
        state.emailEnabled && state.emailAvailable ? "Verified email" : null,
      ].filter(Boolean);
    },
    bind(account) {
      current = account;
      if (initialized) return;
      initialized = true;
      if (location.hash === "#reminders") openFromPush();
    },
  };
}
