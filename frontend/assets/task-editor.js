const $ = (s) => document.querySelector(s);
export function taskEditor({ fields, dialog, item, el, account }) {
  dialog.dataset.task = item.id || "new";
  const title = fields.querySelector("[name=label]");
  const message = el("span", null, "field-error");
  message.id = "title-error";
  message.setAttribute("role", "alert");
  title.setAttribute("aria-describedby", message.id);
  title.after(message);
  function validate() {
    const blank = !title.value.trim();
    title.setCustomValidity(blank ? "Enter a task name." : "");
    title.setAttribute("aria-invalid", String(blank));
    message.textContent = blank ? "Enter a task name. Spaces alone don’t count." : "";
  }
  title.addEventListener("invalid", validate);
  title.oninput = validate;
  const panel = el("details", null, "advanced-task"),
    summary = el("summary", "More options"),
    inside = el("div", null, "advanced-fields"),
    chips = el("div", null, "option-chips");
  panel.append(summary, inside);
  const first = fields.querySelector("[name=priority]").parentElement;
  let n = first;
  while (n) {
    const next = n.nextElementSibling;
    if (!n.classList.contains("danger-link")) inside.append(n);
    n = next;
  }

  const danger = fields.querySelector(".danger-link");
  if (danger) danger.before(chips, panel);
  else fields.append(chips, panel);
  const read = (k) => fields.querySelector('[name="' + k + '"]');
  const steps = () =>
    [...fields.querySelectorAll(".step")].map((row) => ({
      label: row.querySelector("input[type=text]").value,
      done: row.querySelector("[type=checkbox]").checked,
    }));
  const serialize = () =>
    JSON.stringify({
      values: [...fields.querySelectorAll("input[name],input#remind-time,select,textarea")].map(
        (e) => [e.name || e.id, e.value],
      ),
      steps: steps(),
    });
  const key = "editor." + account + "." + (item.id || "new");
  const initial = serialize();
  const clear = () => {
    try {
      sessionStorage.removeItem(key);
    } catch {}
  };
  const persist = () => {
    try {
      if (serialize() !== initial) sessionStorage.setItem(key, serialize());
      else clear();
    } catch {}
  };
  const refresh = () => {
    chips.replaceChildren();
    function chip(name, control, reset) {
      const b = el("button", name + " ×");
      b.type = "button";
      b.setAttribute("aria-label", "Remove " + name);
      b.onclick = () => {
        control.value = reset;
        control.dispatchEvent(new Event("change", { bubbles: true }));
        summary.focus();
      };
      chips.append(b);
    }
    const priority = read("priority"),
      duration = read("estimate"),
      effort = read("effort"),
      repeat = $("#repeat"),
      reminder = $("#remind-day");
    summary.textContent =
      "More options" +
      (priority.value === "medium" && duration.value === "25" ? " · Medium · 25 min" : "");
    if (priority.value !== "medium")
      chip(priority.selectedOptions[0].text + " priority", priority, "medium");
    if (duration.value !== "25") chip(duration.value + " min", duration, 25);
    if (effort.value !== "auto") chip(effort.value + " energy", effort, "auto");
    if (repeat && repeat.value !== "none") chip(repeat.selectedOptions[0].text, repeat, "none");
    if (reminder && reminder.value !== "")
      chip("Reminder · " + $("#remind-time").value, reminder, "");
    for (const [val, text] of [
      [read("description").value, "Notes"],
      [steps().length, steps().length + " subtasks"],
    ])
      if (val) {
        const b = el("button", text);
        b.type = "button";
        b.onclick = () => {
          panel.open = true;
          (text === "Notes"
            ? read("description")
            : inside.querySelector(".step input[type=text]")
          )?.focus();
        };
        chips.append(b);
      }
  };
  const prompt = el("div", null, "draft-choice");
  prompt.hidden = true;
  const button = (t, fn) => {
    const b = el("button", t, "sx-button");
    b.type = "button";
    b.onclick = fn;
    return b;
  };
  prompt.append(
    el("strong", "Keep your changes?"),
    button("Keep editing", () => {
      prompt.hidden = true;
      title.focus();
    }),
    button("Save draft", () => {
      persist();
      dialog.close();
    }),
    button("Discard", () => {
      clear();
      dialog.close();
    }),
  );
  fields.prepend(prompt);
  dialog.protect = () => {
    if (initial === serialize()) return false;
    prompt.hidden = false;
    prompt.querySelector("button").focus();
    return true;
  };
  dialog.saved = clear;
  const update = () => {
    refresh();
    persist();
  };
  fields.addEventListener("input", update);
  fields.addEventListener("change", update);
  const observer = new MutationObserver(update);
  observer.observe(inside.querySelector(".steps"), { childList: true });
  const invalid = () => {
    panel.open = true;
  };
  inside.addEventListener("invalid", invalid, true);
  const cleanup = () => {
    fields.removeEventListener("input", update);
    fields.removeEventListener("change", update);
    observer.disconnect();
  };
  dialog.addEventListener(
    "close",
    () => {
      if (!panel.isConnected || !dialog.open) cleanup();
    },
    { once: true },
  );
  fields.cleanup?.();
  fields.cleanup = cleanup;
  let draft;
  try {
    draft = JSON.parse(sessionStorage.getItem(key));
  } catch {}
  if (draft && JSON.stringify(draft) !== initial) {
    const banner = el("div", null, "draft-choice");
    banner.append(
      el("strong", "Unsaved draft on this device"),
      button("Restore", () => {
        for (const [k, v] of draft.values) {
          const node = read(k) || document.getElementById(k);
          if (
            node &&
            fields.contains(node) &&
            (!node.options || [...node.options].some((o) => o.value === v))
          )
            node.value = v;
        }
        for (const n of inside.querySelectorAll(".step button")) n.click();
        for (const step of draft.steps) {
          inside.querySelector(".add-step").click();
          const row = inside.querySelector(".steps .step:last-child");
          row.querySelector("[type=text]").value = step.label;
          row.querySelector("[type=checkbox]").checked = step.done;
        }
        read("dueDate").dispatchEvent(new Event("change", { bubbles: true }));
        banner.remove();
        validate();
        title.focus();
      }),
      button("Discard", () => {
        clear();
        banner.remove();
        title.focus();
      }),
    );
    title.parentElement.after(banner);
  }
  title.onblur = () => {
    if (title.value) validate();
  };
  refresh();
}
