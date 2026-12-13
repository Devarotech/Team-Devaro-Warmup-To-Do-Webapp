import pg from "pg";
import { readFile } from "node:fs/promises";

export function openDatabase(connectionString = process.env.DATABASE_URL) {
  if (!connectionString) throw new Error("Set DATABASE_URL in .env before starting.");
  const pool = new pg.Pool({ connectionString, connectionTimeoutMillis: 5000 });
  pool.on("error", (error) => console.error("PostgreSQL connection error", error.code));
  return pool;
}

export async function initialize(db) {
  const sql = await readFile(new URL("../database/schema.sql", import.meta.url), "utf8");
  await db.query(sql);
}

export async function transaction(pool, action) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    const result = await action(db);
    await db.query("COMMIT");
    return result;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
}
