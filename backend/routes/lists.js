import { Router } from "express";
import { transaction } from "../database.js";
import { RequestError, textField } from "../validation.js";

// One ordered query keeps the lists, tasks and open counts in the same snapshot.
async function workspace(db, user) {
  const { rows } = await db.query(
    `SELECT l.id, l.name, count(t.id) FILTER (WHERE NOT t.done)::int AS "openCount",
       coalesce(json_agg(json_build_object('id', t.id, 'label', t.label, 'done', t.done)
                         ORDER BY t.done, t.created_at, t.id)
                  FILTER (WHERE t.id IS NOT NULL), '[]') AS tasks
     FROM lists l LEFT JOIN tasks t ON t.list_id = l.id
     WHERE l.user_id = $1
     GROUP BY l.id ORDER BY l.created_at, l.id`,
    [user.id],
  );
  return { email: user.email, expiresInMs: Number(user.remaining_ms), lists: rows };
}

const unavailable = () => new RequestError(404, "This entry is unavailable. Refresh your lists.");

export function lists(pool) {
  const router = Router();
  router.use((req, res, next) => {
    if (!req.user) throw new RequestError(401, "Please sign in again.");
    next();
  });
  router.param("id", (req, res, next, id) => {
    if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)) throw unavailable();
    next();
  });
  router.get("/lists", async (req, res) => res.json(await workspace(pool, req.user)));

  // Parameter $1 always comes from the session. A missing or unowned row has the same response.
  function change(sql, values, status = 200) {
    return async (req, res) => {
      const args = [req.user.id, ...values(req.params.id, req.body ?? {})];
      const result = await transaction(pool, async (db) => {
        const { rows } = await db.query(sql, args);
        if (!rows.length) throw unavailable();
        return { ...(await workspace(db, req.user)), changedId: rows[0].id };
      });
      res.status(status).json(result);
    };
  }

  router.post(
    "/lists",
    change(
      "INSERT INTO lists (user_id, name) VALUES ($1,$2) RETURNING id",
      (_, body) => [textField(body.name, "list name", 80)],
      201,
    ),
  );
  router.patch(
    "/lists/:id",
    change("UPDATE lists SET name = $3 WHERE user_id = $1 AND id = $2 RETURNING id", (id, body) => [
      id,
      textField(body.name, "list name", 80),
    ]),
  );
  router.delete(
    "/lists/:id",
    change("DELETE FROM lists WHERE user_id = $1 AND id = $2 RETURNING id", (id) => [id]),
  );
  router.post(
    "/lists/:id/tasks",
    change(
      `INSERT INTO tasks (list_id, label)
     SELECT id, $3 FROM lists WHERE user_id = $1 AND id = $2 RETURNING id`,
      (id, body) => [id, textField(body.label, "task", 300)],
      201,
    ),
  );
  router.patch(
    "/tasks/:id",
    change(
      `UPDATE tasks t SET label = coalesce($3, t.label), done = coalesce($4, t.done)
     FROM lists l WHERE l.user_id = $1 AND l.id = t.list_id AND t.id = $2 RETURNING t.id`,
      (id, body) => {
        if (body.label === undefined && body.done === undefined) {
          throw new RequestError(400, "Provide task text or a completion status.");
        }
        if (body.done !== undefined && typeof body.done !== "boolean") {
          throw new RequestError(400, "Completion status must be true or false.");
        }
        return [
          id,
          body.label === undefined ? null : textField(body.label, "task", 300),
          body.done ?? null,
        ];
      },
    ),
  );
  router.delete(
    "/tasks/:id",
    change(
      `DELETE FROM tasks t USING lists l
     WHERE l.user_id = $1 AND l.id = t.list_id AND t.id = $2 RETURNING t.id`,
      (id) => [id],
    ),
  );
  return router;
}
