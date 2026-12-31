import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { createDelivery, deliverDue, mailTransport } from "../backend/delivery.js";
import webpush from "web-push";
import { randomBytes } from "node:crypto";
const emails = [],
  alerts = [];
let delivery;
import { createApp } from "../backend/app.js";
import { initialize, openDatabase } from "../backend/database.js";

const connectionString = process.env.TEST_DATABASE_URL;
if (!connectionString || connectionString === process.env.DATABASE_URL) {
  throw new Error("Set TEST_DATABASE_URL to a separate PostgreSQL test database.");
}

// Each run owns one temporary schema. No test uses tables in the public schema.
const schema = "devaro_test_" + randomUUID().replaceAll("-", "");
const admin = openDatabase(connectionString);
const db = new pg.Pool({ connectionString, options: "-c search_path=" + schema });
let server,
  base,
  created = false;

before(async () => {
  await admin.query("CREATE SCHEMA " + schema);
  created = true;
  const { rows } = await db.query("SELECT current_schema() AS name");
  assert.equal(rows[0].name, schema);
  await initialize(db);
  await initialize(db);
  delivery = await createDelivery(db, {
    origin: "https://devaro.example.org",
    mail: async (m) => emails.push(m),
    sendPush: async (...args) => alerts.push(args),
  });
  server = createApp(db, { delivery }).listen(0, "127.0.0.1");
  await once(server, "listening");
  base = "http://127.0.0.1:" + server.address().port;
});

after(async () => {
  if (server?.listening) await new Promise((resolve) => server.close(resolve));
  await db.end();
  try {
    if (created) await admin.query("DROP SCHEMA " + schema + " CASCADE");
  } finally {
    await admin.end();
  }
});

function browser(origin = base) {
  let cookie;
  return async (method, path, body, expected = 200, extra = {}) => {
    const headers = { origin, ...extra };
    if (cookie) headers.cookie = cookie;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const res = await fetch(origin + path, {
      method,
      headers,
      body: JSON.stringify(body),
      redirect: "manual",
    });
    assert.equal(res.status, expected, method + " " + path + " returned " + res.status);
    const setCookie = res.headers.get("set-cookie");
    if (setCookie) {
      assert.match(setCookie, /HttpOnly/i);
      assert.match(setCookie, /SameSite=Lax/i);
      cookie = setCookie.split(";")[0];
    }
    if (res.status === 302) return res.headers.get("location");
    if (res.headers.get("content-type").includes("application/json")) return res.json();
    return res.text();
  };
}

function account() {
  return { email: randomUUID() + "@example.com", password: randomUUID() };
}

test("Railway keeps sign-up limits separate for clients behind its proxy", async (t) => {
  const origin = "https://devaro.example.org";
  const app = createApp(db, { production: true, origin, railway: true });
  const hosted = app.listen(0, "127.0.0.1");
  await once(hosted, "listening");
  t.after(() => new Promise((resolve) => hosted.close(resolve)));
  const url = "http://127.0.0.1:" + hosted.address().port + "/api/auth/signup";
  async function submitEmptyForm(client) {
    const res = await fetch(url, {
      method: "POST",
      headers: { origin, "Content-Type": "application/json", "X-Forwarded-For": client },
      body: "{}",
    });
    assert.equal(res.status, 400);
    await res.json();
    return Number(res.headers.get("ratelimit").match(/remaining=(\d+)/)[1]);
  }
  const first = await submitEmptyForm("192.0.2.1");
  assert.equal(await submitEmptyForm("192.0.2.1"), first - 1);
  assert.equal(await submitEmptyForm("192.0.2.2"), first);
});

test("signed-out visitors return to the login page and cannot read or save lists", async () => {
  const visit = browser();
  assert.equal(await visit("GET", "/dashboard", undefined, 302), "/login");
  assert.match(await visit("GET", "/login"), /Welcome back/);
  await visit("GET", "/api/lists", undefined, 401);
  await visit("POST", "/api/lists", { name: "One" }, 401);
});

test("registration validates fields and detects duplicate addresses regardless of case", async () => {
  const visit = browser();
  const data = account();
  for (const invalid of [
    {},
    { email: "bad", password: data.password },
    { ...data, password: "       " },
    { ...data, password: "short" },
    { ...data, password: "é".repeat(37) },
  ]) {
    const result = await visit("POST", "/api/auth/signup", invalid, 400);
    assert.ok(result.error);
  }
  const result = await visit(
    "POST",
    "/api/auth/signup",
    { ...data, email: data.email.toUpperCase() },
    201,
  );
  assert.equal(result.email, data.email);
  await visit("POST", "/api/auth/signup", data, 409);
  const {
    rows: [user],
  } = await db.query("SELECT password_hash FROM users WHERE email=$1", [data.email]);
  assert.match(user.password_hash, /^\$2b\$12\$/);
  await browser()("POST", "/api/auth/login", { ...data, password: randomUUID() }, 401);
});

test("lists and task edits persist across devices with accurate open counts", async () => {
  const desk = browser(),
    phone = browser(),
    data = account();
  await desk("POST", "/api/auth/signup", data, 201);
  const { changedId: listId } = await desk("POST", "/api/lists", { name: "Launch" }, 201);
  const list = "/api/lists/" + listId;
  await desk("PATCH", list, { name: " Launch checklist " });
  await desk("POST", "/api/lists", { name: "Personal" }, 201);
  const { changedId: taskId } = await desk("POST", list + "/tasks", { label: "First" }, 201);
  const task = "/api/tasks/" + taskId;
  await desk("POST", list + "/tasks", { label: "Second" }, 201);
  await desk("PATCH", task, { label: "Updated" });
  for (let i = 0; i < 2; i++) await desk("PATCH", task, { done: true });
  await phone("POST", "/api/auth/login", data);
  const snapshot = await phone("GET", "/api/lists");
  assert.ok(snapshot.expiresInMs > 0 && snapshot.expiresInMs <= 604800000);
  assert.deepEqual(
    snapshot.lists.map((l) => [l.name, l.openCount]),
    [
      ["Launch checklist", 1],
      ["Personal", 0],
    ],
  );
  const { position, completedAt, ...savedTask } = snapshot.lists[0].tasks[0];
  assert.ok(position > 0);
  assert.ok(Date.parse(completedAt));
  assert.deepEqual(savedTask, {
    stage: null,
    quadrant: null,
    effort: null,
    estimate: 25,
    block: null,
    starred: false,
    schedule: null,
    description: "",
    subtasks: [],
    id: taskId,
    label: "Updated",
    done: true,
    priority: "medium",
    dueDate: null,
  });
  const reopened = await phone("PATCH", task, { done: false });
  assert.equal(reopened.lists[0].openCount, 2);
  const removed = await desk("DELETE", task, {});
  assert.equal(removed.lists[0].openCount, 1);
  assert.equal(removed.lists[0].tasks.length, 1);
  await desk("DELETE", list, {});
  const updated = await phone("GET", "/api/lists");
  assert.deepEqual(
    updated.lists.map((l) => l.name),
    ["Personal"],
  );
  const orphaned = await db.query("SELECT id FROM tasks WHERE list_id=$1", [listId]);
  assert.equal(orphaned.rowCount, 0);
});

test("invalid list names, task text and completion values leave existing data intact", async () => {
  const visit = browser();
  await visit("POST", "/api/auth/signup", account(), 201);
  await visit("POST", "/api/lists", { name: "  " }, 400);
  const { changedId } = await visit("POST", "/api/lists", { name: "Study" }, 201);
  const list = "/api/lists/" + changedId;
  await visit("PATCH", list, { name: "x".repeat(81) }, 400);
  await visit("POST", list + "/tasks", { label: "x".repeat(301) }, 400);
  const item = await visit("POST", list + "/tasks", { label: "Read" }, 201);
  for (const input of [{}, { label: " " }, { done: "yes" }]) {
    await visit("PATCH", "/api/tasks/" + item.changedId, input, 400);
  }
  assert.deepEqual((await visit("GET", "/api/lists")).lists, item.lists);
});

test("each account can only view and change its own lists and tasks", async () => {
  const alice = browser(),
    bob = browser();
  await alice("POST", "/api/auth/signup", account(), 201);
  await bob("POST", "/api/auth/signup", account(), 201);
  const created = await alice("POST", "/api/lists", { name: "Trip" }, 201);
  const list = "/api/lists/" + created.changedId;
  const item = await alice("POST", list + "/tasks", { label: "Book train" }, 201);
  const task = "/api/tasks/" + item.changedId;
  assert.deepEqual((await bob("GET", "/api/lists")).lists, []);
  await bob("PATCH", list, { name: "Updated" }, 404);
  await bob("POST", list + "/tasks", { label: "New task" }, 404);
  await bob("PATCH", task, { label: "Edit", done: true }, 404);
  await bob("DELETE", task, {}, 404);
  await bob("DELETE", list, {}, 404);
  assert.deepEqual((await alice("GET", "/api/lists")).lists, item.lists);
});

