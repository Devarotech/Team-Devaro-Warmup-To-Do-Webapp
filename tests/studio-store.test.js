import { importStudioSnapshot } from "../database/import-studio.mjs";
import { studioPostgres } from "../deploy/studio-postgres.mjs";
import { initialize } from "../backend/database.js";
import pg from "pg";
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { snapshotDatabase } from "../deploy/studio-store.mjs";
import { makeLocalHandler } from "../deploy/netlify-express.mjs";

test("Studio's embedded Postgres survives a cold start and fails closed on write contention", async (t) => {
  let data,
    version,
    collision = false;
  const store = {
    async getWithMetadata(key, opts) {
      assert.equal(opts.consistency, "strong");
      if (!data) return null;
      return { data: opts.etag === version ? null : JSON.parse(data), etag: version };
    },
    async set(key, text, opts) {
      if (collision) {
        collision = false;
        return { modified: false };
      }
      assert.ok(version ? opts.onlyIfMatch === version : opts.onlyIfNew);
      data = text;
      version = randomUUID();
      return { modified: true, etag: version };
    },
  };
  const origin = "https://devaro-studio.netlify.app";
  const coldStart = () => {
    const pool = snapshotDatabase(store);
    t.after(() => pool.end());
    return makeLocalHandler({ publicOrigin: origin, database: () => pool, identity: null });
  };
  let handle = coldStart();
  const headers = { origin, "content-type": "application/json" };
  const call = async (path, body, status = 200) => {
    const res = await handle(
      new Request(origin + "/api" + path, {
        method: body ? "POST" : "GET",
        headers,
        body: JSON.stringify(body),
      }),
      { ip: "192.0.2.3" },
    );
    const data = await res.json();
    assert.equal(res.status, status, path + " " + data.error);
    if (res.headers.has("set-cookie")) headers.cookie = res.headers.get("set-cookie").split(";")[0];
    return data;
  };
  const user = { email: randomUUID() + "@example.org", password: randomUUID() };
  const created = await call("/auth/signup", user, 201);
  assert.ok(!data.includes(user.password) && !data.includes(created.recoveryCode));
  const list = await call("/lists", { name: "Studio" }, 201);
  await call("/lists/" + list.changedId + "/tasks", { label: "Practice", priority: "high" }, 201);
  await call("/planner", { kind: "habit", title: "Read" }, 201);
  const first = handle;
  handle = coldStart();
  assert.equal((await call("/lists")).lists[0].tasks[0].label, "Practice");
  collision = true;
  await call("/lists", { name: "Lost edit" }, 409);
  assert.equal((await call("/lists")).lists.length, 1);
  const connectionString = process.env.TEST_DATABASE_URL;
  assert.ok(connectionString && connectionString !== process.env.DATABASE_URL);
  const schema = "studio_migration_" + randomUUID().replaceAll("-", "");
  const dest = new pg.Pool({ connectionString, options: "-c search_path=" + schema });
  await dest.query("CREATE SCHEMA " + schema);
  t.after(async () => {
    await dest.query("DROP SCHEMA " + schema + " CASCADE");
    await dest.end();
  });
  await initialize(dest);
  data = JSON.stringify({ ...JSON.parse(data), migrationFrozen: true });
  version = randomUUID();
  await call("/lists", { name: "Do not save while migrating" }, 503);
  assert.equal((await call("/lists")).lists.length, 1);
  const snapshot = JSON.parse(data);
  await assert.rejects(importStudioSnapshot(dest, { ...snapshot, lists: null }), /Incomplete/);
  const broken = structuredClone(snapshot);
  broken.planner_entries[0].user_id = randomUUID();
  await assert.rejects(importStudioSnapshot(dest, broken), { code: "23503" });
  assert.equal((await dest.query("SELECT 1 FROM users")).rowCount, 0);
  const counts = await importStudioSnapshot(dest, snapshot);
  assert.equal(counts.users, 1);
  assert.equal(counts.sessions, 1);
  assert.equal(counts.tasks, 1);
  assert.equal(counts.planner_entries, 1);
  await assert.rejects(importStudioSnapshot(dest, snapshot), /not empty/);
  const embedded = handle;
  handle = makeLocalHandler({ publicOrigin: origin, database: () => dest, identity: null });
  const migrated = await call("/lists");
  assert.equal(migrated.lists[0].tasks[0].label, "Practice");
  assert.equal(migrated.planner[0].title, "Read");
  await call("/auth/login", user);
  handle = embedded;
  data = JSON.stringify({ ...snapshot, migrationFrozen: false });
  version = randomUUID();
  await call("/auth/login", user);
  const previous = headers.cookie;
  const reset = { email: user.email, code: created.recoveryCode, password: randomUUID() };
  await call("/auth/recover", reset);
  assert.equal((await call("/lists")).lists[0].name, "Studio");
  headers.cookie = previous;
  handle = first;
  await call("/lists", undefined, 401);
  await call("/auth/login", reset);
  await call("/auth/logout", {});
  await call("/lists", undefined, 401);
});

test("Studio Neon mode requires a pooled Neon host and forces verified TLS", async () => {
  for (const host of [
    "localhost",
    "ep-example.region.neon.tech",
    "ep-demo-pooler.region.neon.tech.example.org",
  ]) {
    assert.throws(() => studioPostgres("postgresql://test:test@" + host + "/studio"));
  }
  const pool = studioPostgres(
    "postgresql://test:test@ep-demo-pooler.region.neon.tech/studio?sslmode=disable",
  );
  assert.equal(new URL(pool.options.connectionString).searchParams.get("sslmode"), "verify-full");
  await pool.end();
});
