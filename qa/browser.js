import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { createDelivery } from "../backend/delivery.js";
import webpush from "web-push";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import pg from "pg";
import { createApp } from "../backend/app.js";
import { initialize, openDatabase } from "../backend/database.js";

const connectionString = process.env.TEST_DATABASE_URL;
if (!connectionString || connectionString === process.env.DATABASE_URL)
  throw Error("Set a separate TEST_DATABASE_URL.");
const schema = "v3_ui_" + randomUUID().replaceAll("-", "");
const admin = openDatabase(connectionString);
const db = new pg.Pool({ connectionString, options: "-c search_path=" + schema });
let server,
  preview,
  browser,
  created = false;
try {
  await admin.query("CREATE SCHEMA " + schema);
  created = true;
  assert.equal((await db.query("SELECT current_schema() AS name")).rows[0].name, schema);
  await initialize(db);
  const emailOut = [],
    pushOut = [];
  const delivery = await createDelivery(db, {
    env: {},
    mail: async (mail) => emailOut.push(mail),
    sendPush: async (_, message) => pushOut.push(message),
  });
  const googleUser = { id: randomUUID(), email: randomUUID() + "@example.test" };
  let googleToken;
  const links = [];
  const identity = {
    async google(access) {
      assert.equal(access, googleToken);
      return googleUser;
    },
    async sendLink(email) {
      links.push(email);
    },
    async verify(type, token) {
      assert.equal(type, "recovery");
      assert.equal(token, "test-mail-return");
      return { email: links.shift(), sentAt: new Date() };
    },
  };
  server = createApp(db, { delivery, identity }).listen(0, "127.0.0.1");
  await once(server, "listening");
  // Use full Chromium in headless mode. The standalone headless shell can
  // lack desktop notification support even with permission granted.
  browser = await chromium.launch(
    process.env.CHROMIUM_PATH
      ? { executablePath: process.env.CHROMIUM_PATH }
      : { channel: "chromium" },
  );
  let baseURL = "http://127.0.0.1:" + server.address().port;
  if (process.argv.includes("--netlify")) {
    const { startPreview } = await import("./netlify-preview.js");
    preview = await startPreview(baseURL);
    baseURL = "http://127.0.0.1:" + preview.address().port;
  }
  identity.origin = baseURL;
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
  const title = async (text) =>
    p.getByText(text, { exact: true }).filter({ visible: true }).first().waitFor();
  const axe = await readFile("node_modules/axe-core/axe.min.js", "utf8");
  async function audit() {
    await p.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter((a) => a.effect.getTiming().iterations !== Infinity)
          .map((a) => a.finished.catch(() => {})),
      ),
    );
    if (!(await p.evaluate(() => Boolean(window.axe)))) await p.evaluate(axe);
    const issues = await p.evaluate(async () => {
      const { violations } = await window.axe.run(document, {
        runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
      });
      return violations.map((v) => [
        v.id,
        v.nodes.slice(0, 3).map((i) => [i.target, i.failureSummary]),
      ]);
    });
    assert.deepEqual(issues, []);
  }
  await p.route("**/.netlify/identity/authorize?provider=google", (route) => {
    googleToken = randomUUID();
    return route.fulfill({
      status: 302,
      headers: { location: baseURL + "/#access_token=" + googleToken + "&refresh_token=discard" },
    });
  });
  // A single lost settings request must not lock the tab into key-only recovery.
  await p.route("**/api/auth/identity", (route) => route.abort(), { times: 1 });
  await p.goto("/login");
  await visible("#retry-methods");
  await click("#retry-methods");
  await visible("#google");
  await click("#switch");
  await p.fill("#email", "studio@example.test");
  await click("#forgot");
  await p.getByRole("button", { name: "Send reset link" }).waitFor();
  assert.equal(await p.inputValue("#email"), "studio@example.test");
  await p.goto("/login#access_token=unrequested");
  await p.locator("#error").filter({ hasText: "this tab" }).waitFor();
  assert.equal(new URL(p.url()).hash, "");
  await visible("#google");
  await p.goto("/login#error=access_denied");
  await p.locator("#error").filter({ hasText: "cancelled" }).waitFor();
  assert.equal(new URL(p.url()).hash, "");
  console.log("Retry after discovery failure, signup recovery and Google callback errors passed");
  await p.goto("/");
  await visible(".sample");
  const checkArtwork = async (file) => {
    const art = p.locator(".summit img");
    await art.evaluate((image) => image.decode());
    assert.equal(
      await art.evaluate((image) => new URL(image.currentSrc).pathname),
      "/assets/" + file,
    );
    const { width } = await art.boundingBox();
    assert.ok(width <= p.viewportSize().width);
  };
  await checkArtwork("summit.webp");
  await audit();
  await click(".team-link");
  await visible("#studio-tour");
  await click("#tour-next");
  assert.match(await p.innerText("#tour-example"), /11:45 – 11:55/);
  await audit();
  await click("#tour-next");
  await click("#tour-next");
  await click("#tour-next");
  await visible("#tour-signup");
  await click("#tour-close");
  // The original video remains available at its legacy address.
  await p.goto("/demo");
  await visible("video");
  assert.equal(new URL(p.url()).pathname, "/demo");
  assert.equal(await p.locator("video track[kind=captions]").count(), 1);
  assert.equal(await p.locator('.project a[href*="/devaro-studio"]').count(), 2);
  assert.equal(await p.locator('.project a[href*="/devaro-netlify/SUBMISSION.md"]').count(), 1);
  await audit();
  await p.setViewportSize({ width: 320, height: 680 });
  await click("summary");
  await visible("#transcript");
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth === window.innerWidth));
  await click(".reset-note a");
  await p.getByRole("button", { name: "Send reset link" }).waitFor();
  await p.fill("#email", "test-" + randomUUID() + "@gmail.com");
  await click("#submit");
  await p.locator("#status").filter({ hasText: "Updates and Spam" }).waitFor();
  await visible("#open-gmail");
  assert.ok(await p.isDisabled("#submit"));
  await p.fill("#email", "other@example.test");
  assert.equal(await p.textContent("#status"), "");
  assert.ok(await p.isHidden("#open-gmail"));
  assert.ok(await p.isEnabled("#submit"));
  assert.equal(links.length, 0);
  await click(".brand");
  await visible(".sample");
  await checkArtwork("summit-small.webp");
  await p.setViewportSize({ width: 1366, height: 840 });
  assert.equal(await p.textContent("#percent"), "40%");
  await click(".sample li:first-child label");
  assert.equal(await p.textContent("#percent"), "60%");
  await click(".sample li:nth-child(2) label");
  await click(".sample li:nth-child(3) label");
  assert.equal(await p.textContent("#progress"), "All tasks complete!");
  await click(".cta .button");
  await visible("#google");
  assert.equal(await p.textContent("#submit"), "Create account");
  await p.setViewportSize({ width: 320, height: 680 });
  for (const path of ["/privacy", "/terms"]) {
    await click('small a[href="' + path + '"]');
    await visible(".legal");
    assert.equal(new URL(p.url()).pathname, path);
    await visible('.legal a[href="mailto:omokunmi2017@gmail.com"]');
    await audit();
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth === window.innerWidth));
    await click(".back");
    await visible(".sample");
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth === window.innerWidth));
    await click(".sign");
    await visible("#google");
  }
  console.log("Public pages, sample tasks, mobile navigation and signup passed");
  await p.setViewportSize({ width: 1366, height: 840 });
  await visible("#google");
  await audit();
  await p.setViewportSize({ width: 320, height: 680 });
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth === window.innerWidth));
  if (process.env.QA_SHOTS) await p.screenshot({ path: "../signin-small.png", fullPage: true });
  await click("#switch");
  await visible("#forgot");
  await visible("#password-hint");
  assert.equal(await p.getAttribute("#password", "placeholder"), "Studio password");
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth === window.innerWidth));
  assert.ok(
    (await p.locator("#google").boundingBox()).y < (await p.locator("#email").boundingBox()).y,
  );
  await click("#google");
  await p.getByRole("button", { name: "Create account with Google" }).waitFor();
  assert.equal(await p.inputValue("#email"), googleUser.email);
  assert.equal(new URL(p.url()).hash, "");
  await audit();
  await click("#submit");
  await visible("#new-key");
  await click("#save-key a");
  await visible("#empty-action");
  await p.goto("/");
  await visible("#empty-action");
  assert.equal(new URL(p.url()).pathname, "/dashboard");
  await p.setViewportSize({ width: 1366, height: 840 });
  await click("#logout");
  await visible("#google");
  if (process.env.QA_SHOTS) await p.screenshot({ path: "../signin-wide.png" });
  await click("#forgot");
  await p.fill("#email", googleUser.email);
  await click("#submit");
  await p.locator("#status").filter({ hasText: "15 minutes" }).waitFor();
  await audit();
  assert.deepEqual(links, [googleUser.email]);
  await p.goto("/#recovery_token=test-mail-return");
  await visible("#confirm");
  assert.equal(await p.inputValue("#email"), googleUser.email);
  assert.equal(new URL(p.url()).hash, "");
  await p.fill("#password", "a unique new password");
  await p.fill("#confirm", "different");
  await click("#submit");
  await p.locator("#error").filter({ hasText: "match" }).waitFor();
  await p.fill("#confirm", "a unique new password");
  await click("#submit");
  await visible("#new-key");
  await click("#save-key a");
  await visible("#empty-action");
  await click("#logout");
  await visible("#google");
  console.log("Google sign-up, email reset and fragment cleanup passed");
  await p.goto("/login?google=1");
  await p.getByRole("button", { name: "Connect and sign in" }).waitFor();
  await visible("#forgot");
  assert.equal(await p.inputValue("#email"), googleUser.email);
  await p.fill("#password", "incorrect Studio password");
  await click("#submit");
  await p.locator("#error").filter({ hasText: "Studio password" }).waitFor();
  await p.fill("#password", "a unique new password");
  await click("#submit");
  await visible("#empty-action");
  await click("#logout");
  await click("#google");
  await p.getByRole("button", { name: "Continue", exact: true }).waitFor();
  assert.ok(await p.isHidden("#password"));
  await click("#submit");
  await visible("#empty-action");
  await click("#plan-day");
  await p.fill('#fields [name="label"]', "My first step");
  await save();
  await p.locator("#next-task").filter({ hasText: "My first step" }).waitFor();
  await p.setViewportSize({ width: 320, height: 680 });
  await click("#plan-day");
  await visible(".preview-task");
  await audit();
  assert.ok(
    await p.evaluate(
      () =>
        document.querySelector("#dialog").scrollWidth <=
        document.querySelector("#dialog").clientWidth,
    ),
  );
  await click("#cancel");
  await click("#plan-day");
  await save();
  await p.locator("#events").filter({ hasText: "My first step" }).waitFor();
  await click("#focus-now");
  await visible("#focus-room");
  await audit();
  await click("#room-play");
  await p.locator("#room-status").filter({ hasText: "Paused" }).waitFor();
  await p.reload();
  await p.locator("#next-label").filter({ hasText: "In focus" }).waitFor();
  await p
    .locator("#focus-now")
    .filter({ hasText: /Resume · [0-9]{2}:[0-9]{2}/ })
    .waitFor();
  await click("#focus-now");
  await click("#finish-task");
  await visible(".quick-row.finished");
  await p.setViewportSize({ width: 1366, height: 840 });
  console.log("Guided setup, plan preview, approval, focus and task completion passed");
  await click("#logout");
  await visible("#google");
  console.log("Google linking after a reset and returning without a password passed");
  await audit();
  await click("#switch");
  await p.fill("#displayName", "Amara");
  const signupEmail = randomUUID() + "@example.test";
  await p.fill("#email", signupEmail);
  await p.fill("#password", "short");
  await click("#submit");
  await p.locator("#error").filter({ hasText: "at least 8" }).waitFor();
  await p.fill("#password", randomUUID());
  await click("#submit");
  await visible("#new-key");
  const recovery = await p.innerText("#new-key");

  await click("#save-key a");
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
    await click(".advanced-task summary");
    await p.selectOption('[name="priority"]', priority);
    if (date) await p.fill('[name="dueDate"]', date);
    await save();
  };
  await click("#add");
  const dates = await p.evaluate(() =>
    [0, 1, 7].map((offset) => {
      const date = new Date();
      date.setDate(date.getDate() + offset);
      return [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, "0"),
        String(date.getDate()).padStart(2, "0"),
      ].join("-");
    }),
  );
  for (let i = 0; i < dates.length; i++) {
    await p.locator(".date-shortcuts button").nth(i).click();
    assert.equal(await p.inputValue("[name=dueDate]"), dates[i]);
    assert.equal(await p.locator('.date-shortcuts [aria-pressed="true"]').count(), 1);
  }
  await click("#cancel");
  await click(".draft-choice button:text('Discard')");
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
  assert.deepEqual(await p.locator("#results button span").allTextContents(), ["Watch demo"]);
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
  await click('[title="Calendar"]');
  await audit();
  await p.keyboard.press("ArrowRight");
  const selected = await p.getAttribute("#days [aria-pressed=true]", "data-date");
  await click("#add");
  assert.equal(await p.inputValue("[name=dueDate]"), selected);
  await p.fill("[name=label]", "Walkthrough");
  await click(".advanced-task summary");
  await p.fill("textarea", "Team meeting");
  await click(".add-step");
  await p.fill(".step input[type=text]", "Finish outline");
  await save();
  await click(".expand");
  await click(".checklist input");
  await p.waitForFunction(() => document.querySelector(".expand")?.textContent.includes("1 of 1"));
  await p.fill("#search", "outline");
  assert.deepEqual(await p.locator("#results button span").allTextContents(), ["Walkthrough"]);
  await click("#clear-search");
  await click(".label");
  await click(".danger-link");
  await save();
  await click("#undo");
  await title("Walkthrough");
  await click("#collapse");
  assert.equal(await p.isVisible("#side"), false);
  await click("#collapse");
  await click("#preferences");
  await click("#customize");
  await p.selectOption("[name=accent]", "ocean");
  await save();
  assert.equal(await p.getAttribute("html", "data-accent"), "ocean");
  await click('[title="All tasks"]');
  await audit();
  console.log("Calendar, task details, undo, preferences and accessibility passed");
  await click("#reminders");
  await visible(".alarm-empty");
  await click("#calendar-export > summary");
  await visible("#calendar-empty");
  assert.equal(await p.isVisible("#calendar-download"), false);
  await click("#calendar-export > summary");
  await context.grantPermissions(["notifications"], { origin: baseURL });
  assert.equal(await p.evaluate(() => window.Notification?.permission), "granted");
  // Register the real worker in Chromium. Substitute the vendor subscription
  // service and delivery transports so the test cannot contact a real device.
  await p.evaluate(
    (data) => {
      let sub = null;
      PushManager.prototype.getSubscription = async () => sub;
      PushManager.prototype.subscribe = async (options) => {
        if (!options.userVisibleOnly || options.applicationServerKey.length !== 65)
          throw new Error("Missing key");
        sub = {
          toJSON: () => data,
          unsubscribe: async () => {
            sub = null;
            return true;
          },
        };
        return sub;
      };
    },
    {
      endpoint: "https://fcm.googleapis.com/fcm/send/" + randomUUID(),
      keys: {
        auth: randomBytes(16).toString("base64url"),
        p256dh: webpush.generateVAPIDKeys().publicKey,
      },
    },
  );
  const settingsRequest = p.waitForResponse(
    (response) => response.url() === baseURL + "/api/notifications",
  );
  await click("#delivery summary");
  assert.equal((await settingsRequest).status(), 200);
  // Exercise the real service worker, including the authenticated return receipt.
  const cdp = await context.newCDPSession(p);
  let registrationId;
  cdp.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
    for (const reg of registrations)
      if (reg.scopeURL === baseURL + "/" && !reg.isDeleted) registrationId = reg.registrationId;
  });
  await cdp.send("ServiceWorker.enable");
  await click("#push-toggle");
  await visible("#push-test");
  assert.equal(
    await p.evaluate(
      async () => new URL((await navigator.serviceWorker.ready).active.scriptURL).pathname,
    ),
    "/sw.js",
  );
  await click("#push-test");
  await p.waitForFunction(() =>
    document.querySelector("#push-result").textContent.includes("accepted"),
  );
  assert.equal(pushOut[0].kind, "test");
  assert.ok(registrationId);
  const deliverTest = (payload) =>
    cdp.send("ServiceWorker.deliverPushMessage", {
      origin: baseURL,
      registrationId,
      data: JSON.stringify(payload),
    });
  await deliverTest(pushOut[0]);
  await visible('#push-result[data-state="confirmed"]');
  const {
    rows: [sample],
  } = await db.query(`
    INSERT INTO reminder_deliveries(channel_id,task_id,due_at,sent_at)
    SELECT c.id,t.id,now()-interval '1 minute',now()
    FROM reminder_channels c JOIN lists l ON c.user_id=l.user_id
    JOIN tasks t ON t.list_id=l.id WHERE c.kind='push' LIMIT 1
    RETURNING receipt_id`);
  await click("#activity-refresh");
  await visible('#activity-list [data-state="accepted"]');
  await deliverTest({ kind: "reminder", tag: "test-activity", receipt: sample.receipt_id });
  await visible('#activity-list [data-state="confirmed"]');
  await p.setViewportSize({ width: 320, height: 710 });
  await audit();
  assert.ok(
    await p.evaluate(() => {
      const modal = document.querySelector("#alarm-center");
      return modal.scrollWidth <= modal.clientWidth;
    }),
    "Delivery history fits on mobile",
  );
  await p.setViewportSize({ width: 1366, height: 840 });
  await cdp.detach();
  console.log("Browser confirmations for test and scheduled alerts passed");
  await click("#email-toggle");
  await visible("#email-pin");
  await p.fill("#email-pin", emailOut[0].text.match(/\b\d{8}\b/)[0]);
  await click("#email-confirm");
  await p.waitForFunction(
    () => document.querySelector("#email-toggle").textContent === "Turn off email",
  );
  await audit();
  await click("#email-toggle");
  await click("#push-toggle");
  await p.waitForFunction(() => document.querySelector("#push-test").hidden);
  await click("#delivery summary");
  console.log("Worker registration, push controls and verified email opt-in passed");
  await p.keyboard.press("Escape");
  await click("#add");
  await p.fill("[name=label]", "Monthly check-in");
  await p.fill("[name=dueDate]", "2025-01-31");
  await click(".advanced-task summary");
  await p.selectOption("#repeat", "monthly");
  await p.selectOption("#remind-day", "1");
  await p.fill("#remind-time", "08:30");
  assert.match(await p.innerText(".next-hint"), /Feb 28/);
  await audit();
  await save();
  await visible("#reminder-banner");
  await click("#reminder-banner");
  await visible(".alarm-snooze");
  assert.match(await p.innerText(".alarm-detail"), /Jan 30/);
  await audit();
  await click(".alarm-snooze");
  await visible("#alarm-items .upcoming");
  assert.match(await p.innerText(".alarm-detail"), /Snoozed/);
  await p.setViewportSize({ width: 320, height: 710 });
  await click("#calendar-export > summary");
  await visible("#calendar-download");
  await p.locator("#calendar-choice option").nth(1).waitFor({ state: "attached" });
  assert.match(await p.innerText("#calendar-count"), /1 upcoming/);
  assert.ok(
    await p.evaluate(() => {
      const el = document.querySelector("#alarm-center");
      return el.scrollWidth <= el.clientWidth;
    }),
    "Calendar options fit on a narrow screen",
  );
  await audit();
  async function downloadCalendar() {
    const waiting = p.waitForEvent("download");
    await click("#calendar-download");
    const file = await waiting;
    assert.equal(file.suggestedFilename(), "devaro-reminders.ics");
    return readFile(await file.path(), "utf8");
  }
  const privateFile = await downloadCalendar();
  assert.match(privateFile, /BEGIN:VALARM/);
  assert.match(await p.innerText("#calendar-result"), /devaro-reminders.ics/);
  assert.doesNotMatch(privateFile, /Monthly check-in/);
  await p.selectOption("#calendar-choice", { index: 1 });
  await p.check("#calendar-options input");
  const namedFile = await downloadCalendar();
  assert.match(namedFile, /SUMMARY:Monthly check-in\r\n/);
  await click("#close-reminders");
  await click("#reminders");
  await click("#calendar-export > summary");
  await visible("#calendar-download");
  assert.equal(await p.isChecked("#calendar-options input"), false);
  await p.setViewportSize({ width: 1366, height: 840 });
  console.log("Mobile calendar downloads and privacy reset passed");
  await p.setViewportSize({ width: 320, height: 710 });
  await click("#mode-subscribe");
  await visible("#feed-create");
  assert.equal(await p.isChecked("#feed-titles"), false);
  await audit();
  await click("#feed-create");
  await visible("#feed-url");
  const url = await p.inputValue("#feed-url");
  const subscribed = await p.request.get(url);
  assert.equal(subscribed.status(), 200);
  const subscribedText = await subscribed.text();
  assert.match(subscribedText, /BEGIN:VALARM/);
  assert.doesNotMatch(subscribedText, /Monthly check-in/);
  await click("#feed-guide summary");
  await audit();
  assert.ok(
    await p.evaluate(() => {
      const el = document.querySelector("#alarm-center");
      return el.scrollWidth <= el.clientWidth;
    }),
    "Subscription fits on a phone",
  );
  await click("#feed-copy");
  await p.waitForFunction(() =>
    /Link copied|Copy the selected/.test(document.querySelector("#feed-status").textContent),
  );
  await click("#close-reminders");
  await p.waitForFunction(() => !document.querySelector("#feed-url").value);
  await click("#reminders");
  await click("#calendar-export > summary");
  await click("#mode-subscribe");
  await visible("#feed-previous");
  assert.equal(await p.inputValue("#feed-url"), "");
  await click("#feed-revoke");
  await click("#feed-keep");
  assert.equal((await p.request.get(url)).status(), 200);
  await click("#feed-revoke");
  await click("#feed-stop");
  await visible("#feed-create");
  assert.equal((await p.request.get(url)).status(), 404);
  await p.setViewportSize({ width: 1366, height: 840 });
  console.log("Calendar subscription, link privacy, mobile layout, copy and revocation passed");
  await p.reload();
  await visible(".schedule-tags");
  await click("#reminders");
  await visible("#alarm-items .upcoming");
  await click(".alarm-dismiss");
  await visible(".dismissed summary");
  await click(".dismissed summary");
  await click(".alarm-restore");
  await visible(".alarm-snooze");
  await click("#close-reminders");
  const recurring = p.locator(".task").filter({ hasText: "Monthly check-in" });
  await recurring.locator(".tick").click();
  await p.waitForFunction(
    () =>
      document.querySelectorAll(".task .label").length > 0 &&
      Array.from(document.querySelectorAll(".task .label")).filter(
        (b) => b.textContent === "Monthly check-in",
      ).length === 2,
  );
  assert.equal(await recurring.locator(".schedule-tags").count(), 1);
  await recurring.locator(".schedule-tags").click();
  await click(".advanced-task summary");
  assert.equal(await p.inputValue("[name=dueDate]"), "2025-02-28");
  assert.equal(await p.inputValue("#remind-time"), "08:30");
  assert.match(await p.innerText(".next-hint"), /Mar 31/);
  await click("#cancel");
  await p.setViewportSize({ width: 320, height: 720 });
  await click("#reminders");
  await visible(".alarm-snooze");
  assert.ok(
    await p.evaluate(() => {
      const modal = document.querySelector("#alarm-center");
      return modal.scrollWidth <= modal.clientWidth;
    }),
    "Mobile reminders fit",
  );
  await click(".alarm-title");
  await click(".advanced-task summary");
  await visible("#repeat");
  assert.ok(
    await p.evaluate(() => {
      const modal = document.querySelector("#dialog");
      return modal.scrollWidth <= modal.clientWidth;
    }),
    "Mobile task editor fits",
  );
  await p.selectOption("#repeat", "none");
  await p.selectOption("#remind-day", "");
  await save();
  assert.equal(await p.isVisible("#reminder-banner"), false);
  await p.setViewportSize({ width: 1366, height: 840 });
  console.log("Repeat preview, reminders, snooze, dismissal, restore and mobile scheduling passed");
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
  await audit();
  await click("#menu");
  await click("#logout");
  await visible("#account");
  assert.equal(new URL(p.url()).pathname, "/login");
  await p.goto("/dashboard#reminders");
  await visible("#account");
  assert.equal(new URL(p.url()).hash, "#reminders");
  await click("#forgot");
  await click("#other-recovery");
  await p.fill("#email", signupEmail);
  await p.fill("#code", recovery);
  const newPassword = randomUUID();
  await p.fill("#password", newPassword);
  await p.fill("#confirm", newPassword);
  await click("#submit");
  await visible("#new-key");
  assert.notEqual(await p.innerText("#new-key"), recovery);
  await click("#save-key a");
  await visible("#alarm-center");
  await click("#close-reminders");
  await visible(".quick-row");
  await title("Save when online");
  assert.deepEqual(errors, []);
  console.log("Reconnect, theme, phone layout, confirmations and logout passed");
} finally {
  await browser?.close();
  if (preview) await new Promise((resolve) => preview.close(resolve));
  if (server) await new Promise((resolve) => server.close(resolve));
  await db.end();
  try {
    if (created) await admin.query("DROP SCHEMA " + schema + " CASCADE");
  } finally {
    await admin.end();
  }
}