test("logout revokes only the current session and expired sessions require login", async () => {
  const data = account(),
    first = browser(),
    second = browser();
  await first("POST", "/api/auth/signup", data, 201);
  await second("POST", "/api/auth/login", data);
  assert.equal(await first("GET", "/", undefined, 302), "/dashboard");
  await first("POST", "/api/auth/logout", {});
  await first("GET", "/api/lists", undefined, 401);
  assert.equal((await second("GET", "/api/lists")).email, data.email);
  const result = await db.query(
    "UPDATE sessions SET expires_at=now()-interval '1 minute' WHERE user_id=(SELECT id FROM users WHERE email=$1)",
    [data.email],
  );
  assert.equal(result.rowCount, 1);
  await second("GET", "/api/lists", undefined, 401);
  assert.equal(await second("GET", "/dashboard", undefined, 302), "/login");
});

test("Due dates use calendar days, priorities persist and tasks can move between lists", async () => {
  const client = browser();
  await client("POST", "/api/auth/signup", { ...account(), displayName: "Amara" }, 201);
  const a = await client("POST", "/api/lists", { name: "Work", color: "purple" }, 201);
  const b = await client("POST", "/api/lists", { name: "Home" }, 201);
  assert.equal(b.displayName, "Amara");
  assert.equal(b.lists[0].color, "purple");
  const add = "/api/lists/" + a.changedId + "/tasks";
  for (const bad of [
    { dueDate: "2027-02-29" },
    { dueDate: "01/02/2026" },
    { priority: "critical" },
  ]) {
    await client("POST", add, { label: "Check in", ...bad }, 400);
  }
  const made = await client(
    "POST",
    add,
    { label: "Check in", dueDate: "2028-02-29", priority: "high" },
    201,
  );
  const path = "/api/tasks/" + made.changedId;
  const saved = await client("GET", "/api/lists");
  assert.equal(saved.lists[0].tasks[0].dueDate, "2028-02-29");
  assert.equal(saved.lists[0].tasks[0].priority, "high");
  const moved = await client("PATCH", path, {
    priority: "low",
    listId: b.changedId,
    dueDate: null,
  });
  assert.equal(moved.lists[1].tasks[0].dueDate, null);
  assert.equal(moved.lists[1].tasks[0].priority, "low");
  assert.deepEqual(
    moved.lists.map((l) => l.openCount),
    [0, 1],
  );
});

test("Reorder and clear are scoped, atomic and preserve unselected tasks", async () => {
  const a = browser(),
    b = browser();
  for (const visit of [a, b]) await visit("POST", "/api/auth/signup", account(), 201);
  const list = async (visit) =>
    (await visit("POST", "/api/lists", { name: "At work" }, 201)).changedId;
  const mine = await list(a),
    other = await list(b);
  const task = async (visit, id, label) =>
    (await visit("POST", "/api/lists/" + id + "/tasks", { label }, 201)).changedId;
  const first = await task(a, mine, "First"),
    middle = await task(a, mine, "Hidden"),
    last = await task(a, mine, "Last");
  const outsider = await task(b, other, "Separate");
  await a("PATCH", "/api/tasks/" + first, { listId: other }, 404);
  await a("POST", "/api/tasks/order", { ids: [first, first] }, 400);
  await a("POST", "/api/tasks/order", { ids: [last, outsider, first] }, 404);
  const read = async () => (await a("GET", "/api/lists")).lists[0].tasks.map((t) => t.id);
  assert.deepEqual(await read(), [first, middle, last]);
  await a("POST", "/api/tasks/order", { ids: [last, first] });
  assert.deepEqual(await read(), [last, middle, first]);
  for (const id of [last, middle]) await a("PATCH", "/api/tasks/" + id, { done: true });
  await b("PATCH", "/api/tasks/" + outsider, { done: true });
  await a("POST", "/api/tasks/clear", { ids: [last, outsider] }, 404);
  await a("POST", "/api/tasks/clear", { ids: [last, first] }, 404);
  assert.deepEqual(await read(), [last, middle, first]);
  await a("POST", "/api/tasks/clear", { ids: [last] });
  assert.deepEqual(await read(), [middle, first]);
  assert.equal((await b("GET", "/api/lists")).lists[0].tasks.length, 1);
});

test("retrying an interrupted write is safe and stale clients detect conflicts", async () => {
  const visit = browser();
  await visit("POST", "/api/auth/signup", account(), 201);
  const initial = await visit("GET", "/api/lists");
  const headers = {
    "X-Account": initial.accountId,
    "X-Revision": String(initial.revision),
    "X-Mutation": randomUUID(),
  };
  const create = () => visit("POST", "/api/lists", { name: "Planning" }, 201, headers);
  const [one, two] = await Promise.all([create(), create()]);
  assert.equal(one.changedId, two.changedId);
  assert.equal(two.lists.length, 1);
  await visit("POST", "/api/lists", { name: "Other edit" }, 409, {
    ...headers,
    "X-Mutation": randomUUID(),
  });
  const result = await visit("GET", "/api/lists?since=" + two.revision, undefined, 200, {
    "X-Account": initial.accountId,
  });
  assert.equal(result.unchanged, true);
  await visit("POST", "/api/lists", { name: "Private" }, 401, {
    ...headers,
    "X-Account": randomUUID(),
  });
});

test("Account recovery consumes the key, rotates it and ends earlier sessions", async () => {
  const first = browser(),
    second = browser(),
    data = account();
  const { recoveryCode } = await first("POST", "/api/auth/signup", data, 201);
  assert.ok(recoveryCode);
  assert.equal((await first("GET", "/api/lists")).recoveryCode, undefined);
  const reset = { ...data, code: recoveryCode, password: randomUUID() };
  await second("POST", "/api/auth/recover", { ...reset, code: "incorrect" }, 400);
  const next = await second("POST", "/api/auth/recover", reset);
  assert.notEqual(next.recoveryCode, recoveryCode);
  await first("GET", "/api/lists", undefined, 401);
  await first("POST", "/api/auth/recover", reset, 400);
  await first("POST", "/api/auth/login", data, 401);
  await first("POST", "/api/auth/login", reset);
  assert.equal((await second("GET", "/api/lists")).email, data.email);
});

test("Configured email codes expire and can only be used once", async () => {
  const visit = browser(),
    data = account();
  await visit("POST", "/api/auth/signup", data, 201);
  let delivery;
  const testApp = createApp(db, {
    sendRecovery: async (email, code) => {
      delivery = { email, code };
    },
  }).listen(0, "127.0.0.1");
  await once(testApp, "listening");
  try {
    const send = async () => {
      const result = await fetch(
        "http://127.0.0.1:" + testApp.address().port + "/api/auth/email-code",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: data.email }),
        },
      );
      assert.equal(result.status, 202);
      assert.equal(delivery.email, data.email);
      return { ...data, password: randomUUID(), code: delivery.code };
    };
    const expired = await send();
    await db.query("UPDATE users SET mail_expires=now()-interval '1 minute' WHERE email=$1", [
      data.email,
    ]);
    await visit("POST", "/api/auth/recover", expired, 400);
    const valid = await send();
    await visit("POST", "/api/auth/recover", valid);
    await visit("POST", "/api/auth/recover", valid, 400);
  } finally {
    testApp.close();
  }
});

test("Undo restores complete records for task, list and bulk deletion with ownership and expiry", async () => {
  const a = browser(),
    b = browser();
  for (const visit of [a, b]) await visit("POST", "/api/auth/signup", account(), 201);
  assert.equal((await a("GET", "/healthz")).ready, true);
  const list = (await a("POST", "/api/lists", { name: "Trip" }, 201)).changedId;
  const basePath = "/api/lists/" + list;
  const task = {
    label: "Pack",
    description: "Carry on",
    subtasks: [
      { label: "Jacket", done: true },
      { label: "Book", done: false },
    ],
  };
  for (const bad of [
    { description: "x".repeat(1501) },
    { subtasks: [{}] },
    { subtasks: Array(31).fill(task.subtasks[0]) },
  ]) {
    await a("POST", basePath + "/tasks", { ...task, ...bad }, 400);
  }
  const first = await a("POST", basePath + "/tasks", task, 201);
  const path = "/api/tasks/" + first.changedId;
  await a("POST", basePath + "/tasks", { label: "Tickets" }, 201);
  const initial = await a("PATCH", path, { done: true });
  const restore = async (path, body, method = "DELETE") => {
    const removed = await a(method, path, body);
    const undo = "/api/undo/" + removed.undo.id;
    await b("POST", undo, {}, 410);
    const restored = await a("POST", undo, {});
    assert.deepEqual(restored.lists, initial.lists);
    assert.equal(restored.undo, null);
    await a("POST", undo, {}, 410);
  };
  await restore(path, {});
  await restore("/api/tasks/clear", { ids: [first.changedId] }, "POST");
  await restore(basePath, {});
  const removed = await a("DELETE", path, {});
  await db.query("UPDATE deletions SET expires_at=now()-interval '1 second' WHERE id=$1", [
    removed.undo.id,
  ]);
  await a("POST", "/api/undo/" + removed.undo.id, {}, 410);
});

