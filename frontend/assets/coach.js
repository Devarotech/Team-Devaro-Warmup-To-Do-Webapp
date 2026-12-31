import { dailyBrief, trends } from "./rhythm.js";
import { answer, dictate } from "./assistant.js";
import { todayKey, dateLabel } from "./model.js";
import { clock, minute } from "./plan.js";
import { frequencies } from "./schedule.js";
import { understand, freeSlot, occupied, report, shift, recoveryPlan } from "./intelligence.js";
const $ = (s) => document.querySelector(s);
const short = (key) =>
  new Date(key + "T12:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
const weekday = (key) => new Date(key + "T12:00").toLocaleDateString("en-US", { weekday: "short" });
const duration = (n) => (n >= 60 ? Math.floor(n / 60) + "h " + (n % 60) + "m" : n + " min");
const quantity = (n, noun) => n + " " + noun + (n === 1 ? "" : "s");
const localNow = (data) => new Date(Date.now() + (data.clockOffset || 0));

export function initCoach({ el, icon, edit, button, notice, choose, selectDay, openTask, timer }) {
  const { begin, fields, field, input, select, show, save, dialog } = edit;
  let data, tasks, today, earned;
  const now = () => localNow(data);
  const metric = (title, value) => {
    const cell = el("div", null, "stat-cell");
    cell.append(el("small", title), el("strong", value));
    return cell;
  };
  function action(title, symbol, fn, style = "coach-action") {
    const b = button(title, style, fn);
    b.prepend(icon(symbol));
    return b;
  }
  function row(...controls) {
    const group = el("div", null, "coach-row");
    group.append(...controls.map((c) => c.parentElement));
    fields.append(group);
  }
  function head(title, symbol, description) {
    const box = el("div", null, "coach-head");
    const detail = el("div");
    detail.append(el("strong", title), el("p", description));
    box.append(icon(symbol), detail);
    fields.append(box);
  }
  function textArea(label, name, value, hint, limit = 500) {
    const node = el("textarea");
    node.name = name;
    node.value = value || "";
    node.maxLength = limit;
    node.rows = 3;
    node.placeholder = hint;
    return field(label, node);
  }
  function finish() {
    if ($("#save").hidden) $("#cancel").textContent = "Close";
    show();
    dialog.scrollTop = 0;
  }
  function assistant(source = "") {
    begin("Devaro Assistant", "Continue", (form) => {
      const response = answer(form.instruction, data, tasks, now());
      if (response) {
        begin("Ask Studio", null, null);
        head(form.instruction, "sparkles", response.text);
        if (response.lines) for (const line of response.lines) fields.append(el("p", line));
        if (response.go)
          fields.append(
            action(
              response.go === "analytics" ? "Open insights" : "Open planner",
              "calendar",
              () => {
                dialog.close();
                $("#" + response.go).click();
              },
            ),
          );
        if (response.task)
          fields.append(
            action("Start focus", "play", () => {
              dialog.close();
              timer.start(response.task);
            }),
          );
        fields.append(action("Ask another question", "sparkles", () => assistant()));
        finish();
        return false;
      }
      const draft = understand(form.instruction, now());
      preview(draft, form.instruction);
      return false;
    });
    head(
      "What do you need to do?",
      "sparkles",
      "Built-in rules recognise dates, durations and priorities. Ask about your day or describe a task, then review before saving.",
    );
    const instruction = textArea(
      "Your request",
      "instruction",
      source,
      "Remind me to send the proposal Friday at 10 am",
    );
    instruction.required = true;
    dictate(instruction, fields, action, el, dialog);
    const examples = el("div", null, "examples");
    examples.append(el("small", "Try an example"));
    for (const phrase of [
      "What should I focus on next?",
      "When do I have 45 minutes free tomorrow?",
      "What is due today?",
      "How much time did I focus this week?",
      "Schedule 45 minutes tomorrow to study",
      "Remind me to submit my assignment on Friday at 10 am and schedule two hours tomorrow to work on it",
      "Read for 20 minutes every day at 8 pm",
    ]) {
      examples.append(
        button(phrase, "sample-command", () => {
          instruction.value = phrase;
          instruction.focus();
        }),
      );
    }
    fields.append(
      examples,
      el("p", "Studio uses built-in rules on this device. No prompts are sent to an AI service."),
    );
    finish();
    instruction.focus();
  }
  function preview(draft, source) {
    const busy = occupied(tasks, data.planner),
      zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    begin("Review task", "Save task", async (form) => {
      const estimate = Number(form.estimate);
      if (!!form.workDay !== !!form.start)
        throw Error("Enter both a work date and time, or clear both.");
      if ((form.reminder || form.repeat !== "none") && !form.dueDate)
        throw Error("Add a due date for this reminder or repeat.");
      if (form.reminder && +new Date(form.dueDate + "T" + form.reminder) <= +now())
        throw Error("Choose a future reminder time.");
      let block = null;
      if (form.workDay) {
        const end = minute(form.start) + estimate;
        if (end >= 1440 || +new Date(form.workDay + "T" + form.start) < +now())
          throw Error("Choose a future block that finishes before midnight.");
        if (form.dueDate && form.workDay > form.dueDate)
          throw Error("Choose a work date on or before the deadline.");
        block = { day: form.workDay, start: form.start, end: clock(end) };
      }
      const schedule = { repeat: form.repeat };
      if (form.reminder) schedule.reminder = { zone, time: form.reminder, daysBefore: 0 };
      const result = await save("/capture", "POST", {
        label: form.label,
        listId: form.listId,
        dueDate: form.dueDate || null,
        priority: form.priority,
        estimate,
        block,
        schedule,
      });
      if (result) {
        if (block) selectDay(block.day);
        notice(form.reminder ? "Task and reminder saved" : "Task added");
      }
      return result;
    });
    fields.append(button("Edit request", "plan-link", () => assistant(source)));
    input("Task", "label", draft.label, 300);
    if (data.lists.length)
      select(
        "List",
        "listId",
        data.lists.map((l) => [l.id, l.name]),
        (data.lists.find((l) => !l.goalDate) || data.lists[0]).id,
      );
    else fields.append(el("p", "Your first list, My day, will be created with this task."));
    const due = input("Due date", "dueDate", draft.dueDate, null, "date"),
      reminder = input("Remind me at", "reminder", draft.reminder, null, "time");
    row(due, reminder);
    const priority = select(
      "Priority",
      "priority",
      [
        ["low", "Low"],
        ["medium", "Medium"],
        ["high", "High"],
      ],
      draft.priority,
    );
    const repeat = select("Repeat", "repeat", Object.entries(frequencies), draft.repeat);
    row(priority, repeat);
    const amount = input("Minutes needed", "estimate", draft.estimate, null, "number");
    amount.min = 5;
    amount.max = 480;
    amount.required = true;
    fields.append(el("strong", "Optional work session"));
    const day = input("Work date", "workDay", draft.workDay, null, "date"),
      start = input("Start time", "start", draft.start, null, "time");
    row(day, start);
    const info = el("p", "", "coach-info");
    info.setAttribute("role", "status");
    function refresh() {
      const end = minute(start.value) + Number(amount.value);
      const conflict = busy.some(
        (t) =>
          t.kind === "event" && t.day === day.value && minute(t.start) < end && t.end > start.value,
      );
      info.textContent = !day.value
        ? "No work session scheduled."
        : !start.value
          ? "Choose a free start time."
          : end >= 1440
            ? "Choose an earlier start."
            : conflict
              ? "That time is already taken. Choose another start."
              : short(day.value) + " · " + start.value + " – " + clock(end);
    }
    function find() {
      day.value ||= due.value || today;
      start.value = freeSlot(day.value, Number(amount.value), busy, now());
      refresh();
      if (!start.value)
        info.textContent = "No free slot before 9 pm. Try another day or choose a time manually.";
    }
    const tools = el("div", null, "coach-tools");
    tools.append(
      action("Find free time", "calendar-clock", find),
      button("Clear block", "plan-link", () => {
        day.value = start.value = "";
        refresh();
      }),
    );
    fields.append(
      tools,
      info,
      el(
        "p",
        "Reminders use " + zone + " on the due date. Check your dates and times before saving.",
      ),
    );
    start.oninput = amount.oninput = day.oninput = refresh;
    if (day.value && !start.value) find();
    else refresh();
    finish();
  }
  function goals() {
    begin("Goals & milestones", null, null);
    const list = data.lists
      .filter((l) => l.goalDate)
      .sort((a, b) => a.goalDate.localeCompare(b.goalDate));
    if (!list.length)
      head(
        "Start with a finish line",
        "flag",
        "Choose a target date. Studio spreads your milestones across the available days as tasks you can plan and focus on.",
      );
    fields.append(action("New goal", "plus", createGoal, "coach-action primary"));
    for (const goal of list) {
      const box = el("div", null, "goal-card");
      const n = goal.tasks.length,
        done = n - goal.openCount,
        pct = n ? Math.round((100 * done) / n) : 0;
      const heading = el("div", null, "goal-heading");
      heading.append(el("strong", goal.name), el("b", pct + "%"));
      const progress = el("progress");
      progress.value = pct;
      progress.max = 100;
      progress.setAttribute("aria-label", goal.name + " progress");
      const next = goal.tasks.find((t) => !t.done);
      box.append(
        heading,
        progress,
        el(
          "p",
          done +
            " of " +
            n +
            " done · " +
            (goal.goalDate < today && next ? "Past target" : "Target") +
            " " +
            dateLabel(goal.goalDate, today),
        ),
      );
      if (next)
        box.append(
          button("Next · " + next.label, "task-next", () =>
            openTask({ ...next, listId: goal.id, listName: goal.name }),
          ),
        );
      else if (n) box.append(el("strong", "Goal achieved!", "success-label"));
      const tools = el("div", null, "coach-tools");
      tools.append(
        action("Open list", "list-checks", () => {
          dialog.close();
          choose(goal.id);
        }),
        button("Edit target", "plan-link", () => target(goal)),
      );
      box.append(tools);
      fields.append(box);
    }
    const plain = data.lists.filter((l) => !l.goalDate);
    if (plain.length) {
      const list = select(
        "Or use an existing list",
        "list",
        plain.map((l) => [l.id, l.name]),
        plain[0].id,
      );
      fields.append(
        action("Set a target date", "flag", () => target(plain.find((l) => l.id === list.value))),
      );
    }
    finish();
  }
  function target(list) {
    begin("Goal target", "Save target", (form) =>
      save("/goals/" + list.id, "PATCH", { day: form.day || null }),
    );
    fields.append(
      el("strong", list.name),
      el(
        "p",
        "Each task in this list is a milestone. Changing the target leaves individual task dates as they are.",
      ),
    );
    const day = input("Target date", "day", list.goalDate || shift(today, 14), null, "date");
    day.required = !list.goalDate;
    if (list.goalDate)
      fields.append(
        el("p", "Clear the date to turn this goal back into a regular list. Your tasks will stay."),
      );
    finish();
  }
  function createGoal() {
    let steps = [];
    begin("New goal", "Create goal", async (form) => {
      if (!steps.length || steps.length > 20) throw Error("Add 1 to 20 milestones.");
      const result = await save("/goals", "POST", { name: form.name, day: form.day, steps });
      if (result) notice("Goal created. Open its list to edit dates or check off milestones.");
      return result;
    });
    input("Goal", "name", "", 80).placeholder = "Launch my portfolio";
    const day = input("Target date", "day", shift(today, 14), null, "date");
    day.required = true;
    day.min = today;
    const milestones = textArea(
      "Milestones, one per line",
      "milestones",
      "",
      "Select projects\nWrite case studies\nPublish portfolio",
      3000,
    );
    milestones.required = true;
    const view = el("div", null, "milestones");
    fields.append(
      view,
      el(
        "p",
        "Studio creates a list with one task per milestone. You can adjust individual dates in the list.",
      ),
    );
    function draw() {
      view.replaceChildren();
      steps = [];
      if (!day.value || day.value < today) return;
      const lines = milestones.value
        .split("\n")
        .map((x) => x.trim())
        .filter(Boolean);
      if (lines.length > 20) {
        view.append(el("p", "Use up to 20 milestones."));
        return;
      }
      const span = (Date.parse(day.value) - Date.parse(today)) / 86400000;
      steps = lines.map((label, i) => ({
        label,
        day: shift(today, Math.round((span * (i + 1)) / lines.length)),
      }));
      for (const step of steps) {
        const row = el("div");
        row.append(el("small", short(step.day)), el("strong", step.label));
        view.append(row);
      }
    }
    day.oninput = milestones.oninput = draw;
    finish();
  }
  function insights(offset = 0, awards = false, extended = false) {
    const stats = report(data, tasks, now(), offset);
    begin(awards ? "Achievements" : "Productivity insights", null, null);
    const tabs = el("div", null, "coach-tabs");
    for (const [name, fn, selected] of [
      ["Last 7 days", () => insights(), !awards && !offset && !extended],
      ["Prior 7 days", () => insights(-1), !awards && !!offset],
      ["Badges", () => insights(0, true), awards],
      ["28 days", () => insights(0, false, true), extended],
    ]) {
      const b = button(name, "", fn);
      b.setAttribute("aria-pressed", String(selected));
      tabs.append(b);
    }
    fields.append(tabs);
    const metrics = el("div", null, "coach-stats");
    if (extended) {
      const t = trends(data, tasks, now());
      metrics.append(
        metric("Done", t.done),
        metric("Focus", duration(t.focus)),
        metric("Active days", t.active + " / 28"),
      );
      const plot = el("div", null, "studio-plot"),
        grid = el("div", null, "heatmap");
      plot.append(
        el("strong", "Activity · last 28 days"),
        el("small", "Select a day for completions and focus time."),
      );
      const info = el("p", null, "heat-info");
      info.setAttribute("role", "status");
      for (const d of t.days) {
        const caption =
          short(d.key) +
          " · " +
          quantity(d.done, "task") +
          " · " +
          duration(Math.floor(d.focus / 60000)) +
          " focused";
        const b = button(
          String(Number(d.key.slice(-2))),
          "heat-" + Math.min(3, d.done || Number(d.focus > 0)),
          () => {
            for (const btn of grid.children) btn.setAttribute("aria-pressed", String(btn === b));
            info.textContent = caption;
          },
        );
        b.setAttribute("aria-label", caption);
        b.title = caption;
        grid.append(b);
      }
      grid.lastChild.click();
      plot.append(grid, info);
      fields.append(metrics, plot);
      const delta = (a, b) =>
        a === b ? "No change" : Math.abs(a - b) + (a > b ? " more" : " fewer");
      head(
        "Compared with the previous 28 days",
        "chart",
        delta(t.done, t.prior) +
          " (" +
          t.done +
          " vs " +
          t.prior +
          " tasks). Focus time " +
          duration(t.focus) +
          " vs " +
          duration(t.priorFocus) +
          ".",
      );
      head(
        "On-time delivery",
        "calendar-check",
        t.timed
          ? t.punctual + " of " + t.timed + " dated tasks finished by their deadline."
          : "Finish a task with a due date to track this measure.",
      );
      head(
        "Your busiest window",
        "clock-3",
        t.peak
          ? "Most completions came between " +
              t.peak +
              ". Consider reserving this time for your next priority."
          : "Finish at least three tasks in this period to see a pattern.",
      );
      if (t.byList.length) fields.append(el("strong", "By list · completions and current backlog"));
      for (const l of t.byList)
        fields.append(
          el("p", l.name + " · " + l.done + " done · " + l.late + " overdue", "breakdown"),
        );
      fields.append(
        el(
          "p",
          "Based on tasks still in your lists and recorded focus sessions. An active day has at least one completed task.",
        ),
      );
    } else if (awards) {
      metrics.append(
        metric("Current streak", quantity(stats.streak, "day")),
        metric("Longest streak", quantity(stats.record, "day")),
        metric("Best day", quantity(stats.best, "task")),
      );
      const gallery = el("div", null, "awards");
      for (const [title, rule, value, goal, symbol] of stats.badges) {
        const box = el("div", null, value >= goal ? "award earned" : "award");
        box.append(
          icon(symbol),
          el("strong", title),
          el("small", rule),
          el("b", value >= goal ? "Earned" : value + " / " + goal),
        );
        gallery.append(box);
      }
      fields.append(
        metrics,
        gallery,
        el(
          "p",
          "Finish a task each day to keep your streak. Records and badges reflect tasks and goals still in your lists, plus your recent focus history.",
        ),
      );
    } else {
      metrics.append(
        metric("Completed", stats.done),
        metric("Completion", stats.rate === null ? "—" : stats.rate + "%"),
        metric("Focus time", duration(stats.focus)),
      );
      const plot = el("div", null, "studio-plot"),
        bars = el("div", null, "studio-bars");
      const max = Math.max(1, ...stats.days.map((d) => d.done));
      for (const d of stats.days) {
        const col = el("div"),
          bar = el("i");
        col.title =
          short(d.key) +
          " · " +
          quantity(d.done, "task") +
          " · " +
          duration(Math.floor(d.focus / 60000)) +
          " focused";
        col.setAttribute("aria-label", col.title);
        col.setAttribute("role", "img");
        bar.style.height = Math.max(3, (90 * d.done) / max) + "px";
        col.append(el("b", d.done), bar, el("small", weekday(d.key)));
        bars.append(col);
      }
      plot.append(
        el("strong", "Tasks completed"),
        el("small", short(stats.days[0].key) + " – " + short(stats.days.at(-1).key)),
        bars,
      );
      fields.append(metrics, plot);
      const summary =
        stats.done === 1
          ? "Your first completion in this period was " +
            short(stats.winner) +
            ". Finish more tasks to see your most productive hour."
          : stats.winner
            ? "Your busiest day was " +
              weekday(stats.winner) +
              ", " +
              short(stats.winner) +
              ". Your most frequent completion hour started at " +
              stats.peak +
              "."
            : "Finish a task to see your busiest day and most active hour.";
      head("Your pattern", "chart", summary);
      fields.append(
        el(
          "p",
          "Your rate is based on " +
            quantity(stats.done, "task") +
            " finished during this period and " +
            stats.open +
            " still open and due in it. Focus time excludes breaks and pauses.",
        ),
      );
    }
    finish();
  }
  function review(period = now().getHours() < 17 ? "morning" : "evening") {
    const morning = period === "morning",
      day = today,
      stats = report(data, tasks, now());
    const previous = data.reviews || [];
    const entry = previous.find((r) => r.day === day && r.period === period);
    begin(morning ? "Morning briefing" : "Evening review", "Save reflection", async (form) => {
      const result = await save("/review", "POST", { day, period, note: form.note });
      if (result) notice(form.note.trim() ? "Reflection saved" : "Reflection cleared");
      return result;
    });
    const tabs = el("div", null, "coach-tabs");

    for (const key of ["morning", "evening"]) {
      const b = button(key === "morning" ? "Morning" : "Evening", "", () => {
        if (key === period) return;
        if (note.value !== (entry?.note || "") && !confirm("Discard this unsaved reflection?"))
          return;
        review(key);
      });
      b.setAttribute("aria-pressed", String(period === key));
      tabs.append(b);
    }
    fields.append(tabs);
    const open = tasks.filter((t) => !t.done);
    const overdue = open.filter((t) => t.dueDate && t.dueDate < day);
    const due = open.filter((t) => t.dueDate === day);
    const tom = shift(day, 1);
    const nextDay = open.filter((t) => t.dueDate === tom);
    const events = data.planner.filter((x) => x.kind === "event" && x.day === day);
    const latest = stats.days.at(-1);
    const first =
      open
        .filter((t) => t.block?.day === day)
        .sort((a, b) => a.block.start.localeCompare(b.block.start))[0] ||
      [...overdue, ...due, ...open].find((t) => t.starred || t.priority === "high") ||
      overdue[0] ||
      due[0] ||
      open[0];
    const detail = morning
      ? quantity(due.length, "task") +
        " due today, " +
        overdue.length +
        " overdue and " +
        quantity(events.length, "fixed event") +
        ". You finished " +
        quantity(stats.days.at(-2).done, "task") +
        " yesterday."
      : quantity(latest.done, "task") +
        " finished and " +
        duration(Math.floor(latest.focus / 60000)) +
        " focused today. " +
        (overdue.length + due.length) +
        " still due. " +
        quantity(nextDay.length, "task") +
        " due tomorrow.";
    head(weekday(day) + ", " + short(day), morning ? "sun" : "moon", detail);
    const brief = dailyBrief(data, tasks, now(), morning);
    const panel = el("div", null, "day-brief");
    const name = data.displayName || data.email.split("@")[0].split(/[._+-]/)[0];
    panel.append(
      el("small", morning ? "TODAY · UNTIL 18:00" : "TOMORROW · 09:00 – 18:00"),
      el(
        "strong",
        name +
          ", " +
          (brief.total
            ? "you have " + duration(brief.total) + " free."
            : "there’s no space left in this workday."),
      ),
    );
    if (brief.best)
      panel.append(el("p", "Longest opening · " + brief.best.start + " – " + brief.best.end));
    if (brief.next)
      panel.append(el("p", "Calendar · " + brief.next.start + " · " + brief.next.title));
    if (brief.estimate)
      panel.append(
        el(
          "p",
          duration(brief.estimate) +
            " of unscheduled work due. " +
            (brief.estimate > brief.total
              ? "Choose what can wait."
              : "Check the plan before adding time blocks."),
        ),
      );
    if (!morning && brief.win) panel.append(el("p", "Latest win · " + brief.win.label));
    if (brief.previous)
      panel.append(
        el(
          "p",
          (morning ? "Last night’s reflection" : "Your morning priority") +
            " · " +
            brief.previous.note,
        ),
      );
    fields.append(panel);
    const pick = morning ? first : brief.due[0] || nextDay[0] || first;
    if (pick)
      fields.append(
        el("p", (morning ? "Suggested first task · " : "Consider for tomorrow · ") + pick.label),
      );
    if (morning && stats.done >= 3)
      fields.append(
        el(
          "p",
          "Your most frequent completion hour started at " +
            stats.peak +
            ". Try setting aside that hour for focused work.",
        ),
      );
    const note = textArea(
      morning ? "Today’s priority" : "A win or lesson for tomorrow",
      "note",
      entry?.note,
      morning ? "What matters most today?" : "What worked today?",
    );
    const plan = action(morning ? "Plan today" : "Prepare tomorrow", "calendar-clock", () => {
      if (note.value !== (entry?.note || "") && !confirm("Leave without saving your reflection?"))
        return;
      dialog.close();
      $("#plan-day").click();
      const dayField = fields.querySelector('[name="plan-day"]');
      if (dayField) {
        dayField.value = brief.day;
        dayField.dispatchEvent(new Event("change"));
      }
    });
    if (open.length) fields.append(plan);
    const history = el("details", null, "review-history");
    history.append(el("summary", "Past reflections"));
    for (const r of previous.filter((r) => r !== entry)) {
      history.append(el("strong", short(r.day) + " · " + r.period), el("p", r.note));
    }
    if (history.children.length > 1) fields.append(history);
    fields.append(
      el(
        "p",
        "Private to your account. Save a blank entry to clear it. Studio keeps your last 60 reflections.",
      ),
    );
    finish();
  }
  function suggestion() {
    const result = recoveryPlan(
      tasks,
      data.planner,
      data.focus?.until > +now() ? data.focus.taskId : null,
      now(),
    );
    const banner = $("#catch-up");
    banner.hidden = !result.missed.length;
    if (banner.hidden) return;
    const first = result.blocks[0];
    $("#catch-copy").textContent = first
      ? quantity(result.missed.length, "missed block") +
        " · Move " +
        result.missed.find((t) => t.id === first.id).label +
        " to " +
        dateLabel(first.day, today).toLowerCase() +
        " at " +
        first.start +
        "?"
      : "No space for missed tasks by 6 pm tomorrow. Adjust your planning hours.";
    $("#catch-review").textContent = first ? "Review changes" : "Plan manually";
    $("#catch-review").onclick = first ? () => reschedule(result) : () => $("#plan-day").click();
  }
  function reschedule({ missed, blocks, waiting }) {
    const revision = data.revision;
    begin("Revised schedule", "Move tasks", async () => {
      if (
        revision !== data.revision ||
        blocks.some((b) => +new Date(b.day + "T" + b.start) < +now())
      )
        throw Error("The schedule changed. Reopen this suggestion.");
      const selected = blocks.filter((b) => $("#move-" + b.id).checked);
      if (!selected.length) throw Error("Select a task to move.");
      const result = await save("/reschedule", "POST", { blocks: selected });
      if (result) {
        selectDay(selected[0].day);
        notice("Schedule updated. Other plans kept in place.");
      }
      return result;
    });
    head(
      "Catch up at your pace",
      "refresh-cw",
      "Studio found open time between 9 am and 6 pm. Only selected tasks move. Existing events, other tasks and deadlines stay put.",
    );
    const group = el("div", null, "plan-picks");
    for (const b of blocks) {
      const t = missed.find((x) => x.id === b.id),
        label = el("label"),
        box = el("input");
      box.type = "checkbox";
      box.id = "move-" + b.id;
      box.checked = true;
      const text = el("span", t.label);
      text.append(
        el(
          "small",
          short(t.block.day) +
            " " +
            t.block.start +
            " → " +
            short(b.day) +
            " " +
            b.start +
            " – " +
            b.end,
        ),
      );
      label.append(box, text);
      group.append(label);
    }
    fields.append(group);
    if (waiting.length)
      fields.append(el("p", "Still waiting · " + waiting.map((t) => t.label).join(", ")));
    finish();
  }
  $("#assistant").onclick = () => assistant();
  $("#goals").onclick = goals;
  $("#analytics").onclick = () => insights();
  $("#achievements").onclick = () => insights(0, true);
  $("#reflection").onclick = () => review();
  function update(state, items, key) {
    data = state;
    tasks = items;
    today = key;
    const stats = report(data, tasks, now());
    $("#goal-count").textContent = stats.goals.length
      ? stats.goals.filter((g) => g.openCount).length + " active"
      : "Set a target";
    $("#week-count").textContent = stats.done + " done in 7 days";
    $("#streak-count").textContent = stats.streak + "-day streak";
    $("#achievements").title = "Badges & personal records";
    $("#reflection-label").textContent = now().getHours() < 17 ? "Morning" : "Evening";
    $("#reflection i use").setAttribute(
      "href",
      "/assets/icons.svg#" + (now().getHours() < 17 ? "sun" : "moon"),
    );
    const names = stats.badges.filter(([, , v, g]) => v >= g).map(([name]) => name);
    $("#badge-count").textContent = names.length + " of " + stats.badges.length + " badges";
    const gained = earned && names.find((name) => !earned.includes(name));
    if (gained) {
      const toast = $("#reward");
      toast.querySelector("span").textContent = "Badge earned · " + gained;
      toast.hidden = false;
      setTimeout(() => (toast.hidden = true), 3600);
    }
    earned = names;
    suggestion();
  }
  setInterval(() => {
    if (data && !document.hidden && !$("#coach").hidden) {
      $("#reflection-label").textContent = now().getHours() < 17 ? "Morning" : "Evening";
      $("#reflection i use").setAttribute(
        "href",
        "/assets/icons.svg#" + (now().getHours() < 17 ? "sun" : "moon"),
      );
      suggestion();
    }
  }, 30000);
  return { update };
}
