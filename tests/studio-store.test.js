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
