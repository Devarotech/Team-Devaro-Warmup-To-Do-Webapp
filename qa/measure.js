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
let browser, server, preview;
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
  const { startPreview } = await import("./netlify-preview.js");
  preview = await startPreview("http://127.0.0.1:" + server.address().port);
  const p = await browser.newPage({
    baseURL: "http://127.0.0.1:" + preview.address().port,
    viewport: { width: 1440, height: 900 },
    timezoneId: "Africa/Lagos",
  });
  p.setDefaultTimeout(25000);
  const failed = [];
  p.on("pageerror", (e) => console.log(e.message));
  p.on("pageerror", (err) => failed.push(err.message));
  const click = (s) => p.locator(s).first().click();
  const wait = (s) => p.waitForSelector(s);
  const base = process.env.SHOT === "before" ? "before" : "after",
    prefix = "../ux-" + base;
  const snap = async (key) => {
    await p.evaluate(() => document.fonts.ready);
    await p.screenshot({ path: prefix + "-" + key + ".png", animations: "disabled" });
  };
  const send = async (path, data) => {
    const r = await p.request.post("/api/" + path, {
      data,
      headers: { Origin: "http://127.0.0.1:" + preview.address().port },
    });
    assert.ok(r.ok(), path);
    return r.json();
  };
  await p.route("**/api/weather?*", (r) => r.abort());
  await p.clock.setFixedTime(new Date("2026-12-30T08:30:00+01:00"));
  await send("auth/signup", {
    email: randomUUID() + "@example.invalid",
    password: randomUUID(),
    displayName: "Jordan",
  });
  const work = (await send("lists", { name: "Work" })).changedId;
  const personal = (await send("lists", { name: "Personal", color: "purple" })).changedId;
  for (const [label, list, priority, day] of [
    ["Send the revised estimate", work, "medium", 29],
    ["Review project brief", work, "high", 30],
    ["Reserve a study room", personal, "low", 30],
  ])
    await send("lists/" + list + "/tasks", {
      label,
      priority,
      dueDate: "2026-12-" + day,
      estimate: 25,
    });
  await send("planner", {
    kind: "event",
    day: "2026-12-30",
    start: "12:30",
    end: "13:15",
    title: "Lunch break",
  });
  const cdp = await p.context().newCDPSession(p);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  let bytes = 0,
    requests = 0;
  cdp.on("Network.loadingFinished", (e) => {
    bytes += e.encodedDataLength;
    requests++;
  });
  for (const lite of [false, true]) {
    await p.goto("/login");
    await p.evaluate((l) => localStorage.setItem("studio.low-data", String(l)), lite);
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 100,
      downloadThroughput: 375000,
      uploadThroughput: 125000,
    });
    bytes = 0;
    requests = 0;
    const loadStart = Date.now();
    await p.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await wait("#quick-tasks .quick-row");
    const ready = Date.now() - loadStart;
    await p.waitForTimeout(500);
    const t = Date.now();
    await click("#fresh-task");
    await wait("#dialog input[name=label]");
    const interaction = Date.now() - t;
    await click("#cancel");
    console.log("cold", lite, { ready, interaction, bytes, requests });
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });
  }
  if (!process.env.BENCH) {
    await p.evaluate(() => localStorage.setItem("studio.low-data", "false"));
    await p.reload();
    await wait("#quick-tasks .quick-row");
    for (const [width, height] of [
      [863, 577],
      [894, 521],
      [1366, 768],
      [1440, 900],
      [768, 1024],
      [430, 932],
      [390, 844],
      [320, 720],
    ]) {
      await p.setViewportSize({ width, height });
      await p.evaluate(() => scrollTo(0, 0));
      await p.waitForTimeout(260);
      console.log(
        width,
        await p.evaluate(() => {
          const r = (n) => {
            const b = n.getBoundingClientRect();
            return [Math.round(b.top), Math.round(b.bottom)];
          };
          const rows = [...document.querySelectorAll("#quick-tasks .quick-row")].map(r);
          const dock = document.querySelector("#dock-add")?.getBoundingClientRect();
          const max = dock?.width ? dock.top : innerHeight;
          return JSON.stringify({
            add: r(document.querySelector(dock?.width ? "#dock-add" : "#fresh-task")),
            tasks: r(document.querySelector(".overview-tasks")),
            rows,
            visible: rows.filter(([a, b]) => a >= 0 && b <= max).length,
            lists: [...document.querySelectorAll("#my-lists button")].map(r),
            overflow: document.documentElement.scrollWidth - innerWidth,
          });
        }),
      );
      await snap(width);
    }
    await p.setViewportSize({ width: 1440, height: 900 });
    await p.evaluate(() => scrollTo(0, 0));
    await click(".theme");
    await p.waitForTimeout(250);
    await snap("dark");
    await click("#fresh-task");
    await snap("editor");
    await click("#cancel");
    await click("#plan-day");
    await wait("#fields [name=from]");
    await snap("planner");
    assert.deepEqual(failed, []);
  }
} finally {
  await browser?.close();
  if (preview) await new Promise((r) => preview.close(r));
  if (server) await new Promise((r) => server.close(r));
  await pool.end();
  await admin.query("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
  await admin.end();
}
