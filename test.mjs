// Exercise the route against the actual SQL schema using Node's SQLite.
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import assert from "node:assert/strict";
const db = new DatabaseSync(":memory:");
db.exec(readFileSync("drizzle/0000_tasks.sql", "utf8"));
globalThis.env = {
  DB: {
    prepare(q) {
      const s = db.prepare(q);
      return {
        bind(...args) {
          return {
            first: () => s.get(...args),
            run: () => ({ meta: s.run(...args) }),
            all: () => ({ results: s.all(...args) }),
          };
        },
      };
    },
    batch: (entries) => entries.map((s) => s.all()),
  },
};
const source = readFileSync("app/api/route.ts", "utf8").replace(
  /^import .*cloudflare:workers.*$/m,
  "",
);
const { POST } = await import(
  "data:text/javascript;base64," +
    Buffer.from(stripTypeScriptTypes(source)).toString("base64")
);
let cookie = "";
async function call(action, args = {}, status = 200) {
  const res = await POST(
    new Request("https://example.org/api", {
      method: "POST",
      headers: { cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ action, ...args }),
    }),
  );
  const body = await res.json();
  assert.equal(res.status, status, action + " " + JSON.stringify(body));
  assert.match(res.headers.get("cache-control"), /no-store/);
  if (res.ok && ["signup", "login", "logout"].includes(action)) {
    const header = res.headers.get("set-cookie");
    for (const flag of ["HttpOnly", "SameSite=Lax", "Secure"])
      assert.ok(header?.includes(flag), "Missing cookie setting " + flag);
    cookie = header.split(";")[0];
  }
  return body;
}
const a = { email: "a@example.org", password: crypto.randomUUID() };
await call("read", {}, 401);
await call("signup", {}, 400);
await call("signup", { ...a, password: "        " }, 400);
await call("login", { ...a, email: "" }, 400);
await call("signup", a);
await call("signup", a, 409);
await call("signup", { ...a, email: " A@EXAMPLE.ORG " }, 409);
await call("create", { value: "   " }, 400);
const list = (await call("create", { value: "Work" })).selected;
await call("add", { target: list, value: "   " }, 400);
await call("rename", { target: list, value: "Launch" });
const task = (await call("add", { target: list, value: "Test" })).tasks[0].id;
await call("edit", { target: task, value: "Review" });
assert.equal((await call("toggle", { target: task })).tasks[0].done, 1);
const first = cookie;
cookie = "";
await call("signup", { ...a, email: "b@example.org" });
assert.deepEqual((await call("read")).lists, []);
for (const action of ["add", "rename", "remove", "edit", "toggle", "delete"])
  await call(
    action,
    {
      target: ["add", "rename", "remove"].includes(action) ? list : task,
      value: "Other",
    },
    404,
  );
await call("logout");
await call("login", { ...a, password: crypto.randomUUID() }, 400);
const other = await call("login", a);
assert.equal(other.lists[0].name, "Launch");
assert.equal(other.tasks[0].label, "Review");
assert.equal((await call("toggle", { target: task })).tasks[0].done, 0);
await call("delete", { target: task });
await call("add", { target: list, value: "Cleanup" });
await call("remove", { target: list });
assert.equal(db.prepare("select count(*) as n from tasks").get().n, 0);
await call("logout");
await call("read", {}, 401);
cookie = first;
await call("read");
await call("logout");
cookie = first;
await call("read", {}, 401);
await call("login", a);
db.exec("UPDATE sessions SET expires=0");
await call("read", {}, 401);
console.log(
  "Passed authentication, persistence, ownership, list and task tests.",
);
