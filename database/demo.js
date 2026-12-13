import { randomBytes } from "node:crypto";
import { openDatabase, transaction } from "../backend/database.js";
import { hashPassword } from "../backend/routes/accounts.js";
import { collections, examples } from "./sample.js";
if (process.env.NODE_ENV === "production") throw new Error("This demo is for development only.");
const pool = openDatabase();
const email = "demo-" + randomBytes(4).toString("hex") + "@example.com";
const password = randomBytes(15).toString("base64url");
try {
  const hash = await hashPassword(password);
  await transaction(pool, async (db) => {
    const {
      rows: [user],
    } = await db.query(
      "INSERT INTO users(email,password_hash,display_name) VALUES ($1,$2,'Alex') RETURNING id",
      [email, hash],
    );
    const ids = [];
    for (const { name, color } of collections) {
      const {
        rows: [list],
      } = await db.query("INSERT INTO lists(user_id,name,color) VALUES ($1,$2,$3) RETURNING id", [
        user.id,
        name,
        color,
      ]);
      ids.push(list.id);
    }
    for (const [n, label, days, priority, done] of examples)
      await db.query(
        "INSERT INTO tasks(list_id,label,due_date,priority,done) VALUES($1,$2,CURRENT_DATE+$3::int,$4,$5)",
        [ids[n], label, days, priority, done],
      );
  });
  console.log("New local demo account. Save these details privately.");
  console.log("Email", email);
  console.log("Password", password);
} finally {
  await pool.end();
}
