import { isLite } from "./lite.js";
import { request } from "./api.js";
import { todayKey, dateLabel } from "./model.js";

const $ = (s) => document.querySelector(s);

function expand(calendar, titles) {
  return new Promise((resolve, reject) => {
    const worker = new Worker("/assets/calendar-worker.js", { type: "module" });
    const done = (error, events) => {
      worker.terminate();
      clearTimeout(timer);
      if (error) reject(Error(error));
      else resolve(events);
    };
    const timer = setTimeout(
      () => done("This calendar took too long to process. Try a smaller export."),
      6000,
    );
    worker.onmessage = (e) => done(e.data.error, e.data.events);
    worker.onerror = () => done("Calendar reader could not start. Reload and try again.");
    worker.postMessage({ calendar, titles, today: todayKey() });
  });
}

export function connections(options) {
  const { get, edit, icon, el, notice } = options;
  const { begin, input, fields, show, dialog, save, persist, select } = edit;
  function button(label, symbol, fn) {
    const b = el("button", label, "coach-action");
    b.type = "button";
    b.prepend(icon(symbol));
    b.onclick = fn;
    return b;
  }
  let boards;
  $("#team-open").onclick = async () => {
    if (!get()) return;
    try {
      boards ||= (await import("./teams.js")).teams(options);
      await boards();
    } catch (e) {
      $("#close-side").click();
      notice(e.message);
    }
  };
  let live = null,
    refreshing = false;
  const imported = () => get().planner.filter((e) => e.imported);
  const fingerprint = () =>
    imported()
      .map((e) => e.id)
      .sort()
      .join();
  const read = async (url) =>
    (await request("/calendar/read", "POST", { url }, { "X-Account": get().accountId })).calendar;
  function conflicts(events) {
    const blocks = get()
      .lists.flatMap((l) => l.tasks.map((t) => t.block))
      .filter(Boolean);
    return events.filter((e) =>
      blocks.some((b) => b.day === e.day && b.start < e.end && b.end > e.start),
    );
  }
  async function refresh() {
    const link = live;
    if (isLite() || !link || refreshing || document.hidden || dialog.open || !navigator.onLine)
      return;
    refreshing = true;
    try {
      const events = await expand(await read(link.url), link.titles);
      if (link !== live) return;
      if (!events.length || fingerprint() !== link.fingerprint || conflicts(events).length)
        throw Error();
      if (JSON.stringify(events) !== link.last) {
        const updated = await persist("/calendar/sync", "POST", { events });
        if (!updated) throw Error();
        link.last = JSON.stringify(events);
        link.fingerprint = fingerprint();
        notice("Google Calendar refreshed.");
      }
    } catch {
      if (link === live) {
        live = null;
        notice("Calendar refresh paused. Review it in Calendar sync.");
      }
    } finally {
      refreshing = false;
    }
  }
  setInterval(refresh, 15 * 60 * 1000);
  function preview(events, url, titles, automatic) {
    if (!events.length)
      throw Error("No busy events in the next 30 days. Existing imports are unchanged.");
    const clashes = conflicts(events),
      version = get().revision;
    begin("Review calendar", clashes.length ? null : "Sync calendar", async () => {
      if (get().revision !== version) throw Error("Your schedule changed. Preview again.");
      const result = await save("/calendar/sync", "POST", { events });
      if (result) {
        live =
          url && automatic
            ? { url, titles, fingerprint: fingerprint(), last: JSON.stringify(events) }
            : null;
        notice("Calendar updated. Studio will plan around these events.");
      }
      return result;
    });
    fields.append(
      el(
        "p",
        events.length +
          " blocks over the next 30 days. This replaces previously imported blocks. Personal events stay in place.",
      ),
    );
    if (clashes.length)
      fields.append(
        el(
          "p",
          "Remove the task times that overlap the highlighted blocks, then try again.",
          "conflict-note",
        ),
      );
    const list = el("div", null, "event-preview");
    for (const event of events) {
      const row = el("div");
      row.append(
        el("small", dateLabel(event.day, todayKey()) + " · " + event.start + " – " + event.end),
        el("strong", event.title),
      );
      if (clashes.includes(event)) row.append(el("b", "Overlaps a task", "conflict-note"));
      list.append(row);
    }
    fields.append(list, button("Change source", "chevron-left", calendar));
    show();
    dialog.scrollTop = 0;
  }
  function calendar() {
    begin("Calendar sync", "Preview events", async (form) => {
      const file = form.calendarFile;
      const url = form.calendarUrl.trim();
      if (!file?.size && !url)
        throw Error("Paste a Google iCal address or choose a calendar file.");
      if (file?.size && url) throw Error("Use one source at a time.");
      if (file?.size > 2000000) throw Error("Choose an .ics file under 2 MB.");
      const text = url ? await read(url) : await file.text();
      const titles = form.visibility === "titles";
      const events = await expand(text, titles);
      preview(events, url, titles, form.refresh === "auto");
      return false;
    });
    const box = el("div", null, "coach-head");
    box.append(
      icon("calendar-days"),
      el(
        "p",
        "Google Calendar → Settings → your calendar → Integrate calendar → Secret address in iCal format. Keep this address private.",
      ),
    );
    fields.append(box);
    if (imported().length || live) {
      const current = el("div", null, "goal-card");
      current.append(
        el(
          "strong",
          imported().length +
            " busy blocks · " +
            (live ? (isLite() ? "Paused in low data mode" : "Auto-refresh on") : "Manual sync"),
        ),
      );
      if (live)
        current.append(
          button("Stop auto-refresh", "pause", () => {
            live = null;
            calendar();
          }),
        );
      current.append(
        button("Remove imported blocks", "trash-2", () => {
          begin(
            "Remove imported blocks?",
            "Remove",
            async () => {
              live = null;
              return save("/calendar/sync", "POST", { events: [] });
            },
            true,
          );
          fields.append(
            el(
              "p",
              "This clears imported events from Studio only. Your other events stay in place.",
            ),
          );
          show();
        }),
      );
      fields.append(current);
    }
    const url = input("Google iCal address", "calendarUrl", "", null, "password");
    url.autocomplete = "off";
    url.placeholder = "https://calendar.google.com/…";
    const file = input("Or choose an exported .ics file", "calendarFile", null, null, "file");
    file.accept = ".ics,text/calendar";
    select(
      "Display",
      "visibility",
      [
        ["private", "Busy times only"],
        ["titles", "Times and event titles"],
      ],
      "private",
    );
    select(
      isLite() ? "Manual refresh in low data mode" : "Link refresh",
      "refresh",
      [["manual", "Once"], ...(isLite() ? [] : [["auto", "Every 15 min in this open tab"]])],
      "manual",
    );
    fields.append(
      el(
        "p",
        "Next 30 days in your device time zone. The link passes through Studio to Google and is kept in memory only. Files are read on this device. Only approved blocks are saved.",
      ),
    );
    fields.append(
      button("Add Studio reminders to Google", "calendar-check", () => {
        dialog.close();
        $("#reminders").click();
        $("#calendar-export").open = true;
        $("#mode-subscribe").click();
        $("#calendar-export").scrollIntoView({ block: "center" });
      }),
    );
    show();
    dialog.scrollTop = 0;
  }
  $("#calendar-sync").onclick = () => {
    if (get()) calendar();
  };
  let prompt;
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    prompt = event;
  });
  $("#install-open").onclick = () => {
    navigator.serviceWorker
      ?.register("/sw.js", { scope: "/", updateViaCache: "none" })
      .catch(() => {});
    if (!get()) return;
    begin("Install Studio", null, null);
    const installed = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
    fields.append(
      el(
        "p",
        installed
          ? "You’re already running the installed web app."
          : "Open Studio from your home screen with a dedicated app window.",
      ),
    );
    if (!installed) {
      if (prompt)
        fields.append(
          button("Install on this device", "device", async () => {
            const offer = prompt;
            if (!offer) return;
            prompt = null;
            dialog.close();
            await offer.prompt();
          }),
        );
      fields.append(
        el("strong", "iPhone and iPad"),
        el(
          "p",
          "Open Studio in Safari, tap Share, then Add to Home Screen. Choose Open as Web App if asked.",
        ),
        el("strong", "Android and desktop"),
        el(
          "p",
          "Open the browser menu in Chrome or Edge. Choose Install app or Add to Home screen.",
        ),
      );
    }
    fields.append(
      el(
        "p",
        "Install and offline access are separate. Choose Offline tasks to keep private lists on this device.",
      ),
      button("Set up offline tasks", "cloud-off", () => $("#pocket-open").click()),
    );
    $("#cancel").textContent = "Close";
    show();
  };
  $("#pocket-open").onclick = () => {
    if (options.busy()) return notice("Wait for pending changes to save.");
    location.assign("/assets/pocket.html");
  };
}
