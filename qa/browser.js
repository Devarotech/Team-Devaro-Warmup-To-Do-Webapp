import { chromium } from "playwright";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import pg from "pg";
import { createApp } from "../backend/app.js";
import { initialize, openDatabase } from "../backend/database.js";

const connectionString = process.env.TEST_DATABASE_URL;
if (!connectionString || connectionString === process.env.DATABASE_URL)
  throw Error("Set a separate TEST_DATABASE_URL.");
const schema = "v2_ui_" + randomUUID().replaceAll("-", "");
const admin = openDatabase(connectionString);
const db = new pg.Pool({ connectionString, options: "-c search_path=" + schema });
let server,
  browser,
  created = false;
try {
  await admin.query("CREATE SCHEMA " + schema);
  created = true;
  assert.equal((await db.query("SELECT current_schema() AS name")).rows[0].name, schema);
  await initialize(db);
  server = createApp(db).listen(0, "127.0.0.1");
  await once(server, "listening");
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  const baseURL = "http://127.0.0.1:" + server.address().port;
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 1366, height: 840 },
    colorScheme: "light",
    timezoneId: "Africa/Lagos",
  });
  const p = await context.newPage();
  const errors = [];
  p.setDefaultTimeout(45000);
  p.on("pageerror", (err) => errors.push(err.message));
  const click = (selector) => p.locator(selector).click();
  const visible = (selector) => p.locator(selector).first().waitFor({ state: "visible" });
  const save = async () => {
    await click("#save");
    await p.locator("#dialog").waitFor({ state: "hidden" });
  };
  const titles = () => p.locator(".task .label").allTextContents();
  const title = async (text) => p.getByText(text, { exact: true }).first().waitFor();
  await p.goto("/");
  await click("#switch");
  await p.fill("#displayName", "Amara");
  await p.fill("#email", randomUUID() + "@example.com");
  await p.fill("#password", randomUUID());
  await click("#submit");
  await visible("#empty-action");
  assert.match(await p.innerText("#greeting"), /Amara/);
  await click("#empty-action");
  await p.fill('[name="name"]', "Study");
  await click('[value="blue"]');
  await save();
  await visible("#add");
  await click("#rename");
  await p.fill('[name="name"]', "Coursework");
  await save();
  await title("Coursework");
  const add = async (label, priority = "medium", date = "") => {
    await click("#add");
    await p.fill('[name="label"]', label);
    await p.selectOption('[name="priority"]', priority);
    if (date) await p.fill('[name="dueDate"]', date);
    await save();
  };
  await add("Read notes", "high", "2020-01-01");
  await add("Watch demo", "low");
  await add("Submit work");
  assert.deepEqual(await titles(), ["Read notes", "Watch demo", "Submit work"]);
  assert.equal(await p.locator(".due.late").count(), 1);
  await click("#filter");
  await p.selectOption('[name="priority"]', "high");
  await p.selectOption('[name="date"]', "overdue");
  await save();
  assert.deepEqual(await titles(), ["Read notes"]);
  await click("#reset");
  await p.fill("#search", "watch");
  assert.deepEqual(await titles(), ["Watch demo"]);
  await p.fill("#search", "");
  console.log("Sign-up, lists, dates, priority, search and filters passed");
  const handle = p.locator(".grip").first();
  const src = await handle.boundingBox(),
    dest = await p.locator(".grip").last().boundingBox();
  await p.mouse.move(src.x + 12, src.y + 12);
  await p.mouse.down();
  await p.mouse.move(dest.x + 12, dest.y + 12, { steps: 8 });
  await p.mouse.up();
  await p.waitForFunction(() => document.querySelector(".label")?.textContent === "Watch demo");
  await p.reload();
  await visible(".task");
  assert.deepEqual(await titles(), ["Watch demo", "Submit work", "Read notes"]);
  await p.locator(".grip").first().press("Alt+ArrowDown");
  await p.waitForFunction(() => document.querySelector(".label")?.textContent === "Submit work");
  await click(".task:last-child .tick");
  await visible(".task.done");
  await click(".tabs button:last-child");
  assert.deepEqual(await titles(), ["Read notes"]);
  await click("#clear");
  await click("#cancel");
  assert.equal(await p.locator(".task.done").count(), 1);
  await click("#clear");
  await save();
  assert.deepEqual(await titles(), []);
  await click(".tabs button:first-child");
  assert.deepEqual(await titles(), ["Submit work", "Watch demo"]);
  await click(".task:first-child .label");
  await p.fill('[name="label"]', "Submit edited work");
  await save();
  await title("Submit edited work");
  console.log("Drag, keyboard order, persistence, edit and clear passed");
  await context.setOffline(true);
  await add("Save when online");
  await visible("#connection");
  await context.setOffline(false);
  await title("Save when online");
  await p.reload();
  await title("Save when online");
  assert.equal((await titles()).filter((t) => t === "Save when online").length, 1);
  await click(".theme");
  await p.reload();
  await visible(".task");
  assert.equal(await p.getAttribute("html", "data-theme"), "dark");
  const long = "A".repeat(300);
  await add(long);
  for (const width of [1440, 1024, 900, 768, 390, 360, 320]) {
    await p.setViewportSize({ width, height: 812 });
    assert.ok(
      await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      "Overflow at " + width,
    );
  }
  await click("#menu");
  await click("#add-list");
  await p.fill('[name="name"]', "B".repeat(80));
  await save();
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    "Long list overflow",
  );
  await click("#del-list");
  await click("#cancel");
  await click("#del-list");
  await save();
  await visible(".task");
  await click("#menu");
  await click("#logout");
  await visible("#account");
  assert.equal(new URL(p.url()).pathname, "/login");
  assert.deepEqual(errors, []);
  console.log("Reconnect, theme, phone layout, confirmations and logout passed");
} finally {
  await browser?.close();
  if (server) await new Promise((resolve) => server.close(resolve));
  await db.end();
  try {
    if (created) await admin.query("DROP SCHEMA " + schema + " CASCADE");
  } finally {
    await admin.end();
  }
}
