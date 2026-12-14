const $ = (selector) => document.querySelector(selector);

function element(tag, text) {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
}
function when(value) {
  return new Date(value).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function testResult(test) {
  if (test.confirmedAt)
    return [
      "confirmed",
      "Browser confirmed",
      "Test processed on this device · " + when(test.confirmedAt),
    ];
  if (test.accepted === false)
    return ["failed", "Test failed", "Check your connection and try again."];
  if (test.ageSeconds >= 30)
    return [
      "unknown",
      "No browser confirmation yet",
      "Test at " +
        when(test.requestedAt) +
        ". Check notification permissions, Focus mode and background activity. An offline browser may be unable to confirm.",
    ];
  return [
    "waiting",
    test.accepted ? "Test accepted" : "Sending test",
    "Waiting for this browser to confirm the alert…",
  ];
}

const labels = {
  confirmed: "Browser confirmed",
  accepted: "Accepted",
  retry: "Retry scheduled",
  failed: "Failed",
  stopped: "Stopped",
  sending: "Sending",
};

function activityRow(item) {
  const row = document.createElement("li");
  const badge = element("span", labels[item.status]);
  badge.dataset.state = item.status;
  const type = item.kind === "push" ? "Push on this device" : "Email";
  let detail = type + " · " + when(item.dueAt);
  if (item.status === "retry") detail += " · Next attempt " + when(item.retryAt);
  if (item.attempts > 1) detail += " · " + item.attempts + " attempts";
  row.append(element("strong", item.label ?? "Deleted task"), badge, element("p", detail));
  return row;
}

export function setupDeliveryActivity(panel, call) {
  const section = $("#delivery-activity"),
    refresh = $("#activity-refresh"),
    list = $("#activity-list"),
    info = $("#activity-info"),
    help = $("#activity-help"),
    result = $("#push-result");
  let revision = 0,
    timer,
    settings;
  function clear() {
    revision++;
    clearTimeout(timer);
    result.hidden = section.hidden = help.hidden = true;
    result.replaceChildren();
    list.replaceChildren();
    info.textContent = "";
  }
  function note(state, title, detail) {
    result.dataset.state = state;
    result.replaceChildren(element("strong", title), element("p", detail));
    result.hidden = false;
  }
  function sending() {
    revision++;
    clearTimeout(timer);
    note("waiting", "Sending test", "Contacting the push service…");
  }
  async function sync(next = settings) {
    settings = next;
    if (!panel.open || (!settings?.pushEnabled && !settings?.emailEnabled)) {
      clear();
      return;
    }
    const current = ++revision;
    clearTimeout(timer);
    section.hidden = false;
    refresh.disabled = true;
    info.textContent = "Checking delivery status…";
    try {
      const { test, recent } = await call("/activity");
      if (current !== revision || !panel.open) return;
      if (test && settings.pushEnabled) {
        const message = testResult(test);
        note(...message);
        if (message[0] === "waiting" && !document.hidden) {
          timer = setTimeout(() => sync(), 4000);
        }
      } else {
        result.hidden = true;
        result.replaceChildren();
      }
      list.replaceChildren(...recent.map(activityRow));
      info.textContent = recent.length
        ? "Latest reminders from the last 48 hours."
        : "No scheduled deliveries in the last 48 hours.";
      help.hidden = !recent.length;
    } catch {
      if (current !== revision) return;
      result.hidden = true;
      list.replaceChildren();
      help.hidden = true;
      info.textContent = "Couldn’t load delivery status. Select Refresh to try again.";
    } finally {
      if (current === revision) refresh.disabled = false;
    }
  }
  refresh.onclick = () => sync();
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) clearTimeout(timer);
    else if (panel.open) sync();
  });
  return { clear, sending, sync };
}
