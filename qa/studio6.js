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
  const p = await browser.newPage({
    baseURL: "http://127.0.0.1:" + server.address().port,
    viewport: { width: 1440, height: 900 },
    timezoneId: "Africa/Lagos",
  });
  p.setDefaultTimeout(25000);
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
      await p.screenshot({ path: "../studio6-" + name + ".png", animations: "disabled" });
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

  await p.route("**/api/weather?*", (r) => {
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

  const axe = await readFile("node_modules/axe-core/axe.min.js", "utf8");
  async function audit() {
    await p.evaluate(axe);
    const failures = await p.evaluate(async () => {
      const r = await window.axe.run(document, {
        runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
      });
      return r.violations.map((v) => [
        v.id,
        v.nodes.slice(0, 2).map((n) => n.target + " " + n.failureSummary),
      ]);
    });
    assert.deepEqual(failures, []);
  }
  const tab = async (key) => {
    if (key === "goals") {
      await p.keyboard.press("Control+k");
      await p.fill("#search", "Life Goals");
      await p.keyboard.press("Enter");
      return;
    }
    return click('[data-tab="' + key + '"]');
  };
  const fill = (key, value) => p.fill("#fields [name=" + key + "]", value);
  await p.clock.setFixedTime(new Date("2026-06-10T09:00:00+01:00"));
  await p.goto("/dashboard");
  await wait("#six-intro");
  await click("#preferences");
  await click("#workspace-mode");
  await click("[data-mode=student]");
  await wait("#fields [name=label]");
  assert.equal(await p.inputValue("#fields [name=name]"), "Assignments");
  await fill("label", "Outline a research article");
  await save();
  await p.waitForSelector("#six-intro[hidden]", { state: "attached" });
  const list = (await (await p.request.get("/api/lists")).json()).lists[0].id;
  for (const [label, estimate] of [
    ["Read two chapters", 60],
    ["Review class notes", 20],
    ["Submit assignment", 10],
  ])
    await send("lists/" + list + "/tasks", { label, estimate });
  await send("planner", {
    kind: "event",
    day: "2026-06-10",
    title: "Lecture",
    start: "10:00",
    end: "11:00",
  });
  await p.reload();
  await wait("#six-nav");
  await snap("dashboard");
  await tab("kanban");
  await wait(".sx-card");
  await snap("board");
  await p.locator(".sx-card").first().dragTo(p.locator("[data-column=doing]"));
  await wait("[data-column=doing] .sx-card");
  await p.locator("[data-column=doing] select").selectOption("review");
  await wait("[data-column=review] .sx-card");
  await tab("matrix");
  await p.locator(".sx-card select").first().selectOption("plan");
  await wait("[data-column=plan] .sx-card select:has(option:checked[value=plan])");
  await snap("matrix");
  await audit();
  await tab("week");
  await wait(".sx-chip.event");
  await p.locator(".sx-tray button").first().dragTo(p.locator('[data-day="2026-06-10"]'));
  await fill("start", "10:10");
  await click("#save");
  await wait("#dialog-error:text('occupied')");
  await fill("start", "13:00");
  await save();
  await snap("week");
  await click("#toolbox");
  await click("#fields button:text('Rescue my day')");
  await wait(".sx-plan");
  await snap("rescue");
  await save();
  await wait("#six-nav button:text('Undo rescue')");
  await wait(".week button:has-text('09:00–09:30 / 09:40–10:10')");
  await click("#six-nav button:text('Undo rescue')");
  await wait(".week button:has-text('13:00')");
  await tab("goals");
  await click(".sx-primary:text('New life goal')");
  await fill("name", "Read more books");
  await fill("unit", "books");
  await p.fill("#fields textarea", "Halfway there\nFinish the series");
  await save();
  await click(".sx-goal input");
  await wait(".sx-goal input:checked");
  await click(".sx-goal button:text('Log progress')");
  await fill("value", "7");
  await save();
  await wait("progress[value='7']");
  await snap("goals");
  await audit();
  await p.keyboard.press("Control+k");
  await p.fill("#search", "Read more books");
  await p.keyboard.press("Enter");
  await wait("#dialog-title:text('Log progress')");
  await click("#cancel");
  await p.keyboard.press("Control+k");
  await p.fill("#search", "focus room");
  await p.keyboard.press("Enter");
  await wait("#focus-room[open]");
  for (const key of ["sea", "city", "forest", "rain"]) {
    await click("[data-scene=" + key + "]");
    await snap(key);
    await click("#ambience");
    await wait("#ambience[aria-pressed=true]");
    await click("#ambience");
    await wait("#ambience[aria-pressed=false]");
  }
  await p.fill("#next-note", "Resume on page 60");
  await click("#next-form button");
  await wait("#resume-here:text('page 60')");
  await click("#room-next");
  await wait("#breathe");
  await audit();
  await click("#exit-focus");
  await p.setViewportSize({ width: 320, height: 720 });
  await p.reload();
  await wait("#six-nav");
  await snap("phone");
  for (const key of ["kanban", "matrix", "week", "goals"]) {
    await tab(key);
    await snap("phone-" + key);
  }
  await p.keyboard.press("Control+k");
  await p.fill("#search", "focus room");
  await p.keyboard.press("Enter");
  await wait("#resume-here:text('page 60')");
  await snap("phone-focus");
  assert.ok(await p.locator("#focus-room").evaluate((n) => n.scrollWidth <= n.clientWidth + 1));
  await click("#exit-focus");
  assert.equal(await p.isVisible("#finder"), false);
  assert.equal(await p.getAttribute("#search", "aria-expanded"), "false");
  await tab("kanban");
  await click(".sx-card button[aria-label^='Focus on']");
  await wait("#focus-room[open]");
  assert.notEqual(await p.textContent("#focus-title"), "Quiet time");
  await p.fill("#next-note", "Start draft");
  await click("#next-form button");
  await wait("#resume-here:text('Start draft')");
  assert.deepEqual(failed, []);
  console.log(
    "Studio 6 workspace, board, matrix, schedule, rescue, goals, search, scenery and focus notes passed.",
  );
} finally {
  await browser?.close();
  if (server) await new Promise((r) => server.close(r));
  await pool.end();
  await admin.query("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
  await admin.end();
}