test("Walkthrough and English captions are public and video requests support seeking", async () => {
  const visit = browser();
  assert.match(await visit("GET", "/demo"), /<video/);
  const cc = await visit("GET", "/assets/devaro-tour.vtt");
  assert.match(cc, /^WEBVTT/);
  assert.match(cc, /Team Devaro/);
  const clip = await fetch(base + "/assets/devaro-tour.mp4", { headers: { Range: "bytes=0-63" } });
  assert.equal(clip.status, 206);
  assert.equal(clip.headers.get("content-type"), "video/mp4");
  assert.equal((await clip.arrayBuffer()).byteLength, 64);
});

test("Completing a series is atomic, retry-safe and preserves monthly anchors and reminder settings", async () => {
  const visit = browser();
  await visit("POST", "/api/auth/signup", account(), 201);
  const { changedId } = await visit("POST", "/api/lists", { name: "Bills" }, 201);
  const create = "/api/lists/" + changedId + "/tasks";
  const spec = {
    repeat: "monthly",
    reminder: { time: "09:30", daysBefore: 1, zone: "Africa/Lagos" },
  };
  const original = await visit(
    "POST",
    create,
    {
      label: "Pay rent",
      dueDate: "2027-01-31",
      priority: "high",
      description: "Save receipt",
      subtasks: [{ label: "Verify amount", done: true }],
      schedule: spec,
    },
    201,
  );
  const path = "/api/tasks/" + original.changedId;
  const headers = { "X-Mutation": randomUUID(), "X-Revision": String(original.revision) };
  const first = await visit("PATCH", path, { done: true }, 200, headers);
  const retry = await visit("PATCH", path, { done: true }, 200, headers);
  assert.deepEqual(first.lists, retry.lists);
  const [old, next] = first.lists[0].tasks;
  assert.equal(first.lists[0].openCount, 1);
  assert.equal(old.schedule, null);
  assert.equal(old.done, true);
  assert.equal(old.subtasks[0].done, true);
  assert.equal(next.done, false);
  assert.equal(next.dueDate, "2027-02-28");
  assert.equal(next.priority, "high");
  assert.equal(next.description, "Save receipt");
  assert.deepEqual(next.subtasks, [{ label: "Verify amount", done: false }]);
  assert.equal(next.schedule.reminder.at, "2027-02-27T08:30:00.000Z");
  await visit("PATCH", path, { done: false });
  const recompleted = await visit("PATCH", path, { done: true });
  assert.equal(recompleted.lists[0].tasks.length, 2);
  const second = "/api/tasks/" + next.id;
  await visit("PATCH", second, { label: "February rent", schedule: spec });
  const march = (await visit("PATCH", second, { done: true })).lists[0].tasks[2];
  assert.equal(march.dueDate, "2027-03-31");
  await visit("PATCH", "/api/tasks/" + march.id, { schedule: null });
  assert.equal(
    (await visit("PATCH", "/api/tasks/" + march.id, { done: true })).lists[0].tasks.length,
    3,
  );
});

test("Reminders persist across devices, edits and undo, and stay isolated by account", async () => {
  const a = browser(),
    phone = browser(),
    b = browser(),
    data = account();
  await a("POST", "/api/auth/signup", data, 201);
  await phone("POST", "/api/auth/login", data);
  await b("POST", "/api/auth/signup", account(), 201);
  const { changedId } = await a("POST", "/api/lists", { name: "Home" }, 201);
  const create = "/api/lists/" + changedId + "/tasks";
  const reminder = { time: "08:00", daysBefore: 0, zone: "America/New_York" };
  const schedule = { repeat: "weekly", reminder };
  const initial = await a(
    "POST",
    create,
    { label: "Water plants", dueDate: "2024-03-03", schedule },
    201,
  );
  const task = (state) => state.lists[0].tasks[0];
  assert.equal(task(initial).schedule.reminder.at, "2024-03-03T13:00:00.000Z");
  const path = "/api/tasks/" + initial.changedId;
  const alarm = path + "/reminder";
  await b("POST", alarm, { action: "dismiss" }, 404);
  await b("PATCH", path, { schedule: null }, 404);
  const snoozed = await a("POST", alarm, { action: "snooze" });
  const time = task(snoozed).schedule.reminder.snoozedUntil;
  assert.ok(Date.parse(time) > Date.now() + 550000);
  await a("POST", alarm, { action: "snooze" }, 400);
  assert.equal(task(await phone("GET", "/api/lists")).schedule.reminder.snoozedUntil, time);
  await phone("POST", alarm, { action: "dismiss" });
  const edited = await a("PATCH", path, { schedule, label: "Check plants" });
  assert.equal(task(edited).schedule.reminder.dismissed, true);
  const deleted = await a("DELETE", path, {});
  const restored = await a("POST", "/api/undo/" + deleted.undo.id, {});
  assert.deepEqual(restored.lists, edited.lists);
  const reset = await a("POST", alarm, { action: "restore" });
  assert.equal(task(reset).schedule.reminder.dismissed, undefined);
  await a("POST", alarm, { action: "dismiss" });
  const next = (await phone("PATCH", path, { done: true })).lists[0].tasks[1];
  assert.deepEqual(next.schedule.reminder, { ...reminder, at: "2024-03-10T12:00:00.000Z" });
  await a("POST", alarm, { action: "snooze" }, 400);
  const removed = await a("PATCH", "/api/tasks/" + next.id, { dueDate: null });
  assert.equal(removed.lists[0].tasks[1].schedule, null);
});

test("Invalid schedules never change saved tasks or accept client delivery state", async () => {
  const visit = browser();
  await visit("POST", "/api/auth/signup", account(), 201);
  const id = (await visit("POST", "/api/lists", { name: "Errands" }, 201)).changedId;
  const create = "/api/lists/" + id + "/tasks";
  const reminder = { time: "12:30", daysBefore: 2, zone: "Africa/Lagos" };
  await visit("POST", create, { label: "No date", schedule: { repeat: "daily" } }, 400);
  const saved = await visit("POST", create, { label: "Test", dueDate: "2030-01-01" }, 201);
  const path = "/api/tasks/" + saved.changedId;
  for (const schedule of [
    { repeat: "hourly" },
    [],
    { repeat: 3 },
    { reminder: { ...reminder, time: "27:01" } },
    { reminder: { ...reminder, daysBefore: -2 } },
    { reminder: { ...reminder, zone: "Not/AZone" } },
  ]) {
    await visit("PATCH", path, { schedule }, 400);
  }
  assert.deepEqual((await visit("GET", "/api/lists")).lists, saved.lists);
  const safe = await visit("PATCH", path, {
    schedule: { reminder: { ...reminder, at: "garbage", dismissed: true } },
  });
  assert.deepEqual(safe.lists[0].tasks[0].schedule.reminder, {
    ...reminder,
    at: "2029-12-30T11:30:00.000Z",
  });
});

async function deliveryAccount() {
  const visit = browser(),
    data = { ...account(), email: randomUUID() + "@example.test" };
  await visit("POST", "/api/auth/signup", data, 201);
  const { accountId } = await visit("GET", "/api/lists");
  const headers = { "X-Account": accountId };
  const settings = (method, path = "", body, expected = 200) =>
    visit(method, "/api/notifications" + path, body, expected, headers);
  const accountKey = webpush.generateVAPIDKeys();
  const subscription = {
    endpoint: "https://fcm.googleapis.com/fcm/send/" + randomUUID(),
    keys: { auth: randomBytes(16).toString("base64url"), p256dh: accountKey.publicKey },
  };
  return { visit, settings, data, accountId, subscription };
}

test("Push opt-in is session scoped, rejects unknown services and uses a persistent public key", async () => {
  const { visit, settings, subscription, accountId } = await deliveryAccount();
  const other = await deliveryAccount();
  const config = await settings("GET");
  assert.equal(config.publicKey, (await createDelivery(db, { mail: null })).publicKey);
  assert.equal(config.pushEnabled, false);
  assert.equal(config.privateKey, undefined);
  await visit("POST", "/api/notifications/push", subscription, 401, {
    "X-Account": other.accountId,
  });
  await settings(
    "POST",
    "/push",
    { ...subscription, endpoint: "https://example.org/something" },
    400,
  );
  await settings("POST", "/push", { ...subscription, keys: { auth: "bad" } }, 400);
  const enabled = await settings("POST", "/push", subscription);
  assert.equal(enabled.pushEnabled, true);
  assert.equal((await other.settings("GET")).pushEnabled, false);
  await other.settings("POST", "/push", subscription, 409);
  await settings("POST", "/push/test", {});
  assert.equal(alerts.at(-1)[1].kind, "test");
  await settings("DELETE", "/push", {});
  assert.equal((await settings("GET")).pushEnabled, false);
  await settings("POST", "/push", subscription);
  await visit("POST", "/api/auth/logout", {});
  assert.equal(
    (await db.query("SELECT 1 FROM reminder_channels WHERE user_id=$1", [accountId])).rowCount,
    0,
  );
});

