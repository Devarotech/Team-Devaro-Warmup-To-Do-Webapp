import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
process.env.STUDIO_TOTP_KEY = randomBytes(32).toString("hex");
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { createApp } from "../backend/app.js";
import { initialize, openDatabase } from "../backend/database.js";
import { createDelivery } from "../backend/delivery.js";

const connectionString = process.env.TEST_DATABASE_URL;
if (!connectionString || connectionString === process.env.DATABASE_URL)
  throw Error("Set a separate TEST_DATABASE_URL.");
const schema = "studio_" + randomUUID().replaceAll("-", "");
const admin = openDatabase(connectionString);
const pool = new pg.Pool({ connectionString, options: "-c search_path=" + schema });
let browser, server;
try {
  await admin.query("CREATE SCHEMA " + schema);
  await initialize(pool);
  const delivery = await createDelivery(pool, { env: {} });
  server = createApp(pool, { preview: true, delivery }).listen(0, "127.0.0.1");
  await once(server, "listening");
  browser = await chromium.launch(
    process.env.CHROMIUM_PATH
      ? { executablePath: process.env.CHROMIUM_PATH }
      : { channel: "chromium" },
  );
  const workspaceContext = await browser.newContext({
    baseURL: "http://127.0.0.1:" + server.address().port,
    viewport: { width: 1440, height: 900 },
    timezoneId: "Africa/Lagos",
  });
  const p = await workspaceContext.newPage();
  p.setDefaultTimeout(25000);
  const failed = [];
  p.on("pageerror", (e) => console.log(e.message));
  p.on("pageerror", (err) => failed.push(err.message));
  const click = (s) => p.locator(s).first().click();
  const wait = (s) => p.waitForSelector(s);
  const send = async (path, data) => {
    const r = await p.request.post("/api/" + path, { data });
    assert.ok(r.ok(), path);
    return r.json();
  };
  const snapshot = async () => (await p.request.get("/api/lists")).json();
  const fixed = new Date("2026-12-30T23:59:00+01:00");
  await p.clock.setFixedTime(fixed);
  const credentials = { email: randomUUID() + "@example.invalid", password: randomUUID() };
  await send("auth/signup", { ...credentials, displayName: "Jordan" });
  const work = (await send("lists", { name: "Work" })).changedId;
  const other = (await send("lists", { name: "Personal" })).changedId;
  await send("lists/" + work + "/tasks", {
    label: "Finish proposal",
    priority: "high",
    dueDate: "2026-12-30",
    estimate: 25,
  });
  await send("lists/" + other + "/tasks", {
    label: "Order lunch",
    dueDate: "2026-12-31",
    estimate: 25,
  });
  const hidden = (selector) => p.locator(selector).waitFor({ state: "hidden" });
  await p.goto("/dashboard");
  await wait("#quick-tasks .quick-row");
  await p.evaluate(() => document.fonts.ready);
  assert.match(await p.innerText("#greeting"), /Good evening, Jordan/);
  assert.ok(await p.isVisible("#intro"));
  // Compare the top and right edges to the original signed-in Home screen.
  // The width of the time varies with the digits and the AM/PM indicator.
  for (const [width, height, top, right] of [
    [894, 521, 161.16, 21],
    [863, 577, 162.16, 21],
    [1366, 768, 156, 34.78],
    [768, 1024, 162.16, 18],
    [1024, 768, 158.16, 20.96],
    [1280, 800, 156, 32.72],
    [1536, 864, 156, 38.86],
    [1440, 900, 156, 36.55],
  ]) {
    await p.setViewportSize({ width, height });
    await p.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    const box = await p.locator("#clock").boundingBox();
    assert.ok(
      box && Math.abs(box.y - top) < 1 && Math.abs(width - box.x - box.width - right) < 1,
      "Clock position at " + width + " " + JSON.stringify(box),
    );
  }
  await p.keyboard.press("Tab");
  assert.equal(await p.evaluate(() => document.activeElement.className), "skip");
  await p.keyboard.press("Enter");
  assert.equal(await p.evaluate(() => document.activeElement.id), "my-work");
  await click("#fresh-task");
  const title = "[name=label]",
    due = "[name=dueDate]";
  assert.equal(await p.isVisible("#remind-day"), false);
  await p.fill(title, "   ");
  await click("#save");
  await wait("#title-error");
  await p.fill(title, "Save me");
  await click(".date-shortcuts button:nth-child(3)");
  assert.equal(await p.inputValue(due), "2027-01-06");
  await click(".advanced-task summary");
  await p.selectOption("#remind-day", "0");
  await wait(".alert-summary:has-text('Africa/Lagos')");
  await wait(".alert-summary:has-text('In-app')");
  assert.match(await p.innerText(".alert-summary"), /6 Jan 2027 at 09:00/);
  await p.fill(due, "2026-12-30");
  await wait(".alert-summary:has-text('Past time')");
  await click(".plan-link:has-text('next valid time')");
  assert.equal(await p.inputValue(due), "2026-12-31");
  await p.keyboard.press("Escape");
  await click(".draft-choice button:text('Save draft')");
  await hidden("#dialog");
  assert.equal(await p.evaluate(() => document.activeElement.id), "fresh-task");
  await click("#fresh-task");
  await click(".draft-choice button:text('Restore')");
  assert.equal(await p.inputValue(title), "Save me");
  await click("#cancel");
  await click(".draft-choice button:text('Discard')");
  console.log(
    "Skip link, dirty dismissal, draft recovery, valid reminder alternative and 7-day rollover passed",
  );
  const openPlan = async () => {
    await click("#plan-day");
    await wait("#use-budget");
  };
  await openPlan();
  assert.equal(await p.inputValue("[name=plan-day]"), "2026-12-31");
  assert.match(await p.innerText(".plan-picks"), /Due before plan · 30 Dec/);
  assert.match(await p.innerText(".plan-picks"), /Due on plan day · 31 Dec/);
  await click("#use-budget");
  assert.equal(await p.inputValue("[name=to]"), "10:00");
  await p.fill("[name=to]", "08:00");
  assert.ok(await p.isDisabled("#save"));
  await p.fill("[name=to]", "09:30");
  assert.equal(await p.locator(".preview-task").count(), 1);
  assert.match(await p.innerText(".plan-warning"), /Order lunch/);
  await click("#fields button:text('Extend by 30 min')");
  assert.equal(await p.locator(".preview-task").count(), 2);
  await click("#cancel");
  assert.ok((await snapshot()).lists.every((l) => !l.tasks[0].block));
  await openPlan();
  await p.evaluate(() => {
    const b = document.querySelector("#save");
    b.click();
    b.click();
  });
  await wait("#plan-undo button");
  const planned = (await snapshot()).lists.map((l) => l.tasks[0]);
  assert.deepEqual(
    planned.map((t) => t.dueDate),
    ["2026-12-30", "2026-12-31"],
  );
  assert.ok(planned.every((t) => t.block.day === "2026-12-31"));
  await click("#plan-undo button");
  await hidden("#plan-undo button");
  assert.ok((await snapshot()).lists.every((l) => !l.tasks[0].block));
  console.log(
    "Planner labels, budget, disabled invalid range, named overflow, extend, cancel, double apply and undo passed",
  );
  await click("#my-lists button:has-text('Work')");
  assert.equal(await p.inputValue("#inline-list"), work);
  await click(".tabs button:text('Open')");
  await p.keyboard.press("Control+k");
  await p.fill("#search", "nomatch001");
  await wait("#found:text('No matches')");
  await p.fill("#search", "der lun");
  await click("#view-matches");
  assert.deepEqual(await p.locator(".task .label").allTextContents(), ["Order lunch"]);
  for (const tab of ["kanban", "matrix", "week", "month", "overview"]) {
    await click("[data-tab=" + tab + "]");
    await wait("[data-tab=" + tab + "][aria-pressed=true]");
    if (!["month", "overview"].includes(tab)) {
      const text = await p.innerText("#six-space");
      assert.doesNotMatch(text, /Finish proposal/);
      assert.match(text, /Order lunch/);
    }
  }
  await click("#clear-search");
  await wait("#task-heading:text('Work')");
  await wait(".tabs button[aria-pressed=true]:text('Open')");
  await click("[data-tab=kanban]");
  await click("[data-tab=matrix]");
  await p.goBack();
  await wait("[data-tab=kanban][aria-pressed=true]");
  await p.reload();
  await wait("[data-tab=kanban][aria-pressed=true]");
  await click("[data-tab=overview]");
  assert.deepEqual(await p.locator(".task .label").allTextContents(), ["Finish proposal"]);
  console.log("Search, all five presentations, filter restoration, Back and reload passed");
  const quick = "#inline-title";
  await p.fill(quick, "   ");
  await p.press(quick, "Enter");
  await wait("#entry-state:text('Enter a task name.')");
  await p.fill(quick, "  Call home  ");
  await p.route(
    "**/api/lists/" + work + "/tasks",
    (r) => r.fulfill({ status: 400, json: { error: "Test rejection." } }),
    { times: 1 },
  );
  await p.press(quick, "Enter");
  await wait("#entry-state:has-text('retry')");
  assert.equal((await p.inputValue(quick)).trim(), "Call home");
  await p.reload();
  await wait(quick);
  assert.equal((await p.inputValue(quick)).trim(), "Call home");
  await p.press(quick, "Enter");
  await p.keyboard.press("Enter");
  await wait(".task .label:text('Call home')");
  const calls = async (label) =>
    (await snapshot()).lists.find((l) => l.id === work).tasks.filter((t) => t.label === label);
  assert.equal((await calls("Call home")).length, 1);
  await p.context().setOffline(true);
  await p.fill(quick, "Buy pen");
  await p.press(quick, "Enter");
  await wait("#entry-state:has-text('Queued')");
  await p.context().setOffline(false);
  await wait("#entry-state:text('Saved')");
  assert.equal((await calls("Buy pen")).length, 1);
  console.log("Whitespace, rejected save, reload draft, repeated Enter and offline retry passed");
  const baseURL = new URL(p.url()).origin;
  const second = await browser.newContext({ baseURL });
  assert.ok((await second.request.post("/api/auth/login", { data: credentials })).ok());
  const online = (await calls("Buy pen"))[0];
  await click(".task .label:text('Buy pen')");
  await p.fill(title, "Buy two pens");
  assert.ok(
    (await second.request.patch("/api/tasks/" + online.id, { data: { label: "Order pens" } })).ok(),
  );
  await click("#save");
  await wait("[data-conflict]:has-text('Order pens')");
  assert.equal(await p.inputValue(title), "Buy two pens");
  assert.equal((await calls("Order pens")).length, 1);
  await click("[data-conflict] button:text('Open latest')");
  assert.equal(await p.inputValue(title), "Order pens");
  await click(".draft-choice:visible button:text('Discard')");
  await click("#cancel");
  await second.close();
  console.log(
    "A real second login changed the same record. Both versions were visible and the newer edit survived.",
  );
  await click("#views button:has-text('Home')");
  await wait("#my-work");
  const widths = [
    [320, 720],
    [390, 844],
    [430, 932],
    [768, 1024],
    [863, 577],
    [894, 521],
    [1366, 768],
    [1440, 900],
    [720, 450],
    [844, 390],
  ];
  const layout = async (label) => {
    const span = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(span <= 1, label + " overflow " + span);
  };
  for (const theme of ["light", "dark"]) {
    if (theme === "dark") await click(".theme");
    for (const [width, height] of widths) {
      await p.setViewportSize({ width, height });
      await p.evaluate(() => scrollTo(0, 0));
      await p.waitForTimeout(130);
      await layout(theme + " " + width);
      if (width <= 430) {
        assert.ok(await p.isVisible("#dock-add"));
        assert.ok(await p.isVisible("#clock"));
        const clock = await p.locator("#clock").boundingBox();
        const summary = await p.locator("#intro").boundingBox();
        assert.ok(clock.x >= summary.x + summary.width && clock.x + clock.width < width);
      }
      if ([863, 894, 1440].includes(width)) {
        const complete = await p.evaluate(
          () =>
            [...document.querySelectorAll(".quick-row")].filter((n) => {
              const r = n.getBoundingClientRect();
              return r.top > 0 && r.bottom <= innerHeight;
            }).length,
        );
        assert.ok(complete >= (width === 1440 ? 3 : 1), theme + " " + width + " task rows");
      }
    }
  }
  const session = await p.context().newCDPSession(p);
  await p.setViewportSize({ width: 1440, height: 900 });
  await session.send("Emulation.setPageScaleFactor", { pageScaleFactor: 2 });
  assert.equal(await p.evaluate(() => visualViewport.scale), 2);
  await p.press("#fresh-task", "Enter");
  await wait("[name=label]");
  await p.keyboard.press("Escape");
  await session.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1 });
  await p.setViewportSize({ width: 390, height: 400 });
  await click("#dock-add");
  await click("#fields button:text('Task')");
  await p.fill(title, "Keyboard reduced");
  await click(".advanced-task summary");
  await p.selectOption("#remind-day", "0");
  await wait("#remind-time");
  await p.locator("#remind-time").focus();
  await p.locator("#save").scrollIntoViewIfNeeded();
  const saveButton = await p.locator("#save").boundingBox();
  assert.ok(saveButton.y + saveButton.height <= 400);
  await click("#cancel");
  await click(".draft-choice button:text('Discard')");
  await click("#agenda-fold");
  await wait("#events");
  await click("#agenda-fold");
  await hidden("#events");
  console.log(
    "Light/dark, 8 audit sizes, half-size layout, landscape, keyboard-height simulation and agenda passed",
  );
  await p.setViewportSize({ width: 1440, height: 900 });
  await p.clock.setFixedTime(new Date("2026-12-31T00:01:00+01:00"));
  await p.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await wait("#date:has-text('31 Dec')");
  await wait(".quick-row:has-text('Order lunch') small:text('Today')");
  assert.match(await p.innerText("#greeting"), /Good morning, Jordan/);
  assert.match(await p.innerText("#clock"), /12:01/);
  await p.clock.setFixedTime(new Date("2026-12-31T12:00:00+01:00"));
  await p.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  assert.match(await p.innerText("#greeting"), /Good afternoon, Jordan/);
  assert.equal(await p.innerText("#clock small"), "PM");
  console.log("Lagos midnight and noon refresh on resume passed");
  await click(".quick-row:has-text('Order lunch') .q-title");
  await p.fill(due, "2027-01-01");
  await click("#save");
  await hidden("#dialog");
  await p.reload();
  await wait(".quick-row:has-text('Order lunch') small:text('Tomorrow')");
  const carried = (await snapshot()).lists.find((l) => l.id === other).tasks[0];
  assert.equal(carried.dueDate, "2027-01-01");
  await click(".quick-row:has-text('Order lunch') .quick-check");
  await wait(".quick-row.finished:has-text('Order lunch')");
  await click(".quick-row.finished:has-text('Order lunch') .quick-check");
  await wait(".quick-row:not(.finished):has-text('Order lunch')");
  assert.equal((await snapshot()).lists.find((l) => l.id === other).openCount, 1);
  console.log("Move a deadline into January, reload, complete, reopen and list totals passed");
  await pool.query(
    "INSERT INTO tasks(list_id,label,position) SELECT $1,'Long title '||repeat('L',250)||i::text,100+i FROM generate_series(1,180) i",
    [work],
  );
  await p.reload();
  await wait(".quick-row");
  await click("#my-lists button:has-text('Work')");
  await wait(".task:nth-child(183)");
  for (const width of [1440, 390, 320]) {
    await p.setViewportSize({ width, height: 844 });
    await layout("large " + width);
  }
  await p.locator(".task").last().scrollIntoViewIfNeeded();
  assert.deepEqual(failed, []);
  console.log("183 records, long unbroken titles, last row access, no page exceptions passed");
  const context = p.context();
  await context.grantPermissions([], { origin: baseURL });
  await click("#reminders");
  await click("#delivery summary");
  await wait("#push-help:has-text('blocked')");
  assert.ok(await p.isDisabled("#push-toggle"));
  await click("#close-reminders");
  await context.grantPermissions(["notifications"], { origin: baseURL });
  await p.evaluate(async () => {
    await navigator.serviceWorker.register("/sw.js");
    await navigator.serviceWorker.ready;
  });
  const blank = await context.newPage();
  const workerSession = await context.newCDPSession(blank);
  let registrationId;
  workerSession.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
    for (const r of registrations)
      if (r.scopeURL === baseURL + "/" && !r.isDeleted) registrationId = r.registrationId;
  });
  await workerSession.send("ServiceWorker.enable");
  for (let i = 0; !registrationId && i < 40; i++) await blank.waitForTimeout(100);
  assert.ok(registrationId);
  await p.close();
  await workerSession.send("ServiceWorker.deliverPushMessage", {
    origin: baseURL,
    registrationId,
    data: JSON.stringify({ kind: "test", tag: "qa-closed" }),
  });
  await blank.waitForTimeout(500);
  const worker = context.serviceWorkers().find((w) => w.url() === baseURL + "/sw.js");
  assert.ok(worker);
  await worker.evaluate(async () => {
    for (let attempt = 0; attempt < 40; attempt++) {
      const entries = await self.registration.getNotifications({ tag: "qa-closed" });
      if (entries.length === 1) {
        entries[0].close();
        return;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    throw Error("No registered test notification");
  });
  console.log(
    "Denied permission and a simulated push handled by the worker with the app tab closed passed",
  );
} finally {
  await browser?.close();
  if (server) await new Promise((r) => server.close(r));
  await pool.end();
  await admin.query("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
  await admin.end();
}
