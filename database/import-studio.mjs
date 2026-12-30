import { transaction } from "../backend/database.js";
import { tables, upgradeSnapshot } from "./studio-tables.mjs";

// The caller must initialize a dedicated Studio database first. Keep the
// source private. No row, key, session, password hash or task text is logged.
export async function importStudioSnapshot(pool, snapshot) {
  snapshot = upgradeSnapshot(snapshot);
  if (
    !snapshot ||
    tables.some((table) => !Array.isArray(snapshot[table])) ||
    Object.keys(snapshot).some((key) => key !== "migrationFrozen" && !tables.includes(key))
  )
    throw Error("Incomplete or unsupported Studio snapshot.");
  return transaction(pool, async (db) => {
    await db.query("SET LOCAL lock_timeout = '4s'");
    await db.query("LOCK TABLE " + tables.join(",") + " IN ACCESS EXCLUSIVE MODE");
    const counts = {};
    for (const table of tables) {
      const current = await db.query(`SELECT 1 FROM ${table} LIMIT 1`);
      if (current.rowCount) throw Error("Destination is not empty. No changes were made.");
      const json = JSON.stringify(snapshot[table]);
      const rows = `SELECT * FROM jsonb_populate_recordset(NULL::${table}, $1::jsonb)`;
      const saved = await db.query(`INSERT INTO ${table} ${rows}`, [json]);
      const diff = await db.query(
        `WITH expected AS (${rows})
         SELECT 1 FROM (
            (SELECT * FROM ${table} EXCEPT ALL SELECT * FROM expected)
            UNION ALL
            (SELECT * FROM expected EXCEPT ALL SELECT * FROM ${table})
         ) differences LIMIT 1`,
        [json],
      );
      if (saved.rowCount !== snapshot[table].length || diff.rowCount !== 0)
        throw Error("Studio migration verification failed.");
      counts[table] = saved.rowCount;
    }
    return counts;
  });
}