test("Delivery verifies the signed-in address, honors snoozes and prevents duplicates across restarts", async () => {
  const { visit, settings, data, accountId, subscription } = await deliveryAccount();
  const create =
    "/api/lists/" + (await visit("POST", "/api/lists", { name: "Home" }, 201)).changedId + "/tasks";
  await settings("POST", "/push", subscription);
  await settings("POST", "/email/code", { email: "unrelated@example.test" });
  const verification = emails.at(-1);
  assert.equal(verification.to, data.email);
  const code = verification.text.match(/\b\d{8}\b/)[0];
  await settings("POST", "/email/verify", { code: "bad" }, 400);
  assert.equal((await settings("GET")).emailEnabled, false);
  await settings("POST", "/email/verify", { code });
  await settings("POST", "/email/verify", { code }, 400);
  const createTask = async (label) =>
    (
      await visit(
        "POST",
        create,
        {
          label,
          dueDate: "2025-01-01",
          schedule: { reminder: { time: "09:00", zone: "Africa/Lagos", daysBefore: 0 } },
        },
        201,
      )
    ).changedId;
  const at = async (id, minutes) =>
    db.query(
      `UPDATE tasks SET schedule=jsonb_set(schedule,'{reminder,at}',
    to_jsonb(date_trunc('milliseconds',now())+$2::int*interval '1 minute')) WHERE id=$1`,
      [id, minutes],
    );
  const id = await createTask("Prepare slides");
  const dismissed = await createTask("Dismissed"),
    completed = await createTask("Done"),
    snoozed = await createTask("Later"),
    removed = await createTask("Deleted");
  const path = (id) => "/api/tasks/" + id;
  for (const task of [id, dismissed, completed, snoozed, removed]) await at(task, -1);
  await visit("POST", path(dismissed) + "/reminder", { action: "dismiss" });
  await visit("PATCH", path(completed), { done: true });
  await visit("POST", path(snoozed) + "/reminder", { action: "snooze" });
  await visit("DELETE", path(removed), {});
  // Opt-in cannot send a backlog of previously overdue tasks.
  assert.equal(await deliverDue(db, delivery), 0);
  await db.query(
    "UPDATE reminder_channels SET enabled_at=now()-interval '5 minutes' WHERE user_id=$1",
    [accountId],
  );
  const count = alerts.length,
    mailCount = emails.length;
  await Promise.all([deliverDue(db, delivery), deliverDue(db, delivery)]);
  assert.equal(alerts.length, count + 1);
  assert.equal(emails.length, mailCount + 1);
  const [sub, payload, topic] = alerts.at(-1);
  assert.deepEqual(subscription, sub);
  assert.ok(!JSON.stringify(payload).includes("Prepare slides"));
  const request = webpush.generateRequestDetails(sub, JSON.stringify(payload), {
    vapidDetails: { ...webpush.generateVAPIDKeys(), subject: "https://devaro.example.org" },
    topic,
  });
  assert.equal(request.headers["Content-Encoding"], "aes128gcm");
  const activity = () => settings("GET", "/activity");
  const history = (await activity()).recent;
  assert.equal(history.length, 2);
  assert.ok(history.every((item) => item.status === "accepted" && item.label === "Prepare slides"));
  assert.ok(!JSON.stringify(history).includes(payload.receipt));
  assert.ok(!JSON.stringify(history).includes(subscription.endpoint));
  await visit("POST", "/api/notifications/push/confirm", { receipt: payload.receipt });
  const updated = (await activity()).recent;
  assert.equal(updated.find((item) => item.kind === "push").status, "confirmed");
  assert.equal(updated.find((item) => item.kind === "email").status, "accepted");
  const mail = emails.at(-1);
  assert.match(mail.text, /Prepare slides/);
  assert.equal(mail.to, data.email);
  const token = mail.text.split("/unsubscribe#")[1];
  assert.equal(await deliverDue(db, delivery), 0);
  await browser()("POST", "/api/notifications/unsubscribe", { token });
  assert.equal((await settings("GET")).emailEnabled, false);
  // A snoozed reminder is eligible again only after the new scheduled instant.
  await db.query(
    `UPDATE tasks SET schedule=jsonb_set(schedule,'{reminder,snoozedUntil}',to_jsonb(date_trunc('milliseconds',now())-interval '1 second')) WHERE id=$1`,
    [snoozed],
  );
  const transient = {
    ...delivery,
    push: async () => {
      throw Object.assign(new Error("simulated"), { statusCode: 503 });
    },
  };
  assert.equal(await deliverDue(db, transient), 1);
  const retried = (await activity()).recent.find((item) => item.label === "Later");
  assert.equal(retried.status, "retry");
  assert.ok(retried.retryAt);
  assert.equal(
    (await activity()).recent.some((item) => item.kind === "email"),
    false,
  );
  assert.equal(await deliverDue(db, delivery), 0);
  await db.query("UPDATE reminder_deliveries SET retry_at=now() WHERE task_id=$1", [snoozed]);
  assert.equal(await deliverDue(db, delivery), 1);
  assert.equal(emails.length, mailCount + 1);
  assert.equal(alerts.length, count + 2);
  const afterRetry = (await activity()).recent.find((item) => item.label === "Later");
  assert.equal(afterRetry.status, "accepted");
  assert.equal(afterRetry.attempts, 2);
  assert.equal(afterRetry.retryAt, null);
  await at(id, -2);
  const gone = {
    ...delivery,
    push: async () => {
      throw Object.assign(new Error("expired"), { statusCode: 410 });
    },
  };
  assert.equal(await deliverDue(db, gone), 1);
  assert.equal((await settings("GET")).pushEnabled, false);
});

test("Resend and SendGrid accept the correct reminder envelope without a real email", async () => {
  assert.equal(mailTransport({}), null);
  const envelope = {
    to: "owner@example.test",
    key: "id-123",
    subject: "Notification",
    text: "A reminder",
  };
  for (const key of ["RESEND_API_KEY", "SENDGRID_API_KEY"]) {
    let target;
    const post = async (url, options) => {
      target = { url, ...options, content: JSON.parse(options.body) };
      return { ok: true };
    };
    const transport = mailTransport({ [key]: "test", REMINDER_FROM: "team@example.test" }, post);
    await transport(envelope);
    assert.equal(target.method, "POST");
    if (key === "SENDGRID_API_KEY") {
      assert.equal(target.url, "https://api.sendgrid.com/v3/mail/send");
      assert.equal(target.content.personalizations[0].to[0].email, envelope.to);
      assert.equal(target.content.content[0].value, envelope.text);
    } else {
      assert.equal(target.url, "https://api.resend.com/emails");
      assert.equal(target.headers["Idempotency-Key"], envelope.key);
      assert.equal(target.content.to[0], envelope.to);
    }
  }
});

test("Calendar subscription updates across edits, dismissal and completion without disclosing account data", async () => {
  const { visit, settings, data, accountId } = await deliveryAccount();
  const { visit: other, settings: otherSettings, accountId: otherId } = await deliveryAccount();
  await browser()("GET", "/api/notifications/calendar", undefined, 401);
  await visit("POST", "/api/notifications/calendar", {}, 401, { "X-Account": otherId });
  assert.deepEqual(await settings("GET", "/calendar"), { subscription: null });
  await settings("POST", "/calendar", { titles: "yes" }, 400);
  const { subscription, path } = await settings("POST", "/calendar", {}, 201);
  assert.equal(subscription.titles, false);
  assert.match(path, /^\/calendar\/reminders\.ics\?key=[\w-]{43}$/);
  assert.deepEqual(await settings("GET", "/calendar"), { subscription });
  await settings("POST", "/calendar", {}, 409);
  await otherSettings("DELETE", "/calendar", { id: subscription.id }, 409);
  const {
    rows: [saved],
  } = await db.query("SELECT * FROM calendar_subscriptions WHERE user_id=$1", [accountId]);
  assert.ok(!JSON.stringify(saved).includes(path.split("=")[1]));
  const read = async () => browser()("GET", path);
  assert.doesNotMatch(await read(), /BEGIN:VEVENT/);
  const create = async (client) => {
    const list = (await client("POST", "/api/lists", { name: "Personal" }, 201)).changedId;
    const task = await client(
      "POST",
      "/api/lists/" + list + "/tasks",
      {
        label: "Team call",
        description: "Hidden agenda",
        dueDate: "2090-02-04",
        schedule: { reminder: { time: "09:00", zone: "Africa/Lagos", daysBefore: 0 } },
      },
      201,
    );
    return "/api/tasks/" + task.changedId;
  };
  await create(other);
  const task = await create(visit);
  const response = await fetch(base + path);
  assert.match(response.headers.get("Content-Type"), /^text\/calendar/);
  assert.match(response.headers.get("Cache-Control"), /no-store/);
  const etag = response.headers.get("etag");
  const text = await response.text();
  assert.equal(text.match(/BEGIN:VEVENT/g).length, 1);
  assert.match(text, /SUMMARY:Devaro reminder/);
  assert.match(text, /DTSTART:20900204T080000Z/);
  assert.doesNotMatch(text, /Personal|Team call|Hidden agenda/);
  for (const value of [data.email, accountId, subscription.id, task.split("/").at(-1)])
    assert.ok(!text.includes(value));
  const conditional = () =>
    fetch(base + path, { headers: { "If-None-Match": etag, "Cache-Control": "max-age=0" } });
  assert.equal((await conditional()).status, 304);
  await visit("PATCH", task, { dueDate: "2090-02-05" });
  const changed = await conditional();
  assert.equal(changed.status, 200);
  const edited = await changed.text();
  assert.match(edited, /DTSTART:20900205T080000Z/);
  assert.equal(edited.match(/UID:.+/)[0], text.match(/UID:.+/)[0]);
  await visit("POST", task + "/reminder", { action: "dismiss" });
  assert.doesNotMatch(await read(), /BEGIN:VEVENT/);
  await visit("POST", task + "/reminder", { action: "restore" });
  assert.match(await read(), /BEGIN:VEVENT/);
  await visit("PATCH", task, { done: true });
  assert.doesNotMatch(await read(), /BEGIN:VEVENT/);
  await settings("DELETE", "/calendar", { id: subscription.id });
  assert.equal((await conditional()).status, 404);
  await browser()("GET", "/calendar/reminders.ics", undefined, 404);
});

