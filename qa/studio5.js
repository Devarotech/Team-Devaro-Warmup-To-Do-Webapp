import { randomBytes } from "node:crypto";
import { TOTP } from "otpauth";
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
  const p = await browser.newPage({
    baseURL: "http://127.0.0.1:" + server.address().port,
    viewport: { width: 1440, height: 900 },
    timezoneId: "Africa/Lagos",
  });
  p.setDefaultTimeout(15000);
  const failed = [];
  p.on("pageerror", (err) => failed.push(err.message));
  const click = (s) => p.locator(s).first().click();
  const wait = (s) => p.waitForSelector(s);
  const save = async () => {
    await click("#save");
    await p.waitForSelector("#dialog", { state: "hidden" });
  };
  const snap = async (name) => {
    if (process.env.STUDIO_QA)
      await p.screenshot({ path: "../studio5-" + name + ".png", animations: "disabled" });
    assert.ok(
      await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      name + " page",
    );
    if (await p.isVisible("#dialog"))
      assert.ok(
        await p.locator("#dialog").evaluate((d) => d.scrollWidth <= d.clientWidth + 1),
        name + " dialog",
      );
  };
  let weather = 0;
  await p.route("**/api/weather?*", (r) => {
    weather++;
    return r.abort();
  });
  await p.goto("/login");
  const email = randomUUID() + "@example.invalid",
    password = randomUUID();
  const send = async (path, data, expected = 201) => {
    const res = await p.request.post("/api/" + path, { data });
    assert.equal(res.status(), expected, path);
    return res.json();
  };
  await send("auth/signup", { email, password, displayName: "Alex" });
  const l = (await send("lists", { name: "Work" })).changedId;
  for (const [label, effort] of [
    ["Draft the launch plan", "high"],
    ["Confirm meeting time", "low"],
    ["Review design notes", "medium"],
  ])
    await send("lists/" + l + "/tasks", { label, effort, estimate: 15 });
  const fixed = new Date("2026-06-10T09:00:00+01:00");
  await p.clock.setFixedTime(fixed);
  await p.route("**/api/lists", async (r) => {
    const response = await r.fetch();
    const json = await response.json();
    json.serverNow = +fixed;
    await r.fulfill({ response, json });
  });
  await p.goto("/dashboard");
  await wait("#smart-day #day-controls");
  assert.equal(await p.isVisible("#pace"), false);
  await click("[data-energy=low]");
  await p.selectOption("#time-budget", "20");
  assert.match(await p.innerText("#next-task"), /Confirm/);
  await click("#next-choice");
  assert.doesNotMatch(await p.innerText("#next-task"), /Confirm/);
  await click("[data-energy=high]");
  assert.match(await p.innerText("#next-task"), /Draft/);
  await p.evaluate(() => window.scrollTo(0, 0));
  await p.waitForTimeout(350);
  await snap("home");
  assert.equal(await p.locator("#smart-day").evaluate((e) => e.scrollTop), 0);
  await p.setViewportSize({ width: 320, height: 720 });
  await snap("small");
  await click("#pace summary");
  await wait("#pace #day-controls");
  assert.equal(await p.inputValue("#time-budget"), "20");
  await p.setViewportSize({ width: 1440, height: 900 });
  await wait("#smart-day #day-controls");
  assert.equal(await p.inputValue("#time-budget"), "20");
  await click("#plan-shortcut");
  await p.selectOption("[name=planEnergy]", "low");
  assert.match(await p.locator(".preview-task").first().innerText(), /Confirm/);
  await click("#cancel");
  await click("#reflection");
  await click(".coach-tabs button:nth-child(2)");
  await wait(".day-brief");
  await click("button:text('Prepare tomorrow')");
  await wait(".preview-task");
  await click("#cancel");
  await click("#preferences");
  await click("#data-saver");
  const start = weather;
  await p.reload();
  await click("#toolbox");
  await click("#fields button:text('Weather')");
  await wait("#conditions :text('Load forecast')");
  assert.equal(weather, start);
  if (!(await p.isVisible("#preferences"))) await click("#menu");
  await click("#preferences");
  await click("#customize");
  await click(".preset-row button:text('Classic')");
  await save();
  await p.reload();
  await wait("#studio>.mini-calendar:first-child + .agenda + .weather + .overview-tasks + .timer");
  assert.equal(await p.locator("#studio>.pane:visible").count(), 9);
  await p.evaluate(() => document.fonts.ready);
  const bounds = await Promise.all(
    [".mini-calendar", ".agenda", ".weather"].map((s) => p.locator("#studio>" + s).boundingBox()),
  );
  assert.ok(bounds.every((b) => b.y === bounds[0].y));
  await click("#preferences");
  await click("#customize");
  await click(".preset-row button:text('Productivity')");
  await p.selectOption("[name=spacing]", "tight");
  await p.selectOption("[name=scene]", "aurora");
  await click(".widget-editor summary");
  await click("[aria-label='Full width for Tasks']");
  await save();
  await p.reload();
  await wait("#studio .overview-tasks.wide-pane");
  assert.equal(await p.getAttribute("html", "data-density"), "compact");
  assert.equal(await p.getAttribute("html", "data-lite"), "true");
  await p.setViewportSize({ width: 360, height: 820 });
  await snap("phone");
  await click("#analytics");
  await click(".coach-tabs button:text('28 days')");
  assert.equal(await p.locator(".heatmap button").count(), 28);
  await click(".heatmap button");
  await snap("report");
  await click("#cancel");
  await click("#reflection");
  await snap("brief");
  await click("#cancel");
  if (!(await p.isVisible("#preferences"))) await click("#menu");
  await click("#preferences");
  await click("#customize");
  await snap("layout");
  await click("#cancel");
  console.log(
    "Briefings, energy, task ranking, low-data weather, saved layout, and 28-day analytics passed.",
  );
  await click("#menu");
  await click("#preferences");
  await click("#account-security");
  await click(".coach-action:text('Set up authenticator')");
  await p.fill("[name=proof]", password);
  await click("#save");
  await wait(".setup-key");
  const code = new TOTP({ secret: await p.innerText(".setup-key") }).generate();
  await p.fill("[name=otp]", code);
  await click("#save");
  await wait(".backup-grid code");
  assert.equal(await p.locator(".backup-grid code").count(), 8);
  const backup = await p.locator(".backup-grid code").first().innerText();
  await click("#cancel");
  await click("#menu");
  await click("#logout");
  await wait("#password");
  await p.fill("#email", email);
  await p.fill("#password", password);
  await click("#submit");
  await wait("#otp");
  await p.fill("#otp", backup);
  await click("#submit");
  await wait("#studio");
  assert.deepEqual(failed, []);
  console.log("Two-step setup, QR, backup codes and new login on a mobile viewport passed.");
} finally {
  await browser?.close();
  if (server) await new Promise((r) => server.close(r));
  await pool.end();
  await admin.query("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
  await admin.end();
}
