import { Router } from "express";
import { transaction } from "../database.js";
import { RequestError, textField } from "../validation.js";

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const unavailable = () =>
  new RequestError(404, "That item is no longer available. Refresh your lists.");
const conflict = () =>
  new RequestError(
    409,
    "Your lists changed on another device. Review the latest version and try again.",
  );
function pick(value, choices, field) {
  if (value === undefined) return null;
  if (!choices.includes(value)) throw new RequestError(400, "Choose a valid " + field + ".");
  return value;
}
const priority = (value) => pick(value, ["high", "medium", "low"], "priority");
const color = (value) =>
  pick(value, ["green", "blue", "purple", "orange", "rose", "teal"], "list color");

function date(value) {
  if (value == null) return null;
  if (
    typeof value !== "string" ||
    !/^[1-9]\d{3}-\d\d-\d\d$/.test(value) ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString().slice(0, 10) !== value
  )
    throw new RequestError(400, "Choose a valid calendar date.");
  return value;
}

function ids(body) {
  if (
    !Array.isArray(body.ids) ||
    !body.ids.length ||
    body.ids.some((id) => typeof id !== "string" || !uuid.test(id)) ||
    new Set(body.ids).size !== body.ids.length
  )
    throw new RequestError(400, "Choose distinct tasks.");
  return body.ids;
}

function info(user) {
  return {
    accountId: user.id,
    email: user.email,
    displayName: user.display_name,
    expiresInMs: Number(user.remaining_ms),
  };
}

// Fetch all rows and their revision from the same Postgres snapshot.
async function workspace(db, user) {
  const {
    rows: [state],
  } = await db.query(
    `
    SELECT u.revision, coalesce(json_agg(data ORDER BY l.created_at, l.id)
      FILTER (WHERE l.id IS NOT NULL), '[]') AS lists
    FROM users u LEFT JOIN lists l ON l.user_id=u.id
    CROSS JOIN LATERAL (
      SELECT l.id, l.name, l.color, count(*) FILTER (WHERE NOT t.done)::int AS "openCount",
      coalesce(json_agg(json_build_object('id', t.id, 'label', t.label, 'done', t.done,
        'priority', t.priority, 'dueDate', to_char(t.due_date,'YYYY-MM-DD'), 'position', t.position)
        ORDER BY t.position), '[]') AS tasks
      FROM tasks t WHERE t.list_id=l.id
    ) data WHERE u.id=$1 GROUP BY u.id`,
    [user.id],
  );
  return { ...info(user), ...state };
}