test("Calendar titles require fresh consent and a lost or reset link cannot regain access", async () => {
  const visit = browser(),
    data = account();
  const { recoveryCode } = await visit("POST", "/api/auth/signup", data, 201);
  const { accountId } = await visit("GET", "/api/lists");
  const manage = (method, body, status = 200) =>
    visit(method, "/api/notifications/calendar", body, status, { "X-Account": accountId });
  const old = await manage("POST", {}, 201);
  await manage("DELETE", { id: old.subscription.id });
  const link = await manage("POST", { titles: true }, 201);
  await manage("DELETE", { id: old.subscription.id }, 409);
  assert.notEqual(link.path, old.path);
  await browser()("GET", old.path, undefined, 404);
  const list = (await visit("POST", "/api/lists", { name: "Work" }, 201)).changedId;
  const task = await visit(
    "POST",
    "/api/lists/" + list + "/tasks",
    {
      label: "Private task",
      description: "Internal notes",
      dueDate: "2091-05-16",
      schedule: { repeat: "weekly", reminder: { time: "14:00", zone: "UTC", daysBefore: 0 } },
    },
    201,
  );
  const read = () => browser()("GET", link.path);
  const initial = await read();
  assert.match(initial, /SUMMARY:Private task/);
  assert.doesNotMatch(initial, /Internal notes|RRULE/);
  const next = await visit("PATCH", "/api/tasks/" + task.changedId, { done: true });
  const updated = await read();
  assert.match(updated, /DTSTART:20910523T140000Z/);
  assert.doesNotMatch(updated, /DTSTART:20910516/);
  const open = next.lists[0].tasks.find((t) => !t.done);
  await visit("DELETE", "/api/tasks/" + open.id, {});
  assert.doesNotMatch(await read(), /BEGIN:VEVENT/);
  await visit("POST", "/api/auth/logout", {});
  assert.match(await read(), /BEGIN:VCALENDAR/);
  await visit("POST", "/api/auth/recover", {
    email: data.email,
    code: recoveryCode,
    password: randomUUID(),
  });
  await browser()("GET", link.path, undefined, 404);
  assert.deepEqual(await manage("GET"), { subscription: null });
});

test("Only the signed-in browser can confirm its latest push test, once", async () => {
  const { visit, data, accountId, settings, subscription } = await deliveryAccount();
  const sibling = browser();
  await sibling("POST", "/api/auth/login", data);
  const path = "/api/notifications/push/confirm";
  const history = () => settings("GET", "/activity");
  await settings("POST", "/push", subscription);
  await settings("POST", "/push/test", {});
  const stale = alerts.at(-1)[1].receipt;
  await settings("POST", "/push/test", {});
  const { receipt } = alerts.at(-1)[1];
  assert.notEqual(receipt, stale);
  await browser()("POST", path, { receipt }, 401);
  await sibling("POST", path, { receipt }, 404);
  await visit("POST", path, { receipt: stale }, 404);
  await visit("POST", path, { receipt: "invalid" }, 400);
  await visit("GET", "/api/notifications/activity", undefined, 401);
  const other = await sibling("GET", "/api/notifications/activity", undefined, 200, {
    "X-Account": accountId,
  });
  assert.deepEqual(other, { test: null, recent: [] });
  const state = await history();
  assert.equal(state.test.accepted, true);
  assert.ok(!JSON.stringify(state).includes(receipt));
  assert.equal(state.test.confirmedAt, null);
  await visit("POST", path, { receipt });
  const after = (await history()).test.confirmedAt;
  assert.ok(after);
  await visit("POST", path, { receipt });
  assert.equal((await history()).test.confirmedAt, after);
  await db.query(
    "UPDATE push_tests SET requested_at=now()-interval '49 hours' WHERE receipt_id=$1",
    [receipt],
  );
  assert.equal((await history()).test, null);
  await visit("POST", path, { receipt }, 404);
  await settings("DELETE", "/push", {});
  assert.equal(
    (await db.query("SELECT 1 FROM push_tests WHERE receipt_id=$1", [receipt])).rowCount,
    0,
  );
});

test("Late browser confirmation prevents duplicate retries and history reflects cancelled or failed attempts", async () => {
  const { visit, settings, subscription, accountId } = await deliveryAccount();
  await settings("POST", "/push", subscription);
  const { changedId } = await visit("POST", "/api/lists", { name: "Inbox" }, 201);
  const create = async (label) => {
    const task = await visit(
      "POST",
      "/api/lists/" + changedId + "/tasks",
      {
        label,
        dueDate: "2023-01-01",
        schedule: { reminder: { time: "11:00", zone: "UTC", daysBefore: 0 } },
      },
      201,
    );
    await db.query(
      `UPDATE tasks SET schedule=jsonb_set(schedule,'{reminder,at}',
      to_jsonb(date_trunc('milliseconds',now())-interval '1 minute')) WHERE id=$1`,
      [task.changedId],
    );
    return task.changedId;
  };
  await db.query(
    "UPDATE reminder_channels SET enabled_at=now()-interval '3 minutes' WHERE user_id=$1",
    [accountId],
  );
  const first = await create("Received despite timeout");
  const second = await create("Dismissed after failure");
  await create("Permanent rejection");
  const missed = [];
  const interrupted = {
    ...delivery,
    push: async (_device, payload) => {
      missed.push(payload.receipt);
      throw Object.assign(new Error("Transport unavailable"), { statusCode: 503 });
    },
  };
  const firstTwo = await deliverDue(db, interrupted, 2);
  assert.equal(firstTwo, 2);
  await visit("POST", "/api/notifications/push/confirm", { receipt: missed[0] });
  await visit("POST", "/api/tasks/" + second + "/reminder", { action: "dismiss" });
  await db.query(
    "UPDATE reminder_deliveries SET retry_at=now() WHERE task_id=$1 AND retry_at IS NOT NULL",
    [first],
  );
  assert.equal(
    await deliverDue(db, {
      ...delivery,
      push: async () => {
        throw Object.assign(new Error("rejected"), { statusCode: 400 });
      },
    }),
    1,
  );
  const { recent } = await settings("GET", "/activity");
  assert.deepEqual(Object.fromEntries(recent.map((row) => [row.label, row.status])), {
    "Received despite timeout": "confirmed",
    "Dismissed after failure": "stopped",
    "Permanent rejection": "failed",
  });
  assert.equal(recent.find((row) => row.status === "confirmed").retryAt, null);
});

async function identityServer(t, identity) {
  const host = createApp(db, { identity }).listen(0, "127.0.0.1");
  await once(host, "listening");
  t.after(() => new Promise((resolve) => host.close(resolve)));
  return () => browser("http://127.0.0.1:" + host.address().port);
}

