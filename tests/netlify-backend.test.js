import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { makeLocalHandler } from "../deploy/netlify-express.mjs";

test("Studio's Netlify function runs in its own schema, passes session cookies and schedules recovery", async (t) => {
  const connectionString = process.env.TEST_DATABASE_URL;
  assert.ok(connectionString && connectionString !== process.env.DATABASE_URL);
  const schema = "serverless_" + randomUUID().replaceAll("-", "");
  const db = new pg.Pool({ connectionString, options: "-c search_path=" + schema });
  await db.query("CREATE SCHEMA " + schema);
  t.after(async () => {
    await db.query("DROP SCHEMA " + schema + " CASCADE");
    await db.end();
  });
  const sql = await readFile("netlify/database/migrations/20261228020000_studio.sql", "utf8");
  await db.query("BEGIN;\n" + sql + "\nCOMMIT;");
  const origin = "https://devaro-studio.netlify.app";
  const sent = [],
    work = [];
  const handler = makeLocalHandler({
    publicOrigin: origin,
    database: () => db,
    identity: { origin, sendLink: async (email) => sent.push(email) },
  });
  const context = { ip: "192.0.2.4", waitUntil: (task) => work.push(task) };
  const headers = { origin, "content-type": "application/json" };
  const invoke = async (path, body, expected = 200) => {
    const response = await handler(
      new Request(origin + path, {
        method: body ? "POST" : "GET",
        headers,
        body: JSON.stringify(body),
      }),
      context,
    );
    assert.equal(response.status, expected, path + " returned " + response.status);
    return response;
  };
  await invoke("/healthz");
  await invoke("/api/lists", undefined, 401);
  const data = { email: randomUUID() + "@example.org", password: randomUUID() };
  const signUp = await invoke("/api/auth/signup", data, 201);
  const session = signUp.headers.get("set-cookie");
  assert.match(session, /HttpOnly; Secure; SameSite=Lax/);
  headers.cookie = session.split(";")[0];
  await invoke("/dashboard");
  await invoke("/api/lists", { name: "Studio" }, 201);
  const saved = await (await invoke("/api/lists")).json();
  assert.equal(saved.lists[0].name, "Studio");
  await invoke("/api/auth/send-link", { email: data.email }, 202);
  assert.equal(work.length, 1);
  await Promise.all(work);
  assert.deepEqual(sent, [data.email]);
  await invoke("/api/auth/logout", {});
  await invoke("/api/lists", undefined, 401);
  const redirect = await invoke("/dashboard", undefined, 302);
  assert.equal(redirect.headers.get("location"), "/login");
});