export function lists(pool) {
  const router = Router();
  router.use((req, res, next) => {
    if (!req.user) throw new RequestError(401, "Please sign in again.");
    if (req.get("X-Account") && req.get("X-Account") !== req.user.id)
      throw new RequestError(401, "Account changed. Please reload.");
    next();
  });
  router.param("id", (req, res, next, id) => {
    if (!uuid.test(id)) throw unavailable();
    next();
  });
  router.get("/lists", async (req, res) => {
    if (req.query.since === String(req.user.revision) && req.get("X-Account") === req.user.id)
      return res.json({ ...info(req.user), unchanged: true, revision: req.user.revision });
    res.json(await workspace(pool, req.user));
  });

  // Serialize writes per account. An interrupted request can retry with the same
  // operation ID. A later change makes the older revision stale, never a second insert.
  function write(operation, status = 200) {
    return async (req, res) => {
      const user = req.user;
      const key = req.get("X-Mutation");
      const version = req.get("X-Revision");
      if (key !== undefined && (!uuid.test(key) || version === undefined))
        throw new RequestError(400, "Invalid change identifier.");
      const result = await transaction(pool, async (db) => {
        const {
          rows: [row],
        } = await db.query(
          "SELECT revision,last_mutation,last_changed_id FROM users WHERE id=$1 FOR UPDATE",
          [user.id],
        );
        if (key && key === row.last_mutation)
          return { ...(await workspace(db, user)), changedId: row.last_changed_id };
        if (version !== undefined && version !== String(row.revision)) throw conflict();
        const changedId = await operation(db, user.id, req.params.id, req.body ?? {});
        await db.query(
          "UPDATE users SET revision=revision+1,last_mutation=$2,last_changed_id=$3 WHERE id=$1",
          [user.id, key ?? null, changedId],
        );
        return { ...(await workspace(db, user)), changedId };
      });
      res.status(status).json(result);
    };
  }

  function change(sql, params, status) {
    return write(async (db, account, id, body) => {
      const { rows } = await db.query(sql, [account, ...params(id, body)]);
      if (!rows.length) throw unavailable();
      return rows[0].id;
    }, status);
  }

  router.post(
    "/lists",
    change(
      "INSERT INTO lists(user_id,name,color) VALUES($1,$2,$3) RETURNING id",
      (_, b) => [textField(b.name, "list name", 80), color(b.color) ?? "green"],
      201,
    ),
  );
  router.patch(
    "/lists/:id",
    change(
      "UPDATE lists SET name=$3,color=coalesce($4,color) WHERE user_id=$1 AND id=$2 RETURNING id",
      (id, b) => [id, textField(b.name, "list name", 80), color(b.color)],
    ),
  );
  router.delete(
    "/lists/:id",
    change("DELETE FROM lists WHERE user_id=$1 AND id=$2 RETURNING id", (id) => [id]),
  );
  router.post(
    "/lists/:id/tasks",
    change(
      `INSERT INTO tasks(list_id,label,due_date,priority)
    SELECT id,$3,$4,$5 FROM lists WHERE user_id=$1 AND id=$2 RETURNING id`,
      (id, b) => [
        id,
        textField(b.label, "task", 300),
        date(b.dueDate),
        priority(b.priority) ?? "medium",
      ],
      201,
    ),
  );

  // Reassign only the occupied positions of the visible tasks. A filtered reorder
  // leaves every other task in its previous slot, including those in other lists.
  router.post(
    "/tasks/order",
    write(async (db, account, _, body) => {
      const order = ids(body);
      const { rowCount } = await db.query(
        `
      WITH slots AS MATERIALIZED (
        SELECT t.position, row_number() OVER (ORDER BY t.position,t.id) AS n
        FROM tasks t JOIN lists l ON l.id=t.list_id
        WHERE l.user_id=$1 AND t.id=ANY($2::uuid[])
      )
      UPDATE tasks t SET position=s.position
      FROM unnest($2::uuid[]) WITH ORDINALITY AS target(id,n)
      JOIN slots s ON s.n=target.n, lists l
      WHERE t.id=target.id AND t.list_id=l.id AND l.user_id=$1`,
        [account, order],
      );
      if (rowCount !== order.length) throw unavailable();
      return order[0];
    }),
  );

  router.post(
    "/tasks/clear",
    write(async (db, account, _, body) => {
      const done = ids(body);
      const { rowCount } = await db.query(
        `DELETE FROM tasks t USING lists l
      WHERE t.list_id=l.id AND l.user_id=$1 AND t.done AND t.id=ANY($2::uuid[])`,
        [account, done],
      );
      if (rowCount !== done.length) throw unavailable();
      return null;
    }),
  );

  router.patch(
    "/tasks/:id",
    change(
      `UPDATE tasks t SET label=coalesce($3,t.label), done=coalesce($4,t.done),
       due_date=CASE WHEN $5 THEN $6::date ELSE t.due_date END, priority=coalesce($7,t.priority),
       list_id=coalesce($8::uuid,t.list_id)
     FROM lists l WHERE l.user_id=$1 AND l.id=t.list_id AND t.id=$2
       AND ($8::uuid IS NULL OR EXISTS(SELECT 1 FROM lists dest WHERE dest.id=$8 AND dest.user_id=$1)) RETURNING t.id`,
      (id, b) => {
        if (!["label", "done", "priority", "dueDate", "listId"].some((k) => Object.hasOwn(b, k)))
          throw new RequestError(400, "Provide task details.");
        if (b.done !== undefined && typeof b.done !== "boolean")
          throw new RequestError(400, "Select a valid completion status.");
        if (b.listId !== undefined && (typeof b.listId !== "string" || !uuid.test(b.listId)))
          throw unavailable();
        return [
          id,
          b.label === undefined ? null : textField(b.label, "task", 300),
          b.done ?? null,
          b.dueDate !== undefined,
          date(b.dueDate),
          priority(b.priority),
          b.listId ?? null,
        ];
      },
    ),
  );
  router.delete(
    "/tasks/:id",
    change(
      `DELETE FROM tasks t USING lists l
    WHERE l.user_id=$1 AND l.id=t.list_id AND t.id=$2 RETURNING t.id`,
      (id) => [id],
    ),
  );
  return router;
}