test("Google sign-up verifies the provider, binds its id and rejects a replay", async (t) => {
  const data = account(),
    id = randomUUID(),
    access = randomUUID();
  const open = await identityServer(t, { google: async () => ({ email: data.email, id }) });
  const first = open(),
    next = open();
  const body = { access, email: "spoof@example.com", userId: randomUUID() };
  const created = await first("POST", "/api/auth/google", body, 201);
  assert.equal(created.email, data.email);
  assert.ok(created.recoveryCode);
  await first("POST", "/api/lists", { name: "Mine" }, 201);
  await next("POST", "/api/auth/google", body, 401);
  await next("GET", "/api/lists", undefined, 401);
  await next("POST", "/api/auth/google", { access: randomUUID() });
  assert.equal((await next("GET", "/api/lists")).lists[0].name, "Mine");
});
test("Google cannot claim an existing local account with a matching email", async (t) => {
  const data = account(),
    id = randomUUID(),
    access = randomUUID();
  const open = await identityServer(t, { google: async () => ({ email: data.email, id }) });
  const local = open(),
    other = open();
  await local("POST", "/api/auth/signup", data, 201);
  await local("POST", "/api/lists", { name: "Existing list" }, 201);
  assert.equal((await other("POST", "/api/auth/google/preview", { access })).link, true);
  await other("POST", "/api/auth/google", { access }, 401);
  await other("POST", "/api/auth/google", { access, password: randomUUID() }, 401);
  await other("GET", "/api/lists", undefined, 401);
  await other("POST", "/api/auth/google", { access, password: data.password });
  assert.equal((await other("GET", "/api/lists")).lists[0].name, "Existing list");
  await open()("POST", "/api/auth/google", { access: randomUUID() });
});
test("Failed recovery delivery permits retry and never leaves an active reset request", async (t) => {
  const data = account();
  let attempts = 0;
  const open = await identityServer(t, {
    sendLink: async () => {
      if (++attempts === 1) throw Error("temporary provider outage");
    },
    verify: async () => ({ email: data.email, sentAt: new Date() }),
  });
  const local = open();
  await local("POST", "/api/auth/signup", data, 201);
  assert.match(await local("GET", "/login?forgot=1"), /id="forgot"/);
  const request = { email: data.email };
  const failure = await open()("POST", "/api/auth/send-link", request, 503);
  assert.match(failure.error, /reset email/);
  await open()("POST", "/api/auth/verify-link", { type: "signup", token: randomUUID() }, 400);
  await open()("POST", "/api/auth/send-link", request, 202);
  assert.equal(attempts, 2);
  await open()("POST", "/api/auth/verify-link", { type: "signup", token: randomUUID() });
});
test("Email reset proofs expire, cannot be replayed and preserve lists while revoking sessions", async (t) => {
  const data = account(),
    delivered = [];
  const open = await identityServer(t, {
    sendLink: async (email) => delivered.push(email),
    verify: async () => ({ email: data.email, sentAt: new Date() }),
  });
  const old = open(),
    next = open();
  await old("POST", "/api/auth/signup", data, 201);
  await old("POST", "/api/lists", { name: "Keep this" }, 201);
  const ask = (email) => next("POST", "/api/auth/send-link", { email }, 202);
  const verify = (status) =>
    next("POST", "/api/auth/verify-link", { token: randomUUID(), type: "recovery" }, status);
  await verify(400);
  const unknown = await ask(account().email);
  assert.deepEqual(await ask(data.email), unknown);
  await ask(data.email);
  assert.deepEqual(delivered, [data.email]);
  await db.query("UPDATE users SET reset_requested_at=now()-interval '16 minutes' WHERE email=$1", [
    data.email,
  ]);
  await verify(400);
  await ask(data.email);
  const proof = await verify(200);
  assert.equal(proof.email, data.email);
  await verify(400);
  const reset = { ...proof, password: randomUUID() };
  await next("POST", "/api/auth/recover", reset);
  await old("GET", "/api/lists", undefined, 401);
  await old("POST", "/api/auth/recover", reset, 400);
  await old("POST", "/api/auth/login", data, 401);
  await old("POST", "/api/auth/login", reset);
  assert.equal((await next("GET", "/api/lists")).lists[0].name, "Keep this");
});

test("Planner entries and task stars follow the account and reject cross-account writes", async () => {
  const me = browser(),
    elsewhere = browser(),
    other = browser(),
    user = account();
  await me("POST", "/api/auth/signup", user, 201);
  await elsewhere("POST", "/api/auth/login", user);
  await other("POST", "/api/auth/signup", account(), 201);
  await browser()("POST", "/api/planner", { kind: "note", title: "private" }, 401);
  const day = "2028-02-29";
  const event = { kind: "event", title: "Review", day, start: "09:00", end: "10:00" };
  await me("POST", "/api/planner", { ...event, end: "08:00" }, 400);
  await me("POST", "/api/planner", { ...event, day: "2027-02-29" }, 400);
  for (const entry of [
    event,
    { kind: "habit", title: "Walk" },
    { kind: "note", title: "Read notes" },
  ]) {
    const { changedId } = await me("POST", "/api/planner", entry, 201);
    const path = "/api/planner/" + changedId;
    await other("DELETE", path, {}, 404);
    await other("PATCH", path, entry, 404);
    await other("POST", path + "/check", { day, checked: true }, 404);
    if (entry.kind === "habit") {
      for (let i = 0; i < 2; i++) await me("POST", path + "/check", { day, checked: true });
      assert.deepEqual((await elsewhere("GET", "/api/lists")).planner[0].checks, [day]);
    }
    await me("PATCH", path, { ...entry, title: "New title" });
    assert.equal((await elsewhere("GET", "/api/lists")).planner[0].title, "New title");
    assert.deepEqual((await other("GET", "/api/lists")).planner, []);
    await me("DELETE", path, {});
  }
  const list = await me("POST", "/api/lists", { name: "Ideas" }, 201);
  const task = await me("POST", "/api/lists/" + list.changedId + "/tasks", { label: "Pin" }, 201);
  await other("PATCH", "/api/tasks/" + task.changedId, { starred: true }, 404);
  await me("PATCH", "/api/tasks/" + task.changedId, { starred: true });
  assert.equal((await elsewhere("GET", "/api/lists")).lists[0].tasks[0].starred, true);
});

test("Studio onboarding, plan approval, focus and completion persist across devices and stay private", async () => {
  const first = browser(),
    second = browser(),
    other = browser(),
    user = account(),
    day = "2027-04-12";
  await first("POST", "/api/auth/signup", user, 201);
  await second("POST", "/api/auth/login", user);
  await other("POST", "/api/auth/signup", account(), 201);
  const setup = { name: "Studio", label: "Write outline", day, estimate: 25 };
  await first("POST", "/api/get-started", { ...setup, estimate: 0 }, 400);
  assert.equal((await first("GET", "/api/lists")).lists.length, 0);
  const start = await first("POST", "/api/get-started", setup, 201);
  const id = start.changedId,
    path = "/api/tasks/" + id;
  assert.equal(start.lists[0].tasks[0].starred, true);
  await first("POST", "/api/get-started", setup, 409);
  await first("PATCH", path, { estimate: 25.2 }, 400);
  const busy = { title: "Class", day, start: "10:00", end: "11:00", kind: "event" };
  const event = await first("POST", "/api/planner", busy, 201);
  const slot = { id, start: "09:00", end: "09:25" };
  const put = (who, blocks, status = 200, headers) =>
    who("POST", "/api/day-plan", { day, blocks }, status, headers);
  await put(first, [slot], 409, { "X-Revision": String(start.revision) });
  await put(other, [slot], 409);
  await put(first, [slot, slot], 400);
  await put(first, [{ ...slot, end: "09:26" }], 409);
  await put(first, [{ ...slot, start: "09:50", end: "10:15" }], 400);
  assert.equal((await second("GET", "/api/lists")).lists[0].tasks[0].block, null);
  const header = { "X-Revision": String(event.revision), "X-Mutation": randomUUID() };
  const saved = await put(first, [slot], 200, header);
  assert.equal((await put(first, [slot], 200, header)).revision, saved.revision);
  await first("POST", "/api/planner", { ...busy, start: "09:20" }, 400);
  await first("PATCH", "/api/planner/" + event.changedId, { ...busy, start: "09:20" }, 400);
  await put(first, [{ ...slot, id: randomUUID() }], 409);
  const reloaded = await second("GET", "/api/lists");
  assert.deepEqual(reloaded.lists[0].tasks[0].block, { day, start: "09:00", end: "09:25" });
  assert.equal(reloaded.planner.length, 1);
  const timer = { mode: "focus", focus: 25, rest: 5, taskId: id, left: 1300000, running: true };
  await other("POST", "/api/focus", timer, 404);
  await first("POST", "/api/focus", { ...timer, left: 9999999 }, 400);
  await first("POST", "/api/focus", timer);
  const live = await second("GET", "/api/lists");
  assert.equal(live.focus.taskId, id);
  assert.ok(live.focus.until > live.serverNow);
  assert.equal((await other("GET", "/api/lists")).focus, null);
  await second("POST", "/api/focus", { ...timer, running: false, left: 60000 });
  assert.equal((await first("GET", "/api/lists")).focus.left, 60000);
  const finished = await first("PATCH", path, { done: true });
  assert.equal(finished.focus.taskId, null);
  assert.equal(finished.focus.until, 0);
  assert.equal(finished.lists[0].tasks[0].block, null);
  await put(first, [slot], 409);
  await first("PATCH", path, { done: false });
  await put(first, [slot]);
  const moved = await first("PATCH", path, { estimate: 45 });
  assert.equal(moved.lists[0].tasks[0].block, null);
  assert.equal(moved.lists[0].tasks[0].dueDate, day);
});

