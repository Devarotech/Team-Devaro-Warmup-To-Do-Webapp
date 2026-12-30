import { isLite } from "./lite.js";
import { request } from "./api.js";
import { dateLabel, todayKey } from "./model.js";

export function teams({ get, el, icon, edit, notice }) {
  const { begin, show, input, select, fields, dialog } = edit;
  let current,
    refreshing = false,
    showMine = false;
  const load = (path = "/boards", body) =>
    request(path, body ? "POST" : "GET", body, { "X-Account": get().accountId });
  const action = (title, fn, symbol, cls = "coach-action") => {
    const b = el("button", title, cls);
    b.type = "button";
    if (symbol) b.prepend(icon(symbol));
    b.onclick = async () => {
      b.disabled = true;
      try {
        await fn();
      } catch (e) {
        if (dialog.open) document.querySelector("#dialog-error").textContent = e.message;
        else notice(e.message);
      } finally {
        b.disabled = false;
      }
    };
    return b;
  };
  function bar(...nodes) {
    const box = el("div", null, "coach-tools");
    box.append(...nodes);
    return box;
  }
  function open(title, submit, fn) {
    begin(title, submit, fn);
    const mark = el("div", null, "team-mark");
    mark.hidden = true;
    fields.append(mark);
    if (!submit) document.querySelector("#cancel").textContent = "Close";
  }
  function reveal() {
    show();
    dialog.scrollTop = 0;
  }
  function back(label, fn) {
    return action(label, fn, "chevron-left", "plan-link");
  }
  async function boards() {
    const { boards } = await load();
    showMine = false;
    open("Shared boards");
    fields.append(
      el("p", "Only tasks on these boards are shared. Your personal lists stay private."),
    );
    const tools = bar(
      action("New board", () => create(false), "plus", "primary coach-action"),
      action("Join with code", () => create(true), "user"),
    );
    fields.append(tools);
    for (const board of boards) {
      const b = action(board.name, () => detail(board), "team", "team-entry");
      b.append(
        el(
          "small",
          board.members.length +
            " members · " +
            board.cards.filter((t) => !t.done).length +
            " open",
        ),
      );
      fields.append(b);
    }
    if (!boards.length)
      fields.append(
        el(
          "p",
          "Create a board for your project, then send a one-use code to a teammate.",
          "link-empty",
        ),
      );
    reveal();
  }
  function create(join) {
    open(
      join ? "Join a board" : "Create board",
      join ? "Join board" : "Create board",
      async (form) => {
        const result = await load(join ? "/boards/join" : "/boards", form);
        detail(result.board);
        return false;
      },
    );
    fields.append(back("Boards", boards));
    if (join) input("One-use invitation code", "code", "", 32).autocomplete = "off";
    else input("Board name", "name", "", 70).placeholder = "Launch checklist";
    input("Your name on this board", "alias", get().displayName || "", 45).placeholder =
      "Your first name or nickname";
    fields.append(
      el(
        "p",
        "All members can see this name and work on every board task. Only join boards you trust.",
      ),
    );
    reveal();
  }
  async function post(board, action, body = {}) {
    return load("/boards/" + board.id, { ...body, action, version: board.version });
  }
  async function change(board, command, body) {
    const result = await post(board, command, body);
    if (result.board) detail(result.board);
    else await boards();
    return false;
  }
  function detail(board) {
    current = board;
    const mine = get().accountId;
    const done = board.cards.filter((t) => t.done).length;
    open(board.name);
    fields.append(
      bar(
        back("Boards", boards),
        action("Members · " + board.members.length, () => members(board), "team"),
      ),
    );
    const stats = el("div", null, "goal-card");
    stats.append(el("strong", done + " of " + board.cards.length + " completed"));
    const progress = el("progress");
    progress.max = board.cards.length || 1;
    progress.value = done;
    progress.setAttribute("aria-label", "Board progress");
    stats.append(progress);
    const caption = el(
      "p",
      isLite() ? "Low data · Updates every minute" : "Updates every 20 seconds",
    );
    caption.id = "team-live";
    stats.append(caption);
    fields.append(
      stats,
      bar(
        action("Add team task", () => editCard(board), "plus", "primary coach-action"),
        action(showMine ? "Show all" : "Assigned to me", () => {
          showMine = !showMine;
          detail(board);
        }),
      ),
    );
    const cards = board.cards
      .filter((t) => !showMine || t.assignee === mine)
      .sort((a, b) => Number(a.done) - Number(b.done));
    for (const card of cards) {
      const row = el("div", null, "team-row");
      const tick = action(
        "",
        () => change(board, "toggle", { card: card.id }),
        card.done ? "circle-check" : "circle-dashed",
        "team-tick",
      );
      tick.setAttribute("aria-label", (card.done ? "Reopen " : "Complete ") + card.label);
      tick.setAttribute("aria-pressed", String(card.done));
      const label = action(card.label, () => editCard(board, card), null, "team-card");
      const who = board.members.find((m) => m.id === card.assignee)?.name || "Unassigned";
      label.append(
        el("small", who + (card.dueDate ? " · " + dateLabel(card.dueDate, todayKey()) : "")),
      );
      row.append(tick, label, icon("chevron-right"));
      fields.append(row);
    }
    if (!cards.length)
      fields.append(
        el(
          "p",
          showMine ? "Nothing assigned to you." : "Add the first task and choose who will take it.",
          "link-empty",
        ),
      );
    reveal();
  }
  function confirmAction(board, command, title, body, message) {
    open(title, "Confirm", () => change(board, command, body));
    fields.append(
      back("Board", () => detail(board)),
      el("p", message),
    );
    reveal();
  }
  function editCard(board, card) {
    open(card ? "Edit team task" : "New team task", card ? "Save task" : "Add task", (form) =>
      change(board, card ? "edit" : "add", { ...form, card: card?.id }),
    );
    fields.append(back("Board", () => detail(board)));
    input("Task", "label", card?.label, 220);
    select(
      "Assign to",
      "assignee",
      [["", "Unassigned"], ...board.members.map((m) => [m.id, m.name])],
      card?.assignee || "",
    );
    input("Due date", "dueDate", card?.dueDate, null, "date");
    if (card)
      fields.append(
        action(
          "Delete task",
          () =>
            confirmAction(
              board,
              "erase",
              "Delete task?",
              { card: card.id },
              "This removes the task for everyone.",
            ),
          "trash-2",
          "danger-link",
        ),
      );
    reveal();
  }
  function members(board, code) {
    const owner = board.owner === get().accountId;
    open("Board members");
    fields.append(back("Board", () => detail(board)));
    if (owner) {
      fields.append(
        el(
          "p",
          "Codes expire in 24 hours and work once. Share privately. A new code replaces the previous one.",
        ),
      );
      if (code) {
        const secret = input("Invitation code", "code", code, 0);
        secret.readOnly = true;
        fields.append(
          action(
            "Copy code",
            async () => {
              secret.select();
              await navigator.clipboard.writeText(code);
              secret.parentElement.firstChild.textContent = "Code copied";
            },
            "check",
          ),
        );
      }
      fields.append(
        bar(
          action(
            board.inviteUntil ? "Replace code" : "Create invite",
            async () => {
              const r = await post(board, "invite");
              members(r.board, r.code);
            },
            "plus",
            "primary coach-action",
          ),
        ),
      );
      if (board.inviteUntil)
        fields.append(
          action(
            "Revoke code",
            async () => members((await post(board, "revoke")).board),
            null,
            "danger-link",
          ),
        );
    }
    for (const person of board.members) {
      const line = bar(el("strong", person.name + (person.id === board.owner ? " · Owner" : "")));
      if (owner && person.id !== board.owner)
        line.append(
          action(
            "Remove",
            () =>
              confirmAction(
                board,
                "remove",
                "Remove member?",
                { member: person.id },
                "They lose access. Their tasks become unassigned and any unused code expires.",
              ),
            null,
            "danger-link",
          ),
        );
      fields.append(line);
    }
    if (owner)
      fields.append(
        action(
          "Rename board",
          () => {
            open("Rename board", "Save", (form) => change(board, "rename", form));
            input("Board name", "name", board.name, 70);
            reveal();
          },
          "pencil",
        ),
      );
    fields.append(
      action(
        owner ? "Delete board" : "Leave board",
        () =>
          confirmAction(
            board,
            owner ? "delete" : "leave",
            owner ? "Delete board?" : "Leave board?",
            {},
            owner
              ? "All members and shared tasks will be removed permanently."
              : "You’ll need a new invitation to return.",
          ),
        null,
        "danger-link",
      ),
    );
    reveal();
  }
  let poll = 0;
  setInterval(async () => {
    if (isLite() && ++poll % 3 !== 0) return;
    if (refreshing || document.hidden || !dialog.open || !document.querySelector("#team-live"))
      return;
    const before = current;
    refreshing = true;
    try {
      const result = await load();
      if (!dialog.open || !document.querySelector("#team-live") || current !== before) return;
      const next = result.boards.find((b) => b.id === before.id);
      if (!next) {
        dialog.close();
        notice("Board access ended.");
        return;
      }
      if (next.version !== before.version) detail(next);
    } catch {
      const live = document.querySelector("#team-live");
      if (live) live.textContent = "Connection lost. Retrying…";
    } finally {
      refreshing = false;
    }
  }, 20000);
  return boards;
}
