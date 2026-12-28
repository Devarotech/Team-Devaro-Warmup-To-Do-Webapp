import { RequestError, textField } from "./validation.js";

function validDate(value) {
  if (
    typeof value !== "string" ||
    !/^[1-9]\d{3}-\d\d-\d\d$/.test(value) ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString().slice(0, 10) !== value
  )
    throw new RequestError(400, "Choose a valid date.");
  return value;
}
const invalidEntry = () => new RequestError(404, "Entry unavailable. Refresh your planner.");
function values(body) {
  const { kind, start, end } = body;
  if (!["note", "habit", "event"].includes(kind))
    throw new RequestError(400, "Choose an entry type.");
  const title = textField(body.title, kind, kind === "note" ? 1500 : kind === "habit" ? 50 : 100);
  if (kind !== "event") return [kind, title, null, null, null];
  if (
    ![start, end].every((t) => typeof t === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(t)) ||
    start >= end
  )
    throw new RequestError(400, "End time must be after start time on the same day.");
  return [kind, title, validDate(body.day), start, end];
}
// These handlers share the per-account lock, retry key and revision of list writes.
export function plannerRoutes(router, write) {
  router.post(
    "/planner",
    write(async (db, user, _, body) => {
      const { rows } = await db.query(
        "INSERT INTO planner_entries(user_id,kind,title,day,starts,ends) VALUES($1,$2,$3,$4,$5,$6) RETURNING id",
        [user, ...values(body)],
      );
      return rows[0].id;
    }, 201),
  );
  router.patch(
    "/planner/:id",
    write(async (db, user, id, body) => {
      const { rowCount } = await db.query(
        "UPDATE planner_entries SET title=$4,day=$5,starts=$6,ends=$7 WHERE user_id=$1 AND id=$2 AND kind=$3",
        [user, id, ...values(body)],
      );
      if (!rowCount) throw invalidEntry();
      return id;
    }),
  );
  router.post(
    "/planner/:id/check",
    write(async (db, user, id, body) => {
      if (typeof body.checked !== "boolean") throw new RequestError(400, "Choose a status.");
      const { rowCount } = await db.query(
        `UPDATE planner_entries SET checks=CASE
    WHEN NOT $4 THEN array_remove(checks,$3::date)
    WHEN $3::date=ANY(checks) THEN checks ELSE array_append(checks,$3::date) END
    WHERE user_id=$1 AND id=$2 AND kind='habit'`,
        [user, id, validDate(body.day), body.checked],
      );
      if (!rowCount) throw invalidEntry();
      return id;
    }),
  );
  router.delete(
    "/planner/:id",
    write(async (db, user, id) => {
      const { rowCount } = await db.query(
        "DELETE FROM planner_entries WHERE user_id=$1 AND id=$2",
        [user, id],
      );
      if (!rowCount) throw invalidEntry();
      return id;
    }),
  );
}
