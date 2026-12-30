import { randomBytes, randomUUID, createHash } from "node:crypto";
import { RequestError, textField } from "./validation.js";
import { transaction } from "./database.js";
import { validDate } from "./planner.js";

const digest = (token) => createHash("sha256").update(token).digest("hex");
const gone = () => {
  throw new RequestError(404, "Board, member or invitation unavailable.");
};
const invalid = (message) => {
  throw new RequestError(400, message);
};
const alias = (value) => textField(value, "board name for yourself", 45);
const view = ({ id, owner_id, name, members, cards, version, expires_at }, user) => ({
  id,
  name,
  members,
  cards,
  version,
  owner: owner_id,
  inviteUntil: user === owner_id && +expires_at > Date.now() ? expires_at : null,
});
function memberName(value, members) {
  const name = alias(value);
  if (members.some((m) => m.name.toLowerCase() === name.toLowerCase()))
    invalid("Choose a different name on this board.");
  return name;
}
// A board is a separate collaboration space. No joins against private tasks or emails.
export function boardRoutes(router, pool) {
  router.get("/boards", async (req, res) => {
    const user = req.user.id;
    const { rows } = await pool.query(
      "SELECT * FROM studio_boards WHERE members @> $1::jsonb ORDER BY created_at",
      [JSON.stringify([{ id: user }])],
    );
    res.json({ boards: rows.map((row) => view(row, user)) });
  });
  router.post("/boards", async (req, res) => {
    const user = req.user.id,
      name = textField(req.body?.name, "board name", 70);
    const {
      rows: [row],
    } = await pool.query(
      "INSERT INTO studio_boards(owner_id,name,members) VALUES($1,$2,$3) RETURNING *",
      [user, name, JSON.stringify([{ id: user, name: alias(req.body?.alias) }])],
    );
    res.status(201).json({ board: view(row, user) });
  });
  router.post("/boards/join", async (req, res) => {
    const user = req.user.id,
      code = req.body?.code;
    if (typeof code !== "string" || !/^[-_a-zA-Z0-9]{32}$/.test(code)) gone();
    const result = await transaction(pool, async (db) => {
      const {
        rows: [board],
      } = await db.query(
        "SELECT * FROM studio_boards WHERE invite_hash=$1 AND expires_at>now() FOR UPDATE",
        [digest(code)],
      );
      if (!board) gone();
      if (board.members.some((m) => m.id === user)) invalid("You already belong to this board.");
      if (board.members.length >= 30) invalid("This board is full.");
      board.members.push({ id: user, name: memberName(req.body.alias, board.members) });
      const {
        rows: [row],
      } = await db.query(
        "UPDATE studio_boards SET members=$2,invite_hash=NULL,expires_at=NULL,version=version+1 WHERE id=$1 RETURNING *",
        [board.id, JSON.stringify(board.members)],
      );
      return view(row, user);
    });
    res.json({ board: result });
  });
  router.post("/boards/:id", async (req, res) => {
    const user = req.user.id,
      b = req.body || {};
    const result = await transaction(pool, async (db) => {
      const {
        rows: [board],
      } = await db.query(
        "SELECT * FROM studio_boards WHERE id=$1 AND members @> $2::jsonb FOR UPDATE",
        [req.params.id, JSON.stringify([{ id: user }])],
      );
      if (!board) gone();
      const owner = board.owner_id === user;
      if (["invite", "revoke", "remove", "delete", "rename"].includes(b.action) && !owner) gone();
      if (board.version !== b.version)
        throw new RequestError(409, "A teammate updated this board. Reopen it before saving.");
      const { cards, members } = board;
      let code;
      switch (b.action) {
        case "invite":
          code = randomBytes(24).toString("base64url");
          board.invite_hash = digest(code);
          board.expires_at = new Date(Date.now() + 24 * 3600000);
          break;
        case "revoke":
          board.invite_hash = board.expires_at = null;
          break;
        case "rename":
          board.name = textField(b.name, "board name", 70);
          break;
        case "leave":
        case "remove": {
          const id = b.action === "leave" ? user : b.member;
          if (id === board.owner_id || !members.some((m) => m.id === id)) gone();
          board.members = members.filter((m) => m.id !== id);
          for (const t of cards) if (t.assignee === id) t.assignee = null;
          board.invite_hash = board.expires_at = null;
          break;
        }
        case "delete":
          await db.query("DELETE FROM studio_boards WHERE id=$1", [board.id]);
          return { board: null };
        case "add":
        case "edit": {
          if (b.action === "add" && cards.length >= 200)
            invalid("This board holds up to 200 tasks.");
          const assignee = b.assignee || null;
          if (assignee && !members.some((m) => m.id === assignee)) gone();
          const details = {
            label: textField(b.label, "team task", 220),
            dueDate: b.dueDate ? validDate(b.dueDate) : null,
            assignee,
          };
          if (b.action === "add") cards.push({ id: randomUUID(), done: false, ...details });
          else {
            const card = cards.find((t) => t.id === b.card);
            if (!card) gone();
            Object.assign(card, details);
          }
          break;
        }
        case "toggle":
        case "erase": {
          const index = cards.findIndex((t) => t.id === b.card);
          if (index === -1) gone();
          if (b.action === "toggle") cards[index].done = !cards[index].done;
          else cards.splice(index, 1);
          break;
        }
        default:
          invalid("Choose a board action.");
      }
      const {
        rows: [updated],
      } = await db.query(
        "UPDATE studio_boards SET version=version+1,name=$2,members=$3,cards=$4,invite_hash=$5,expires_at=$6 WHERE id=$1 RETURNING *",
        [
          board.id,
          board.name,
          JSON.stringify(board.members),
          JSON.stringify(cards),
          board.invite_hash,
          board.expires_at,
        ],
      );
      return { board: b.action === "leave" ? null : view(updated, user), code };
    });
    res.json(result);
  });
}
