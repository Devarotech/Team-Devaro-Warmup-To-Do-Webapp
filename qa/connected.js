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
  const errors = [];
  async function account(width) {
    const page = await browser.newPage({
      baseURL: "http://127.0.0.1:" + server.address().port,
      viewport: { width, height: 840 },
      timezoneId: "Africa/Lagos",
    });
    page.on("pageerror", (err) => {
      errors.push(err.message);
      console.log("Page error", err.message);
    });
    await page.route("**/api/weather?*", (r) => r.abort());
    await page.addInitScript(() => {
      window.SpeechRecognition = class {
        start() {
          setTimeout(() => {
            this.onresult({ results: [[{ transcript: "What is due today?" }]] });
            this.onend();
          }, 50);
        }
        abort() {}
      };
    });
    page.setDefaultTimeout(9000);
    await page.goto("/login");
    await page.click("#explore");
    await page.waitForSelector("#assistant");
    return page;
  }
  const p = await account(1280),
    q = await account(360);
  const click = (pg, sel) => pg.locator(sel).first().click();
  const fill = (pg, name, value) => pg.fill("#fields [name=" + name + "]", value);
  const action = (pg, title) =>
    pg.locator("#fields button").filter({ hasText: title }).first().click();
  const save = (pg) => click(pg, "#save");
  const cancel = (pg) => click(pg, "#cancel");
  const snap = async (pg, name) => {
    if (process.env.QA_CONNECTED)
      await pg.screenshot({ path: "../v4-" + name + ".png", animations: "disabled" });
    assert.ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (await pg.isVisible("#dialog"))
      assert.ok(
        await pg.locator("#dialog").evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
        name + " overflows",
      );
  };
  await click(p, "#team-open");
  await action(p, "New board");
  await fill(p, "name", "Product launch");
  await fill(p, "alias", "Lead");
  await save(p);
  await action(p, "Members");
  await action(p, "Create invite");
  const code = await p.inputValue("[name=code]");
  await click(q, "#menu");
  await click(q, "#team-open");
  await action(q, "Join with code");
  await fill(q, "alias", "Illustrator");
  await fill(q, "code", code);
  await save(q);
  await action(q, "Add team task");
  await fill(q, "label", "Finish the design");
  await q.selectOption("[name=assignee]", { label: "Lead" });
  await save(q);
  await q.waitForSelector(".team-card");
  await snap(q, "board");
  await cancel(p);
  await click(p, "#team-open");
  await click(p, ".team-entry");
  await action(p, "Assigned to me");
  await click(p, ".team-tick");
  await p.waitForSelector(".team-tick[aria-pressed=true]");
  await cancel(p);
  console.log("Two account board invitation, assignment and completion passed.");
  await click(p, "#assistant");
  await click(p, ".voice-entry summary");
  await action(p, "Start listening");
  await p.waitForFunction(() => document.querySelector("[name=instruction]").value.endsWith("?"));
  await save(p);
  await p.waitForSelector("#fields :text('for today')");
  await snap(p, "answer");
  await cancel(p);
  await click(p, "#preferences");
  await click(p, "#install-open");
  await p.waitForSelector("#fields :text('Android and desktop')");
  await cancel(p);
  console.log("Simulated speech transcript, schedule answer and installation guide passed.");
  await click(p, "#preferences");
  await click(p, "#calendar-sync");
  const day = await p.evaluate(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return [
      d.getFullYear(),
      String(d.getMonth() + 1).padStart(2, "0"),
      String(d.getDate()).padStart(2, "0"),
    ].join("");
  });
  const file = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "UID:sample",
    "DTSTART:" + day + "T150000Z",
    "DTEND:" + day + "T153000Z",
    "SUMMARY:Confidential meeting",
    "RRULE:FREQ=DAILY;COUNT=3",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  await p.setInputFiles("[name=calendarFile]", {
    name: "sample.ics",
    mimeType: "text/calendar",
    buffer: Buffer.from(file),
  });
  await save(p);
  await p.waitForSelector(".event-preview");
  assert.equal(await p.locator(".event-preview>div").count(), 3);
  assert.doesNotMatch(await p.innerText(".event-preview"), /Confidential/);
  assert.match(await p.innerText(".event-preview"), /16:00/);
  await snap(p, "calendar");
  await save(p);
  await p.waitForSelector("#dialog", { state: "hidden" });
  const getLists = async () => (await p.request.get("/api/lists")).json();
  assert.equal((await getLists()).planner.filter((x) => x.imported).length, 3);
  console.log("Calendar recurrence, privacy, timezone and sync passed.");
  await p.setViewportSize({ width: 360, height: 820 });
  await click(p, "#menu");
  await click(p, "#preferences");
  await click(p, "#pocket-open");
  await p.waitForSelector("#enter");
  const pass = randomUUID();
  await p.locator("#extra-picks input:visible").first().check();
  const firstId = await p.inputValue("#lists");
  await p.fill("#pass", pass);
  await click(p, "#enter");
  await p.waitForSelector("#status:text('Synced')");
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.goto("/dashboard");
  await p.waitForSelector("#enter");
  await p.fill("#pass", randomUUID());
  await click(p, "#enter");
  await p.waitForSelector("#status:text('Check your offline passphrase')");
  await p.fill("#pass", pass);
  await click(p, "#enter");
  await p.waitForSelector("#label");
  await p.fill("#label", "Offline brief");
  await click(p, "#add button");
  const brief = p.locator(".item").filter({ hasText: "Offline brief" });
  await brief.locator("input[type=checkbox]").check();
  await p.waitForSelector("#sync:enabled");
  await p.waitForSelector("#status:text('1 pending change')");
  await snap(p, "offline");
  await p.selectOption("#active-list", { index: 1 });
  await p.fill("#label", "Second encrypted list");
  await click(p, "#add button");
  await p.waitForSelector("#status:text('2 pending changes')");
  await p.selectOption("#active-list", firstId);
  await p.waitForSelector("#sync:enabled");
  await p.reload();
  await p.fill("#pass", pass);
  await click(p, "#enter");
  await p.waitForSelector("#rows :text('Offline brief')");
  await p.waitForSelector("#sync:enabled");
  assert.equal(await brief.locator("input").isChecked(), true);
  await p.context().setOffline(false);
  await p.waitForSelector("#status:text('Synced')");
  const remote = (await getLists()).lists
    .flatMap((l) => l.tasks)
    .filter((t) => t.label === "Offline brief");
  assert.equal(remote.length, 1);
  const second = (await getLists()).lists.filter((l) => l.id !== firstId).flatMap((l) => l.tasks);
  assert.equal(second.filter((t) => t.label === "Second encrypted list").length, 1);
  assert.equal(remote[0].done, true);
  assert.ok(
    await p.evaluate(async () => {
      for (const key of await caches.keys()) {
        const c = await caches.open(key);
        if ((await c.keys()).some((r) => r.url.includes("/api/") || r.url.includes("/dashboard")))
          return false;
      }
      return true;
    }),
  );
  // Simulate another device editing the same task after the copy was made.
  const changed = await p.request.patch("/api/tasks/" + remote[0].id, {
    data: { label: "Changed online" },
  });
  assert.ok(changed.ok());
  await p.context().setOffline(true);
  const row = p.locator(".item").filter({ hasText: "Offline brief" });
  await row.locator("button").first().click();
  await p.fill(".item input[type=text], .item input:not([type])", "My local change");
  await click(p, ".item button:text('Save')");
  await p.waitForSelector("#status:text('1 pending change')");
  await p.context().setOffline(false);
  await p.waitForSelector(".conflict");
  await click(p, ".conflict button:text('Keep both')");
  await p.waitForSelector("#status:text('Synced')");
  const copies = (await getLists()).lists.flatMap((l) => l.tasks);
  for (const name of ["My local change", "Changed online"])
    assert.equal(copies.filter((t) => t.label === name).length, 1);
  // Wi-Fi can stay connected even when the API is unreachable.
  await p.route("**/api/lists", (r) => r.abort("internetdisconnected"));
  await p.fill("#label", "Weak connection");
  await click(p, "#add button");
  await p.waitForSelector("#status:text('Connection lost')");
  assert.match(await p.innerText("#status"), /1 pending change/);
  assert.equal(await p.evaluate(() => navigator.onLine), true);
  await p.unroute("**/api/lists");
  await p.waitForSelector("#status:text('Synced')", { timeout: 15000 });
  const retried = (await getLists()).lists.flatMap((l) => l.tasks);
  assert.equal(retried.filter((t) => t.label === "Weak connection").length, 1);
  await p.goto("/dashboard");
  await click(p, "#menu");
  await click(p, "#logout");
  await p.waitForSelector("#explore");
  assert.equal(
    await p.evaluate(async () => !!(await (await import("/assets/vault.js")).vault())),
    false,
  );
  assert.deepEqual(errors, []);
  console.log(
    "Offline opt-in, wrong key, cold launch, encrypted edits, reconnect, sync and sign-out passed.",
  );
} finally {
  await browser?.close();
  if (server) await new Promise((r) => server.close(r));
  await pool.end();
  await admin.query("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
  await admin.end();
}