test("Studio 3 goals, capture, replanning and personal settings are atomic and private", async () => {
  const a = browser(),
    b = browser(),
    c = browser(),
    user = account(),
    day = "2028-05-11";
  await a("POST", "/api/auth/signup", user, 201);
  await b("POST", "/api/auth/signup", account(), 201);
  await c("POST", "/api/auth/login", user);
  const goal = {
    name: "First race",
    day,
    steps: [
      { label: "Short run", day },
      { label: "Race", day },
    ],
  };
  await a(
    "POST",
    "/api/goals",
    { ...goal, steps: [{ label: "Past deadline", day: "2028-05-12" }] },
    400,
  );
  const created = await a("POST", "/api/goals", goal, 201);
  assert.equal(created.lists.length, 1);
  const listId = created.changedId;
  assert.equal(created.lists[0].goalDate, day);
  assert.equal(created.lists[0].openCount, 2);
  await b("PATCH", "/api/goals/" + listId, { day: null }, 404);
  const task = {
    listId,
    label: "Training",
    priority: "high",
    estimate: 60,
    dueDate: day,
    schedule: { reminder: { daysBefore: 0, time: "10:00", zone: "Africa/Lagos" } },
    block: { day, start: "08:00", end: "09:00" },
  };
  await b("POST", "/api/capture", task, 404);
  const createdTask = await a("POST", "/api/capture", task, 201);
  assert.equal(createdTask.lists[0].tasks[2].schedule.reminder.at, "2028-05-11T09:00:00.000Z");
  await a("POST", "/api/capture", task, 400);
  await a(
    "POST",
    "/api/planner",
    { title: "Meeting", day, kind: "event", start: "11:00", end: "12:00" },
    201,
  );
  const block = { id: createdTask.changedId, day, start: "11:30", end: "12:30" };
  await a("POST", "/api/reschedule", { blocks: [block] }, 400);
  const next = { ...block, start: "12:00", end: "13:00" };
  await b("POST", "/api/reschedule", { blocks: [next] }, 404);
  await a("POST", "/api/reschedule", { blocks: [next, { ...block, id: randomUUID() }] }, 404);
  const state = await c("GET", "/api/lists");
  assert.equal(state.lists[0].tasks.length, 3);
  assert.equal(state.lists[0].tasks[2].block.start, "08:00");
  await a("POST", "/api/reschedule", { blocks: [next] });
  const layout = {
    order: [
      "timer",
      "weather",
      "notes",
      "habits",
      "mini-calendar",
      "overview-tasks",
      "agenda",
      "player",
      "deadlines",
    ],
    hidden: ["notes"],
    palette: "forest",
    scene: "waves",
  };
  await a("POST", "/api/layout", { ...layout, hidden: ["fake"] }, 400);
  await a("POST", "/api/layout", layout);
  const review = { day, period: "evening", note: "Felt great" };
  await a("POST", "/api/review", review);
  await a("POST", "/api/review", review);
  const mine = await c("GET", "/api/lists");
  assert.equal(mine.lists[0].tasks[2].block.start, "12:00");
  assert.deepEqual(mine.layout, layout);
  assert.deepEqual(mine.reviews, [review]);
  assert.deepEqual((await a("POST", "/api/review", { ...review, note: "" })).reviews, []);
  const other = await b("GET", "/api/lists");
  assert.equal(other.layout, null);
  assert.equal(other.reviews, null);
  assert.deepEqual(other.lists, []);
  const unlinked = await a("PATCH", "/api/goals/" + listId, { day: null });
  assert.equal(unlinked.lists[0].goalDate, null);
  assert.equal(unlinked.lists[0].openCount, 3);
});
test("Studio 3 counts elapsed focus once, excluding breaks", async () => {
  const a = browser();
  await a("POST", "/api/auth/signup", account(), 201);
  const timer = { focus: 25, rest: 5, taskId: null, left: 1500000, mode: "focus", running: true };
  const start = await a("POST", "/api/focus", timer);
  const stop = await a("POST", "/api/focus", { ...timer, running: false });
  assert.equal(stop.focusLog.length, 1);
  assert.equal(stop.focusLog[0][0], start.focus.until - start.focus.left);
  const rest = await a("POST", "/api/focus", { ...timer, mode: "rest", left: 300000 });
  assert.deepEqual(rest.focusLog, stop.focusLog);
  const restart = await a("POST", "/api/focus", timer);
  assert.deepEqual(restart.focusLog, stop.focusLog);
});

