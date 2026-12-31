import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const script = await readFile(new URL("../frontend/sw.js", import.meta.url), "utf8");

function setup(tabs = [], overrides = {}) {
  const handlers = new Map(),
    events = [];
  const self = {
    location: new URL("https://tasks.example.test/sw.js"),
    addEventListener: (name, handler) => handlers.set(name, handler),
    registration: {
      showNotification: async (title, options) => events.push({ title, ...options }),
    },
    clients: { matchAll: async () => tabs, openWindow: async (url) => events.push(url) },
  };
  Object.assign(self, overrides);
  runInNewContext(script, { self, URL, AbortSignal });
  return async (name, props) => {
    let done;
    handlers.get(name)({
      ...props,
      waitUntil: (value) => {
        done = value;
      },
    });
    assert.ok(done);
    await done;
    return events;
  };
}

test("Lock-screen notifications hide private task text, including malformed pushes", async () => {
  const emit = setup();
  const [first] = await emit("push", {
    data: { json: () => ({ kind: "reminder", tag: "receipt", title: "Confidential work" }) },
  });
  assert.equal(first.title, "Devaro Studio");
  assert.equal(first.tag, "receipt");
  assert.doesNotMatch(JSON.stringify(first), /Confidential/);
  const [, second] = await emit("push", {
    data: {
      json: () => {
        throw Error("malformed");
      },
    },
  });
  assert.match(second.body, /reminder is due/);
  const [, , third] = await emit("push", { data: { json: () => ({ kind: "test" }) } });
  assert.match(third.body, /working/);
});

test("A click reuses the dashboard or opens the reminder panel in a new tab", async () => {
  const results = [];
  const notification = { close: () => results.push("closed") };
  const other = [
    { url: "https://tasks.example.test/login" },
    { url: "https://other.example.test/dashboard" },
  ];
  const first = await setup(other)("notificationclick", { notification });
  assert.deepEqual(first, ["/dashboard#reminders"]);
  const existing = {
    url: "https://tasks.example.test/dashboard",
    focus: async () => results.push("focused"),
    postMessage: (message) => results.push(message.action),
  };
  const second = await setup([...other, existing])("notificationclick", { notification });
  assert.deepEqual(second, []);
  assert.deepEqual(results, ["closed", "closed", "focused", "open-reminders"]);
});

test("A push receipt follows successful notification handling without exposing private data", async () => {
  const calls = [];
  const tab = { postMessage: (event) => calls.push(event.action) };
  const message = {
    json: () => ({ kind: "test", receipt: "opaque-receipt", title: "Private title" }),
  };
  const emit = setup([tab], {
    registration: { showNotification: async () => calls.push("shown") },
    fetch: async (path, options) => {
      calls.push([path, options.method, options.credentials, JSON.parse(options.body)]);
      return { ok: true };
    },
  });
  await emit("push", { data: message });
  assert.deepEqual(calls, [
    "shown",
    ["/api/notifications/push/confirm", "POST", "same-origin", { receipt: "opaque-receipt" }],
    "delivery-confirmed",
  ]);
  let count = 0;
  const blocked = setup([tab], {
    registration: {
      showNotification: async () => {
        throw new Error("blocked");
      },
    },
    fetch: async () => count++,
  });
  await assert.rejects(blocked("push", { data: message }), /blocked/);
  assert.equal(count, 0);
  const offline = setup([tab], {
    fetch: async () => {
      throw Error("offline");
    },
  });
  assert.equal((await offline("push", { data: message })).length, 1);
  assert.equal(calls.length, 3);
});
