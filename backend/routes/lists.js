import { sixRoutes } from "../studio6.js";
import { boardRoutes } from "../boards.js";
import { calendarRoutes } from "../calendar-sync.js";
import { studioRoutes, closeInterval } from "../studio.js";
import { plannerRoutes, estimate } from "../planner.js";
import { weatherRoutes } from "../weather.js";
import { scheduleFor, nextOccurrence, reminderChange } from "../scheduling.js";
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
const effort = (value) => (value === "auto" ? null : pick(value, ["low", "medium", "high"]));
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

function description(value) {
  if (value === undefined) return null;
  if (typeof value !== "string" || value.length > 1500 || value.includes("\0"))
    throw new RequestError(400, "Use up to 1,500 characters for the description.");
  return value.trim();
}
function steps(value) {
  if (value === undefined) return null;
  if (!Array.isArray(value) || value.length > 30)
    throw new RequestError(400, "Use up to 30 subtasks.");
  return JSON.stringify(
    value.map((item) => {
      if (typeof item?.done !== "boolean") throw new RequestError(400, "Choose a subtask status.");
      return { label: textField(item.label, "subtask", 180), done: item.done };
    }),
  );
}

async function remember(db, account, title, list, tasks) {
  await db.query(
    `INSERT INTO deletions(user_id,title,deleted_list,tasks) VALUES($1,$2,$3,$4)
 ON CONFLICT(user_id) DO UPDATE SET id=excluded.id,title=excluded.title,
 deleted_list=excluded.deleted_list,tasks=excluded.tasks,expires_at=excluded.expires_at`,
    [account, title, list, JSON.stringify(tasks)],
  );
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
    SELECT u.revision,u.studio_extras AS extras, u.focus_session AS focus, u.studio_layout AS layout, u.review_log AS reviews, u.focus_log AS "focusLog",
      (SELECT coalesce(json_agg(json_build_object('id',p.id,'title',p.title,'kind',p.kind,'imported',p.imported,
        'day',p.day,'start',p.starts,'end',p.ends,'checks',p.checks) ORDER BY p.created_at,p.id),'[]')
        FROM planner_entries p WHERE p.user_id=u.id) AS planner,
      (SELECT json_build_object('id',d.id,'title',d.title,'ms',floor(1000*extract(epoch from d.expires_at-now())))
       FROM deletions d WHERE d.user_id=u.id AND d.expires_at>now()) AS undo, coalesce(json_agg(data ORDER BY l.created_at, l.id)
      FILTER (WHERE l.id IS NOT NULL), '[]') AS lists
    FROM users u LEFT JOIN lists l ON l.user_id=u.id
    CROSS JOIN LATERAL (
      SELECT l.id, l.name, l.color, to_char(l.goal_date,'YYYY-MM-DD') AS "goalDate", count(*) FILTER (WHERE NOT t.done)::int AS "openCount",
      coalesce(json_agg(json_build_object('id', t.id, 'label', t.label, 'done', t.done,
        'stage',t.stage,'quadrant',t.quadrant,'effort',t.effort,'estimate',coalesce(t.estimate_minutes,25),'block',t.time_block,
        'starred',t.starred,'schedule',t.schedule,'description',t.description,'subtasks',t.subtasks,'completedAt',t.completed_at,
        'priority', t.priority, 'dueDate', to_char(t.due_date,'YYYY-MM-DD'), 'position', t.position)
        ORDER BY t.position), '[]') AS tasks
      FROM tasks t WHERE t.list_id=l.id
    ) data WHERE u.id=$1 GROUP BY u.id`,
    [user.id],
  );
  if (state.extras?.eventTimes) {
    const { eventTimes, ...rest } = state.extras;
    state.extras = rest;
    for (const event of state.planner)
      if (eventTimes[event.id]) Object.assign(event, eventTimes[event.id]);
  }
  return { ...info(user), ...state, serverNow: Date.now() };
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
          "SELECT revision,last_mutation,last_changed_id,focus_session FROM users WHERE id=$1 FOR UPDATE",
          [user.id],
        );
        if (key && key === row.last_mutation)
          return { ...(await workspace(db, user)), changedId: row.last_changed_id };
        if (version !== undefined && version !== String(row.revision)) throw conflict();
        const changedId = await operation(db, user.id, req.params.id, req.body ?? {});
        const {
          rows: [updated],
        } = await db.query(
          `UPDATE users SET revision=revision+1,last_mutation=$2,last_changed_id=$3,
            focus_session=CASE WHEN focus_session->>'taskId' IS NOT NULL AND NOT EXISTS(
              SELECT 1 FROM tasks t JOIN lists l ON l.id=t.list_id
              WHERE l.user_id=$1 AND t.id=(focus_session->>'taskId')::uuid AND NOT t.done
            ) THEN focus_session || jsonb_build_object('taskId',null,'mode','focus','until',0,'left',(focus_session->>'focus')::int*60000)
            ELSE focus_session END WHERE id=$1 RETURNING focus_session`,
          [user.id, key ?? null, changedId],
        );
        await closeInterval(db, user.id, row.focus_session, updated.focus_session);
        return { ...(await workspace(db, user)), changedId };
      });
      res.status(status).json(result);
    };
  }

  plannerRoutes(router, write);
  studioRoutes(router, write);
  sixRoutes(router, write);
  boardRoutes(router, pool);
  calendarRoutes(router, write);
  weatherRoutes(router);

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
    write(async (db, account, id) => {
      const {
        rows: [snapshot],
      } = await db.query(
        `SELECT to_jsonb(l) AS list,
     coalesce((SELECT jsonb_agg(t) FROM tasks t WHERE t.list_id=l.id),'[]') AS tasks
     FROM lists l WHERE user_id=$1 AND id=$2`,
        [account, id],
      );
      if (!snapshot) throw unavailable();
      await remember(db, account, "List deleted", snapshot.list, snapshot.tasks);
      await db.query("DELETE FROM lists WHERE user_id=$1 AND id=$2", [account, id]);
      return id;
    }),
  );
  router.post(
    "/undo/:id",
    write(async (db, account, id) => {
      const {
        rows: [snap],
      } = await db.query(
        "DELETE FROM deletions WHERE user_id=$1 AND id=$2 AND expires_at>now() RETURNING *",
        [account, id],
      );
      if (!snap) throw new RequestError(410, "This undo has expired or was already used.");
      if (snap.deleted_list)
        await db.query("INSERT INTO lists SELECT * FROM jsonb_populate_record(NULL::lists,$1)", [
          snap.deleted_list,
        ]);
      await db.query(
        `INSERT INTO tasks SELECT * FROM jsonb_populate_recordset(jsonb_populate_record(NULL::tasks,'{"starred":false}'),$1)`,
        [JSON.stringify(snap.tasks.map((t) => ({ ...t, time_block: null })))],
      );
      return snap.deleted_list?.id ?? snap.tasks[0].id;
    }),
  );
  router.post(
    "/lists/:id/tasks",
    write(async (db, account, id, b) => {
      const due = date(b.dueDate);
      const schedule = await scheduleFor(db, b.schedule, due);
      const {
        rows: [saved],
      } = await db.query(
        `INSERT INTO tasks(list_id,label,due_date,priority,description,subtasks,schedule,estimate_minutes,effort)
        SELECT id,$3,$4,$5,$6,$7,$8,$9,$10 FROM lists WHERE user_id=$1 AND id=$2 RETURNING id`,
        [
          account,
          id,
          textField(b.label, "task", 300),
          due,
          priority(b.priority) ?? "medium",
          description(b.description) ?? "",
          steps(b.subtasks) ?? "[]",
          schedule,
          estimate(b.estimate),
          effort(b.effort),
        ],
      );
      if (!saved) throw unavailable();
      return saved.id;
    }, 201),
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
      const { rowCount, rows } = await db.query(
        `DELETE FROM tasks t USING lists l
      WHERE t.list_id=l.id AND l.user_id=$1 AND t.done AND t.id=ANY($2::uuid[]) RETURNING to_jsonb(t) AS snapshot`,
        [account, done],
      );
      if (rowCount !== done.length) throw unavailable();
      await remember(
        db,
        account,
        "Completed tasks cleared",
        null,
        rows.map((row) => row.snapshot),
      );
      return null;
    }),
  );

  async function ownedTask(db, account, id) {
    const {
      rows: [task],
    } = await db.query(
      `SELECT t.done,t.schedule,to_char(t.due_date,'YYYY-MM-DD') AS due
       FROM tasks t JOIN lists l ON l.id=t.list_id WHERE l.user_id=$1 AND t.id=$2 FOR UPDATE OF t`,
      [account, id],
    );
    if (!task) throw unavailable();
    return task;
  }
  router.post(
    "/tasks/:id/reminder",
    write(async (db, account, id, b) => {
      const task = await ownedTask(db, account, id);
      const schedule = reminderChange(task, b.action);
      await db.query("UPDATE tasks SET schedule=$2 WHERE id=$1", [id, schedule]);
      return id;
    }),
  );

  router.patch(
    "/tasks/:id",
    write(async (db, account, id, b) => {
      if (
        ![
          "label",
          "done",
          "priority",
          "estimate",
          "effort",
          "stage",
          "quadrant",
          "unschedule",
          "dueDate",
          "listId",
          "description",
          "subtasks",
          "schedule",
          "starred",
        ].some((k) => Object.hasOwn(b, k))
      )
        throw new RequestError(400, "Provide task details.");
      if (b.starred !== undefined && typeof b.starred !== "boolean")
        throw new RequestError(400, "Choose a valid star status.");
      if (b.unschedule !== undefined && b.unschedule !== true)
        throw new RequestError(400, "Choose a valid schedule action.");
      if (b.done !== undefined && typeof b.done !== "boolean")
        throw new RequestError(400, "Select a valid completion status.");
      if (b.listId !== undefined && (typeof b.listId !== "string" || !uuid.test(b.listId)))
        throw unavailable();
      const old = await ownedTask(db, account, id);
      const due = b.dueDate === undefined ? old.due : date(b.dueDate);
      const done = b.done ?? old.done;
      if (old.done && done && b.schedule != null)
        throw new RequestError(400, "Reopen this task to schedule it.");
      const requested = b.schedule === undefined ? (due ? old.schedule : null) : b.schedule;
      const schedule = await scheduleFor(db, requested, due, old.schedule, old.due);
      const {
        rows: [saved],
      } = await db.query(
        `UPDATE tasks t SET label=coalesce($3,t.label),done=$4,
       due_date=$5,priority=coalesce($6,t.priority),list_id=coalesce($7::uuid,t.list_id),
       description=coalesce($8,t.description),subtasks=coalesce($9::jsonb,t.subtasks),
       completed_at=CASE WHEN $4 AND NOT t.done THEN now() WHEN NOT $4 THEN NULL ELSE completed_at END,
       stage=CASE WHEN $4 THEN NULL ELSE coalesce($16,t.stage) END,
       quadrant=CASE WHEN $17 THEN $18 ELSE t.quadrant END,
       schedule=$10,starred=coalesce($11,t.starred),
       effort=CASE WHEN $14 THEN $15 ELSE t.effort END,
       estimate_minutes=coalesce($12,t.estimate_minutes),
       time_block=CASE WHEN $4 OR $13 OR ($12::int IS NOT NULL AND $12<>coalesce(t.estimate_minutes,25))
          THEN NULL ELSE t.time_block END
       WHERE t.id=$2 AND ($7::uuid IS NULL OR EXISTS(SELECT 1 FROM lists dest WHERE dest.id=$7 AND dest.user_id=$1))
       RETURNING t.id,t.list_id,t.label,t.priority,t.description,t.subtasks,t.estimate_minutes,t.effort,to_char(t.due_date,'YYYY-MM-DD') AS due`,
        [
          account,
          id,
          b.label === undefined ? null : textField(b.label, "task", 300),
          done,
          due,
          priority(b.priority),
          b.listId ?? null,
          description(b.description),
          steps(b.subtasks),
          done ? null : schedule,
          b.starred ?? null,
          estimate(b.estimate),
          b.unschedule === true,
          b.effort !== undefined,
          effort(b.effort),
          pick(b.stage, ["todo", "doing", "review"], "stage"),
          b.quadrant !== undefined,
          b.quadrant === "auto"
            ? null
            : pick(b.quadrant, ["do", "plan", "delegate", "drop"], "quadrant"),
        ],
      );
      if (!saved) throw unavailable();
      // Completed entries are historical. Only the new open occurrence owns the schedule.
      // Reopening or retrying a completed entry therefore cannot duplicate the series.
      if (done && !old.done) await nextOccurrence(db, saved, schedule);
      return id;
    }),
  );
  router.delete(
    "/tasks/:id",
    write(async (db, account, id) => {
      const { rows } = await db.query(
        `DELETE FROM tasks t USING lists l
       WHERE l.user_id=$1 AND l.id=t.list_id AND t.id=$2 RETURNING to_jsonb(t) AS snapshot`,
        [account, id],
      );
      if (!rows.length) throw unavailable();
      await remember(
        db,
        account,
        "Task deleted",
        null,
        rows.map((row) => row.snapshot),
      );
      return id;
    }),
  );
  return router;
}