test("One-use board codes, membership, assignments, stale edits, removal and revocation", async () => {
  const owner = browser(),
    friend = browser(),
    stranger = browser();
  await owner("GET", "/api/boards", undefined, 401);
  for (const who of [owner, friend, stranger])
    await who("POST", "/api/auth/signup", account(), 201);
  const { board } = await owner("POST", "/api/boards", { name: "Launch", alias: "Founder" }, 201);
  const path = "/api/boards/" + board.id;
  const add = { version: 1, action: "add", label: "Plan" };
  await friend("POST", path, add, 404);
  const invited = await owner("POST", path, { version: 1, action: "invite" });
  assert.equal(invited.code.length, 32);
  assert.equal(JSON.stringify(await owner("GET", "/api/boards")).includes(invited.code), false);
  const join = { code: invited.code, alias: "Designer" };
  const joined = await friend("POST", "/api/boards/join", join);
  assert.equal(joined.board.members.length, 2);
  await stranger("POST", "/api/boards/join", join, 404);
  await friend("POST", path, { action: "invite", version: 3 }, 404);
  await friend("POST", path, { ...add, version: 3, assignee: randomUUID() }, 404);
  const added = await friend("POST", path, {
    ...add,
    version: 3,
    assignee: joined.board.members[1].id,
    dueDate: "2027-01-10",
  });
  const card = added.board.cards[0].id;
  await owner("POST", path, { action: "toggle", version: 3, card }, 409);
  const done = await owner("POST", path, { action: "toggle", version: 4, card });
  assert.equal(done.board.cards[0].done, true);
  assert.deepEqual((await stranger("GET", "/api/boards")).boards, []);
  assert.deepEqual((await friend("GET", "/api/lists")).lists, []);
  const removed = await owner("POST", path, {
    action: "remove",
    member: joined.board.members[1].id,
    version: 5,
  });
  assert.equal(removed.board.cards[0].assignee, null);
  await friend("POST", path, { action: "erase", version: 6, card }, 404);
  const next = await owner("POST", path, { action: "invite", version: 6 });
  await owner("POST", path, { action: "revoke", version: 7 });
  await friend("POST", "/api/boards/join", { code: next.code, alias: "Friend" }, 404);
  await owner("POST", path, { action: "delete", version: 8 });
  assert.deepEqual((await owner("GET", "/api/boards")).boards, []);
});
test("Imported busy times block scheduling and sync cannot replace personal or other users' events", async () => {
  const me = browser(),
    other = browser();
  for (const who of [me, other]) await who("POST", "/api/auth/signup", account(), 201);
  const day = "2027-05-20",
    busy = { title: "Busy", day, start: "09:00", end: "10:00" };
  const created = await me(
    "POST",
    "/api/get-started",
    { name: "Test", label: "Schedule", day },
    201,
  );
  const id = created.changedId;
  await me("POST", "/api/planner", { ...busy, title: "My event", kind: "event" }, 201);
  const result = await me("POST", "/api/calendar/sync", { events: [busy] });
  const imported = result.planner.find((e) => e.imported);
  assert.equal(imported.start, "09:00");
  await me("DELETE", "/api/planner/" + imported.id, {}, 404);
  await me("POST", "/api/day-plan", { day, blocks: [{ id, start: "09:00", end: "09:25" }] }, 400);
  await me("POST", "/api/day-plan", { day, blocks: [{ id, start: "11:00", end: "11:25" }] });
  await me("POST", "/api/calendar/sync", { events: [{ ...busy, end: "12:00" }] }, 400);
  assert.deepEqual((await other("GET", "/api/lists")).planner, []);
  const cleared = await me("POST", "/api/calendar/sync", { events: [] });
  assert.equal(cleared.planner.length, 1);
  assert.equal(cleared.planner[0].title, "My event");
  await me("POST", "/api/calendar/read", { url: "https://example.com/my.ics" }, 400);
});
test("sessions, enrollment, login and recovery require independent single-use second factors", async () => {
  const prior = process.env.STUDIO_TOTP_KEY;
  process.env.STUDIO_TOTP_KEY = randomBytes(32).toString("hex");
  try {
    const { TOTP } = await import("otpauth");
    const a = browser(),
      b = browser(),
      c = browser(),
      u = account();
    const { recoveryCode } = await a("POST", "/api/auth/signup", u, 201);
    await b("POST", "/api/auth/login", u);
    const { accountId } = await a("GET", "/api/lists");
    const h = { "X-Account": accountId };
    const sec = (client, body, expected = 200) =>
      client(body ? "POST" : "GET", "/api/auth/security", body, expected, h);
    await sec(c, undefined, 401);
    const status = await sec(a);
    assert.equal(status.sessions.length, 2);
    await sec(a, { action: "revoke", id: status.sessions.find((s) => !s.current).id });
    await b("GET", "/api/lists", undefined, 401);
    await b("POST", "/api/auth/login", u);
    await sec(a, { action: "prepare", proof: "wrong" }, 403);
    const { secret, setup, qr } = await sec(a, { action: "prepare", proof: u.password });
    assert.match(qr, /^data:image\/png/);
    const otp = new TOTP({ secret }).generate();
    await sec(b, { action: "enable", setup, otp }, 400);
    const { codes } = await sec(a, { action: "enable", setup, otp });
    const stored = (await db.query("select studio_security from users where id=$1", [accountId]))
      .rows[0];
    assert.ok(
      !JSON.stringify(stored).includes(secret) && !JSON.stringify(stored).includes(codes[0]),
    );
    assert.equal((await sec(a)).remaining, 8);
    await b("GET", "/api/lists", undefined, 401);
    await b("POST", "/api/auth/login", u, 428);
    await b("POST", "/api/auth/login", { ...u, otp }, 428);
    await b("POST", "/api/auth/login", { ...u, otp: codes[0] });
    await c("POST", "/api/auth/login", { ...u, otp: codes[0] }, 428);
    const change = { email: u.email, code: recoveryCode, password: randomUUID() };
    await c("POST", "/api/auth/recover", change, 428);
    await c("POST", "/api/auth/recover", { ...change, otp: codes[1] });
    assert.equal((await sec(c)).remaining, 6);
    await sec(c, { action: "disable", otp: codes[2] });
    assert.equal((await sec(c)).enabled, false);
    await b("POST", "/api/auth/login", { email: u.email, password: change.password });
  } finally {
    if (prior) process.env.STUDIO_TOTP_KEY = prior;
    else delete process.env.STUDIO_TOTP_KEY;
  }
});
test("An existing Google account must also satisfy two-step sign-in", async (t) => {
  const prior = process.env.STUDIO_TOTP_KEY;
  process.env.STUDIO_TOTP_KEY = randomBytes(32).toString("hex");
  try {
    const u = account(),
      id = randomUUID(),
      google = await identityServer(t, { google: async () => ({ email: u.email, id }) });
    const a = google(),
      b = google();
    const { recoveryCode } = await a("POST", "/api/auth/google", { access: randomUUID() }, 201);
    const { accountId } = await a("GET", "/api/lists");
    const sec = (body) => a("POST", "/api/auth/security", body, 200, { "X-Account": accountId });
    const { secret, setup } = await sec({ action: "prepare", proof: recoveryCode });
    const { TOTP } = await import("otpauth");
    await sec({ action: "enable", setup, otp: new TOTP({ secret }).generate() });
    const access = randomUUID();
    await b("POST", "/api/auth/google", { access }, 428);
    await b("GET", "/api/lists", undefined, 401);
    await b("POST", "/api/auth/google", {
      access,
      otp: new TOTP({ secret }).generate({ timestamp: Date.now() + 30000 }),
    });
    await b("GET", "/api/lists");
  } finally {
    if (prior) process.env.STUDIO_TOTP_KEY = prior;
    else delete process.env.STUDIO_TOTP_KEY;
  }
});
test("Studio 6 shares stages, enforces private reservations and safely rolls back a rescue", async () => {
  const a = browser(),
    b = browser(),
    day = "2030-01-02";
  for (const client of [a, b]) await client("POST", "/api/auth/signup", account(), 201);
  const list = (await a("POST", "/api/lists", { name: "Studio" }, 201)).changedId;
  const create = async (label, estimate) =>
    (await a("POST", "/api/lists/" + list + "/tasks", { label, estimate }, 201)).changedId;
  const id = await create("Report", 60),
    short = await create("Call", 15);
  const update = await a("PATCH", "/api/tasks/" + id, { stage: "doing", quadrant: "plan" });
  assert.equal(update.lists[0].tasks.find((t) => t.id === id).stage, "doing");
  await a("PATCH", "/api/tasks/" + id, { stage: "fake" }, 400);
  await b("PATCH", "/api/tasks/" + id, { stage: "review" }, 404);
  await a(
    "POST",
    "/api/planner",
    { kind: "event", title: "Meeting", day, start: "10:00", end: "11:00" },
    201,
  );
  const first = { id, day, start: "09:00", end: "10:00" };
  const split = { id, day, start: "11:00", breakAt: "11:30", resume: "11:40", end: "12:10" };
  const call = { id: short, day, start: "09:20", end: "09:35" };
  const post = (path, body, status = 200, client = a) =>
    client("POST", "/api/studio/" + path, body, status);
  await post("week", { moves: [first] }, 409, b);
  await post("week", { moves: [first] });
  await post("week", { moves: [call] }, 409);
  await post("rescue", { moves: [split, { ...call, start: "10:15", end: "10:30" }] }, 409);
  const get = async () => (await a("GET", "/api/lists")).lists[0].tasks.find((t) => t.id === id);
  assert.equal((await get()).block.start, "09:00");
  const saved = await post("rescue", { moves: [split, call] });
  assert.equal((await get()).block.resume, "11:40");
  const undoId = saved.extras.rescue.id;
  await post("undo", { undoId }, 409, b);
  await post("undo", { undoId });
  assert.equal((await get()).block.start, "09:00");
  await post("undo", { undoId }, 409);
  const second = await post("rescue", { moves: [split] });
  await post("week", { moves: [first] });
  await post("undo", { undoId: second.extras.rescue.id }, 409);
  assert.equal((await get()).block.start, "09:00");
  await a("PATCH", "/api/tasks/" + id, { done: true });
  assert.equal((await get()).stage, null);
});
test("Studio 6 goal progress, check-ins, mode and focus notes are account scoped", async () => {
  const a = browser(),
    b = browser();
  for (const client of [a, b]) await client("POST", "/api/auth/signup", account(), 201);
  const post = (path, body, status = 200, client = a) =>
    client("POST", "/api/studio/" + path, body, status);
  await post("mode", { mode: "constructor" }, 400);
  await post("mode", { mode: "student" });
  const goal = {
    action: "save",
    category: "Education",
    name: "Read",
    target: 10,
    value: 1,
    due: "2029-03-08",
    unit: "books",
    milestones: ["First book"],
  };
  await post("life", { ...goal, value: 11 }, 400);
  const saved = await post("life", goal);
  const id = saved.extras.goals[0].id;
  await post("life", { id, action: "progress", value: 2 }, 409, b);
  await post("life", { id, action: "progress", value: 2 });
  await post("life", { id, action: "milestone", index: 0, done: true });
  await post("resume", { taskId: randomUUID(), note: "Test" }, 409);
  const logged = await post("resume", { note: "Read chapter three" });
  assert.equal(logged.extras.journal[0].note, "Read chapter three");
  assert.equal(logged.extras.mode, "student");
  assert.equal(logged.extras.goals[0].value, 2);
  assert.equal(logged.extras.goals[0].history.length, 2);
  assert.equal(logged.extras.goals[0].milestones[0].done, true);
  assert.equal((await b("GET", "/api/lists")).extras, null);
  await post("resume", { remove: logged.extras.journal[0].id });
  const cleared = await post("life", { id, action: "delete" });
  assert.deepEqual(cleared.extras.goals, []);
  assert.deepEqual(cleared.extras.journal, []);
});

test("Planner stores original event instants privately, rejects DST gaps and cleans up deleted events", async () => {
  const me = browser(),
    other = browser();
  for (const client of [me, other]) await client("POST", "/api/auth/signup", account(), 201);
  const event = {
    kind: "event",
    title: "Flight",
    day: "2026-12-31",
    start: "00:10",
    end: "01:30",
    zone: "Africa/Lagos",
  };
  const created = await me("POST", "/api/planner", event, 201);
  assert.equal(created.planner[0].startAt, "2026-12-30T23:10:00.000Z");
  assert.equal(created.planner[0].endAt, "2026-12-31T00:30:00.000Z");
  assert.equal((await other("GET", "/api/lists")).planner.length, 0);
  const path = "/api/planner/" + created.changedId;
  await me(
    "PATCH",
    path,
    { ...event, zone: "America/New_York", day: "2027-03-14", start: "02:30", end: "03:30" },
    400,
  );
  await me("PATCH", path, { ...event, zone: "Unknown/Location" }, 400);
  assert.equal((await me("GET", "/api/lists")).planner[0].zone, event.zone);
  assert.deepEqual((await me("DELETE", path, {})).planner, []);
});
test("Undo restores original times once, keeps deadlines and rejects later schedule changes", async () => {
  const me = browser(),
    day = "2026-12-31";
  await me("POST", "/api/auth/signup", account(), 201);
  const { changedId: id } = await me(
    "POST",
    "/api/get-started",
    { name: "My day", label: "Read", day, estimate: 25 },
    201,
  );
  const block = { id, start: "09:00", end: "09:25" };
  const apply = () => me("POST", "/api/day-plan", { day, blocks: [block] });
  const undo = ({ extras }, expected = 200) =>
    me("POST", "/api/studio/undo", { undoId: extras.rescue.id }, expected);
  const saved = await apply();
  const cleared = (await undo(saved)).lists[0].tasks[0];
  assert.equal(cleared.block, null);
  assert.equal(cleared.dueDate, day);
  await undo(saved, 409);
  const newer = await apply();
  await me("POST", "/api/studio/week", { moves: [{ id, day, start: "11:00", end: "11:25" }] });
  await undo(newer, 409);
  assert.equal((await me("GET", "/api/lists")).lists[0].tasks[0].block.start, "11:00");
});
