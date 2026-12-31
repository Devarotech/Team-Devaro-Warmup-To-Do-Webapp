import { plannedDue, deviceZone } from "./dates.js";
import { modes } from "./six-model.js";
import { recommend } from "./rhythm.js";
import { energyChoices, effortOf } from "./plan.js";
import { todayKey, dateLabel } from "./model.js";
import { candidates, propose, minute, clock, nowMinutes } from "./plan.js";

const $ = (s) => document.querySelector(s);
const suggest = (t, day) =>
  t.block?.day === day || t.block?.day < day || t.starred || !t.dueDate || t.dueDate <= day;
export function dayPlan({ el, edit, notice, button, openTask, selectDay, timer }) {
  let mode, day, tasks, entries, lists, revision;
  const { begin, fields, show, input, select, save } = edit;
  let choice = 0,
    energy = "auto",
    owner;
  const budget = $("#time-budget");
  for (const n of [10, 15, 20, 25, 30, 45, 60, 90, 120, 180, 240, 480])
    budget.add(new Option(n + " min", n));
  budget.value = "60";
  function adjust() {
    choice = 0;
    try {
      sessionStorage.setItem("pace." + owner + day, JSON.stringify({ energy, time: budget.value }));
    } catch {}
    paint();
  }
  budget.onchange = adjust;
  for (const b of document.querySelectorAll("[data-energy]"))
    b.onclick = () => {
      energy = b.dataset.energy;
      adjust();
    };
  $("#next-choice").onclick = () => {
    choice++;
    paint();
  };
  function guide() {
    begin("Set up your first day", "Create list and task", async (form) => {
      const result = await save("/get-started", "POST", {
        ...form,
        day: todayKey(),
        estimate: Number(form.estimate),
      });
      if (result) notice("First task ready. Plan your day or start focusing.");
      return result;
    });
    fields.append(el("p", "Choose one thing you want to finish today. You can add more later."));
    input("First task", "label", "", 300).placeholder =
      mode?.prompt || "e.g. Finish my project brief";
    input("List name", "name", mode?.list || "My day", 80);
    select(
      "Time needed",
      "estimate",
      [10, 15, 25, 30, 45, 60, 90].map((n) => [n, n + " minutes"]),
      25,
    );
    show();
  }
  function plan() {
    const current = day,
      plannedRevision = revision;
    const startAt = Math.max(540, Math.ceil((nowMinutes() + 1) / 5) * 5);
    const next = new Date(current + "T12:00");
    next.setDate(next.getDate() + 1);
    const initial = startAt >= 1380 ? todayKey(next) : current;
    const snapshot = tasks.slice(),
      fixed = entries.slice();
    let blocks = [],
      lastDay,
      selected = new Set(),
      error = "",
      replacementCount = 0;
    begin("Smart planner", "Apply plan", async () => {
      if (plannedRevision !== revision)
        throw Error(
          "Your workspace changed. Close the planner and open it again for an updated preview.",
        );
      if (error) throw Error(error);
      if (!blocks.length && !replacementCount)
        throw Error("Choose a task and a time window it fits in.");
      if (
        date.value < todayKey() ||
        (date.value === todayKey() && blocks.some((b) => minute(b.start) < nowMinutes()))
      ) {
        preview();
        throw Error("Time moved on. Review the updated suggestions.");
      }
      const state = await save("/day-plan", "POST", { day: date.value, blocks });
      if (state) {
        selectDay(date.value);
        notice(
          blocks.length
            ? "Plan saved to your schedule."
            : "Time blocks cleared. Your tasks are unchanged.",
        );
      }
      return state;
    });
    fields.append(
      el(
        "p",
        "Pick your hours and tasks. Studio works around fixed events, using deadlines, priority and stars. Your due dates stay the same.",
      ),
    );
    const date = input("Plan for", "plan-day", initial, null, "date");
    date.min = current;
    date.required = true;
    fields.append(el("strong", "Workday hours · " + deviceZone()));
    const from = input("From", "from", "09:00", null, "time");
    const to = input("Until", "to", "17:00", null, "time");
    from.required = to.required = true;
    const gap = select(
      "Break between tasks",
      "gap",
      [
        [0, "No break"],
        [5, "5 minutes"],
        [10, "10 minutes"],
        [15, "15 minutes"],
      ],
      5,
    );
    const mood = select("Energy for this plan", "planEnergy", energyChoices, energy);
    fields.append(
      el(
        "p",
        "Within the same deadline group, Studio puts matching tasks first. You can change a task’s energy in its editor.",
      ),
    );
    const range = el("div", null, "plan-range");
    range.append(from.parentElement, to.parentElement, gap.parentElement);
    const use = button("Use my " + budget.value + " minutes", "plan-link", () => {
      if (!from.value) return;
      const at =
        date.value === current ? Math.max(nowMinutes(), minute(from.value)) : minute(from.value);
      from.value = clock(at);
      to.value = clock(Math.min(1439, at + Number(budget.value)));
      preview();
    });
    use.id = "use-budget";
    const extend = button("Extend by 30 min", "plan-link", () => {
      to.value = clock(Math.min(1439, minute(to.value || from.value) + 30));
      preview();
    });
    const adjustments = el("div", null, "sx-bar");
    adjustments.append(use, extend);
    mood.parentElement.before(range, adjustments);
    const heading = el("div", null, "pick-head");
    const choices = el("div", null, "plan-picks");
    const summary = el("p", null, "plan-summary");
    summary.setAttribute("role", "status");
    const timeline = el("div", null, "preview-slots");
    const warning = el("p", null, "plan-warning");
    const all = button("Select all", "plan-link", () => {
      const checks = Array.from(choices.querySelectorAll("input"));
      const checked = checks.some((c) => !c.checked);
      for (const control of checks) control.checked = checked;
      change();
    });
    heading.append(el("strong", "Include in plan"), all);
    fields.append(heading, choices, summary, timeline, warning);
    function change() {
      selected = new Set([...choices.querySelectorAll("input:checked")].map((c) => c.value));
      all.textContent =
        selected.size === choices.children.length ? "Clear selection" : "Select all";
      preview();
    }
    function chooseDay() {
      const key = date.value;
      if (!key || key === lastDay) {
        preview();
        return;
      }
      lastDay = key;
      const today = key === current;
      const start = today ? Math.min(1435, startAt) : 540;
      from.value = clock(start);
      to.value = clock(Math.min(1439, Math.max(1020, start + 120)));
      // Only carry over an earlier block once it has actually been missed.
      const items = candidates(snapshot, key).filter(
        (t) =>
          !t.block ||
          t.block.day === key ||
          t.block.day < current ||
          (t.block.day === current && minute(t.block.end) <= nowMinutes()),
      );
      selected = new Set(items.filter((t) => suggest(t, key)).map((t) => t.id));
      if (!selected.size && items.length) selected.add(items[0].id);
      choices.replaceChildren(
        ...items.map((t) => {
          const label = el("label"),
            check = el("input");
          check.type = "checkbox";
          check.value = t.id;
          check.checked = selected.has(t.id);
          const title = el("span", t.label);
          const reason = [
            plannedDue(t.dueDate, key),
            t.block?.day === key ? "Planned" : t.block?.day < key ? "Unfinished" : "",
          ]
            .filter(Boolean)
            .join(" · ");
          title.append(
            el(
              "small",
              [reason, t.priority + " priority", t.starred ? "starred" : ""]
                .filter(Boolean)
                .join(" · "),
            ),
          );
          label.append(check, title, el("small", t.estimate + " min · " + effortOf(t)));
          return label;
        }),
      );
      if (!items.length)
        choices.append(
          el(
            "p",
            "No available tasks for this day. Other scheduled tasks stay on their original day.",
          ),
        );
      all.hidden = !items.length;
      change();
    }
    function preview() {
      $("#save").disabled = true;
      timeline.replaceChildren();
      warning.textContent = "";
      blocks = [];
      const key = date.value;
      const start =
        key === current ? Math.max(minute(from.value), nowMinutes()) : minute(from.value);
      error =
        !key || key < current || !from.value || !to.value || start >= minute(to.value)
          ? "Choose a later end time or a different day."
          : "";
      if (error) {
        summary.textContent = error;
        return;
      }
      const chosen = snapshot.filter((t) => selected.has(t.id));
      const byId = new Map(chosen.map((t) => [t.id, t]));
      const draft = propose({
        tasks: chosen,
        events: fixed,
        day: key,
        start: clock(start),
        end: to.value,
        gap: Number(gap.value),
        energy: mood.value,
      });
      blocks = draft.blocks;
      const rows = blocks.map((b) => ({ ...b, title: byId.get(b.id).label }));
      for (const event of fixed)
        if (
          event.day === key &&
          event.kind === "event" &&
          event.end > clock(start) &&
          event.start < to.value
        )
          rows.push(event);
      for (const item of rows.sort((a, b) => a.start.localeCompare(b.start))) {
        const line = el("div", null, item.kind ? "preview-event" : "preview-task");
        line.append(
          el("time", item.start + " – " + item.end),
          el("span", item.title),
          el("small", item.kind ? "Fixed" : "Task"),
        );
        timeline.append(line);
      }
      summary.textContent =
        blocks.length +
        " of " +
        chosen.length +
        " tasks fit · " +
        draft.available +
        " min available";
      replacementCount = snapshot.filter((t) => t.block?.day === key).length;
      const messages = [];
      if (rows.some((r) => r.kind))
        messages.push("Fixed events are reserved. Tasks use the remaining gaps.");
      if (draft.waiting.length)
        messages.push(
          "Won’t fit yet. Extend the window or uncheck to defer · " +
            draft.waiting.map((t) => t.label).join(", ") +
            ".",
        );
      if (replacementCount)
        messages.push(
          "Applying replaces all task times on this date. Unscheduled tasks stay in your lists.",
        );
      if (blocks.some((b) => byId.get(b.id).block?.day < key))
        messages.push("Unfinished tasks will move from their earlier blocks.");
      if (!blocks.length && selected.size) error = "Allow more time or choose a shorter task.";
      $("#save").disabled = !blocks.length || !!error;
      warning.textContent = messages.join(" ");
      $("#save").textContent =
        !blocks.length && replacementCount && !error ? "Clear day’s task times" : "Apply plan";
    }
    date.onchange = chooseDay;
    choices.onchange = change;
    from.oninput =
      to.oninput =
      from.onchange =
      to.onchange =
      gap.onchange =
      mood.onchange =
        preview;
    chooseDay();
    show();
  }
  function paint() {
    const open = tasks.filter((t) => !t.done);
    const planned = open
      .filter((t) => t.block?.day === day)
      .sort((a, b) => a.block.start.localeCompare(b.block.start));
    const missed = open.filter(
      (t) =>
        t.block &&
        (t.block.day < day || (t.block.day === day && minute(t.block.end) <= nowMinutes())),
    );
    const rec = recommend(open, entries, new Date(), energy, Number(budget.value));
    const result = rec.options[choice % rec.options.length];
    const next = result?.task;
    const later =
      planned.find((t) => minute(t.block.end) > nowMinutes()) ||
      candidates(open, day, energy)[0] ||
      open[0];
    $("#day-controls").hidden = !open.length;
    $("#pace-label").textContent =
      budget.value + " min · " + (energy === "auto" ? "Balanced" : energy + " energy");
    for (const b of document.querySelectorAll("[data-energy]"))
      b.setAttribute("aria-pressed", String(b.dataset.energy === energy));
    const empty = !lists.length;
    const done = tasks.filter(
      (t) => t.done && t.completedAt && todayKey(new Date(t.completedAt)) === day,
    ).length;
    const focus = timer.linked();
    const pick = focus || next || later;
    $("#next-choice").hidden = rec.options.length < 2 || !!focus;
    $("#next-label").textContent = empty
      ? "Welcome to Studio"
      : focus
        ? "In focus"
        : next
          ? "Up next · " + pick.estimate + " min"
          : later
            ? "For later"
            : "Daily plan";
    $("#next-task").textContent = empty
      ? "Let’s plan your first day"
      : pick?.label || "Your day is clear";
    $("#next-meta").textContent = empty
      ? "Create a list, add one task and choose a time."
      : focus
        ? focus.listName + " · Focus session"
        : next
          ? [
              ...new Set([
                next.dueDate
                  ? (next.dueDate < day ? "Overdue · " : "Due ") +
                    dateLabel(next.dueDate, day).replace(/^(Today|Tomorrow)$/, (v) =>
                      v.toLowerCase(),
                    )
                  : next.listName,
                next.priority[0].toUpperCase() + next.priority.slice(1) + " priority",
                ...result.reason
                  .split(" · ")
                  .filter((v) => v !== "Overdue" && !/^\d+ min$/.test(v)),
              ]),
            ].join(" · ")
          : !later
            ? "Add a task when you’re ready."
            : rec.busy
              ? "Your calendar is busy until " + rec.busy.end + "."
              : later.block?.day >= day
                ? dateLabel(later.block.day, day) +
                  " · " +
                  later.block.start +
                  " – " +
                  later.block.end
                : "Nothing fits this " + rec.minutes + " min window. Try a longer slot.";
    if (!empty && open.length && !focus && next)
      $("#next-task").setAttribute("aria-live", "polite");
    $("#next-progress").textContent = missed.length
      ? missed.length + " unfinished"
      : planned.length
        ? planned.length + " planned"
        : done
          ? done + " done today"
          : "";
    const planBtn = $("#plan-day"),
      focusBtn = $("#focus-now");
    planBtn.querySelector("span").textContent = empty
      ? "Get started"
      : !open.length
        ? "Add task"
        : missed.length || planned.length
          ? "Replan my day"
          : "Plan my day";
    planBtn.onclick = empty ? guide : !open.length ? () => openTask(null, { dueDate: day }) : plan;
    focusBtn.hidden = !!pick && !focus && !!rec.busy;
    focusBtn.querySelector("span").textContent = !pick
      ? empty
        ? "Get started"
        : "Add task"
      : focus
        ? timer.caption()
        : next
          ? "Start focus"
          : "Focus anyway";
    focusBtn.onclick = !pick ? planBtn.onclick : () => (focus ? timer.resume() : timer.start(pick));
    $("#smart-day").classList.toggle("has-missed", !!missed.length);
  }
  function update(data, items, key) {
    mode = modes[data.extras?.mode];
    if (owner !== data.accountId || day !== key) {
      owner = data.accountId;
      choice = 0;
      energy = "auto";
      budget.value = "60";
      try {
        const pref = JSON.parse(sessionStorage.getItem("pace." + owner + key));
        if (pref) {
          energy = pref.energy;
          budget.value = pref.time;
        }
      } catch {}
    }
    tasks = items;
    day = key;
    entries = data.planner;
    lists = data.lists;
    revision = data.revision;
    paint();
  }
  setInterval(() => {
    if (tasks && !document.hidden) paint();
  }, 30000);
  return { update };
}
