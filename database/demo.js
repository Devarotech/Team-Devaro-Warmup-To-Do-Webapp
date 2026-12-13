import { randomBytes } from "node:crypto";
import { openDatabase, transaction } from "../backend/database.js";
import { hashPassword } from "../backend/routes/accounts.js";

if (process.env.NODE_ENV === "production") throw new Error("This demo is for development only.");
const pool = openDatabase();
const email = "demo-" + randomBytes(4).toString("hex") + "@example.com";
const password = randomBytes(15).toString("base64url");
try {
  const hash = await hashPassword(password);
  await transaction(pool, async (db) => {
    const {
      rows: [user],
    } = await db.query("INSERT INTO users(email,password_hash) VALUES ($1,$2) RETURNING id", [
      email,
      hash,
    ]);
    const {
      rows: [list],
    } = await db.query("INSERT INTO lists(user_id,name) VALUES ($1,$2) RETURNING id", [
      user.id,
      "Launch checklist",
    ]);
    await db.query(
      `INSERT INTO tasks(list_id,label,done) VALUES
      ($1,'Review the project brief',true), ($1,'Build the sign-in page',true),
      ($1,'Test the phone layout',false), ($1,'Record the walkthrough',false)`,
      [list.id],
    );
  });
  console.log("New local demo account. Save these details privately.");
  console.log("Email", email);
  console.log("Password", password);
} finally {
  await pool.end();
}
