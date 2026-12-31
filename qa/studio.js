import { chromium } from "playwright";
import { readFile } from "node:fs/promises";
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
  p.setDefaultTimeout(18000);
  const failures = [];
  p.on("pageerror", (err) => failures.push(err.message));
  const forecast = {
    current: { weather_code: 2, temperature_2m: 24 },
    daily: {
      time: ["2027-01-10", "2027-01-11", "2027-01-12", "2027-01-13"],
      temperature_2m_min: [15, 14, 13, 16],
      weather_code: [2, 0, 3, 95],
      temperature_2m_max: [27, 26, 28, 30],
    },
  };
  await p.route("**/api/weather?*", (r) => r.fulfill({ json: forecast }));
  await p.route("**/api/cities?*", (r) =>
    r.fulfill({ json: [{ name: "Abuja", region: "FCT, NG", latitude: 9.06, longitude: 7.5 }] }),
  );
  const click = (s) => p.locator(s).first().click();
  const save = async () => {
    await click("#save");
    await p.locator("#dialog").waitFor({ state: "hidden" });
  };
  const fill = (name, v) => p.fill("#editor [name=" + name + "]", v);
  const axe = await readFile("node_modules/axe-core/axe.min.js", "utf8");
  async function audit() {
    await p.evaluate(async () => {
      await document.fonts.ready;
      await Promise.allSettled(
        document
          .getAnimations()
          .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime))
          .map((a) => a.finished),
      );
    });
    await p.evaluate(axe);
    const failures = await p.evaluate(async () => {
      const result = await window.axe.run(document, {
        runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
      });
      return result.violations.map((v) => [
        v.id,
        v.nodes.slice(0, 3).map((n) => n.target + " " + n.failureSummary),
      ]);
    });
    assert.deepEqual(failures, []);
  }
  await p.goto("/");
  await p.waitForSelector("#explore");
  await audit();
  await click("#explore");
  await p.waitForSelector("#my-work");
  await click("#preferences");
  await click("#customize");
  await click(".preset-row button:text('Advanced')");
  await save();
  await p.locator(".weather").scrollIntoViewIfNeeded();
  await p.waitForSelector(".sky-summary");
  await audit();
  if (process.env.QA_SHOTS) {
    await p.screenshot({ path: "../v2desktop.png", fullPage: true });
    await p.setViewportSize({ width: 390, height: 844 });
    await p.screenshot({ path: "../v2mobile.png", fullPage: true });
    await p.setViewportSize({ width: 1440, height: 900 });
  }
  await click("#unit");
  assert.equal(await p.textContent(".sky-summary strong"), "75°");
  await click("#city");
  await fill("name", "Abuja");
  await click("#save");
  await click("#fields .option");
  await p.waitForSelector("#city:has-text('Abuja')");
  await click("#new-note");
  await fill("title", "Read chapter 5");
  await save();
  await click(".note");
  await fill("title", "Finish chapter 5");
  await save();
  await click("#new-event");
  await fill("title", "Morning huddle");
  await fill("start", "07:00");
  await fill("end", "07:45");
  await save();
  await click("#mini-forward");
  await click("#back-today");
  await p.waitForSelector("#events :text('Morning huddle')");
  await click("#new-habit");
  await fill("title", "Stretch");
  await save();
  await click(".habit-line:last-child button.habit-tick");
  await p.waitForSelector(".habit-line:last-child .habit-tick[aria-pressed=true]");
  await click("#week-before");
  await click("#week-label");
  await click(".quick-row:nth-child(2) .quick-check");
  await p.waitForSelector(".quick-row:nth-child(2).finished");
  await click(".quick-row:nth-child(3) .star");
  await p.waitForSelector(".quick-row:nth-child(3) [aria-pressed=true]");
  await click("[data-filter=Starred]");
  assert.equal(await p.locator(".quick-row").count(), 3);
  await click("[data-filter=All]");
  await click("#fresh-task");
  await fill("label", "Refine design");
  await save();
  await click("#timer-settings");
  await fill("focus", "17");
  await save();
  await click("#timer-play");
  await p.waitForFunction(() => document.querySelector("#time-left").textContent.startsWith("16:"));
  await p.reload();
  await p.locator(".weather").scrollIntoViewIfNeeded();
  await p.waitForSelector(".sky-summary");
  assert.match(await p.textContent("#time-left"), /^16:/);
  assert.equal(await p.textContent("#city span"), "Abuja");
  await p.waitForSelector("#notes :text('Finish chapter 5')");
  await p.waitForSelector("#quick-tasks :text('Refine design')");
  await p.waitForSelector(".habit-line:last-child .habit-tick[aria-pressed=true]");
  await click("#timer-play");
  await click("#timer-reset");
  await p.locator("#time-left").filter({ hasText: "17:00" }).waitFor();
  await click("#timer-next");
  await p.locator("#time-left").filter({ hasText: "05:00" }).waitFor();
  await click("#play-song");
  await p.waitForFunction(() => document.querySelector("audio").currentTime > 0);
  await click("#next-track");
  await p.waitForFunction(
    () =>
      document.querySelector("audio").currentTime > 0 &&
      document.querySelector("#track").textContent === "Rain garden",
  );
  await click("#play-song");
  await click(".note");
  await click(".danger-link");
  await save();
  assert.doesNotMatch(await p.textContent("#notes"), /Finish chapter/);
  console.log(
    "Dashboard, schedules, forecasts, notes, habits, tasks, timer, audio and reload passed.",
  );
  await p.setViewportSize({ width: 390, height: 844 });
  const snap = async (name) => {
    if (process.env.QA_PHASE3)
      await p.screenshot({ path: "../qa3-" + name + ".png", animations: "disabled" });
  };
  const close = () => click("#cancel");
  const fits = async () => {
    assert.ok(
      await p.locator("#dialog").evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
      "Dialog overflow · " + (await p.innerText("#dialog-title")),
    );
  };
  await click("#assistant");
  await fits();
  await snap("capture");
  await fill("instruction", "Schedule 45 minutes tomorrow to study");
  await click("#save");
  assert.equal(await p.inputValue("[name=label]"), "study");
  assert.equal(await p.inputValue("[name=estimate]"), "45");
  assert.ok(await p.inputValue("[name=start]"));
  await fits();
  await snap("preview");
  await p.setViewportSize({ width: 320, height: 750 });
  await fits();
  await save();
  assert.equal(await p.getAttribute("#agenda-fold", "aria-expanded"), "true");
  await p.waitForSelector("#events :text('study')");
  await click("#goals");
  await click("#fields .primary");
  await fill("name", "Launch my portfolio");
  await fill("milestones", "Choose photos\nWrite introduction\nPublish site");
  assert.equal(await p.locator(".milestones>div").count(), 3);
  await fits();
  await snap("new-goal");
  await save();
  await click("#goals");
  await p.waitForSelector(".goal-card");
  await fits();
  await click(".goal-card .coach-action");
  await click("#tasks .tick");
  await p.waitForSelector("#tasks .done");
  await click("#dock-more");
  await click('[title="Home"]');
  await click("#goals");
  await p.waitForSelector(".goal-card :text('33%')");
  await close();
  await click("#analytics");
  assert.equal(await p.locator(".studio-bars>div").count(), 7);
  await click(".coach-tabs button:nth-child(2)");
  await click(".coach-tabs button:nth-child(3)");
  assert.equal(await p.locator(".award").count(), 6);
  await fits();
  await close();
  await click("#reflection");
  await click(".coach-tabs button:nth-child(2)");
  await fill("note", "I set up my first goal.");
  await fits();
  await save();
  await click("#dock-more");
  await click("#preferences");
  await click("#customize");
  await click(".color-chip.midnight");
  await p.selectOption("[name=scene]", "waves");
  await click(".widget-editor summary");
  await click("button[aria-label='Move Schedule up']");
  await click(".widget-list label:has-text('Weather') input");
  await fits();
  await snap("layout");
  await save();
  await p.reload();
  await p.waitForSelector("#studio");
  assert.equal(await p.getAttribute("html", "data-palette"), "midnight");
  assert.ok(await p.isVisible("#studio>.agenda:first-child"));
  assert.equal(await p.isVisible("#studio .weather"), false);
  await click("#reflection");
  await click(".coach-tabs button:nth-child(2)");
  assert.equal(await p.inputValue("[name=note]"), "I set up my first goal.");
  await close();
  await click("#dock-more");
  await click("#preferences");
  await click("#customize");
  await click(".color-chip.arctic");
  await p.selectOption("[name=scene]", "glow");
  await click(".widget-editor summary");
  await click(".widget-editor .plan-link");
  await click(".preset-row button:text('Advanced')");
  await save();
  await p.locator(".weather").scrollIntoViewIfNeeded();
  await p.waitForSelector(".sky-summary");
  // Create a missed block through the normal API on the private demo account.
  const missed = await p.evaluate(async () => {
    const { lists } = await (await fetch("/api/lists")).json();
    const r = await fetch("/api/capture", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        listId: lists[0].id,
        label: "Past due draft",
        priority: "medium",
        estimate: 30,
        block: { day: "2020-01-01", start: "11:00", end: "11:30" },
      }),
    });
    return r.status;
  });
  assert.equal(missed, 201);
  await p.reload();
  await click("#catch-review");
  await fits();
  await snap("recover");
  await save();
  await p.waitForSelector("#catch-up", { state: "hidden" });
  console.log(
    "Assistant, goals, reports, badges, reviews, layout sync and missed task recovery passed.",
  );

  await click(".theme");
  for (const width of [1440, 1120, 900, 768, 390, 360, 320]) {
    await p.setViewportSize({ width, height: 844 });
    assert.ok(
      await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      "Overflow at " + width,
    );
  }
  await audit();
  await click("#menu");
  await click("#logout");
  await p.waitForSelector("#explore");
  await click("#explore");
  await p.waitForSelector("#my-work");
  await p.waitForSelector("#studio");
  assert.doesNotMatch(await p.textContent("#quick-tasks"), /Refine design/);
  assert.deepEqual(failures, []);
  console.log("Responsive layouts, sign-out, private demo accounts and accessibility passed.");
} finally {
  await browser?.close();
  if (server) await new Promise((r) => server.close(r));
  await pool.end();
  await admin.query("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
  await admin.end();
}
