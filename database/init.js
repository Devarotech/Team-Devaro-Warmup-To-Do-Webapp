import { initialize, openDatabase } from "../backend/database.js";

const pool = openDatabase();
try {
  await initialize(pool);
  console.log("Devaro tables are ready.");
} finally {
  await pool.end();
}
