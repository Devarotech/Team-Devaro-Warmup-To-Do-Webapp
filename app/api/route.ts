import { env } from "cloudflare:workers";
const encode = (x: string) => new TextEncoder().encode(x);
const hex = (buf: ArrayBuffer) =>
  Array.from(new Uint8Array(buf), (n) => n.toString(16).padStart(2, "0")).join(
    "",
  );
const hash = async (s: string) =>
  hex(await crypto.subtle.digest("SHA-256", encode(s)));
async function derive(password: string, salt: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  return hex(
    await crypto.subtle.deriveBits(
      {
        name: "PBKDF2",
        hash: "SHA-256",
        salt: encode(salt),
        iterations: 100000,
      },
      key,
      256,
    ),
  );
}
const id = () => crypto.randomUUID();
export async function POST(req: Request) {
  const headers = new Headers({ "Cache-Control": "private, no-store" });
  const reply = (body: object, status = 200) =>
    Response.json(body, { status, headers });
  const fail = (error: string, status = 400) => reply({ error }, status);
  if (
    req.headers.get("content-type") !== "application/json" ||
    req.headers.get("sec-fetch-site") === "cross-site"
  )
    return fail("Invalid request", 403);
  const b = (await req.json().catch(() => null)) as Record<string, string>;
  if (!b || Object.values(b).some((x) => typeof x !== "string"))
    return fail("Invalid input");
  const { action, target = "", password = "" } = b;
  const email = (b.email || "").trim().toLowerCase(),
    value = (b.value || "").trim();
  const db = env.DB;
  const sql = (query: string, ...args: (string | number)[]) =>
    db.prepare(query).bind(...args);
  // Optional one-time demo setup. A unique owner ID keeps concurrent calls separate.
  const demo = "judge.devaro26@example.com";
  if (
    env.DEMO_HASH &&
    (action === "read" || email === demo) &&
    !(await sql("SELECT id FROM users WHERE email=?", demo).first())
  ) {
    const [salt, digest] = env.DEMO_HASH.split(":");
    const owner = id(),
      list = id();
    await db.batch([
      sql(
        "INSERT OR IGNORE INTO users VALUES(?,?,?,?)",
        owner,
        demo,
        salt,
        digest,
      ),
      sql(
        "INSERT INTO lists SELECT ?,id,? FROM users WHERE id=?",
        list,
        "Team launch checklist",
        owner,
      ),
      ...[
        "Review the project brief",
        "Build the sign-in page",
        "Check the mobile layout",
        "Record a short demo",
      ].map((label, i) =>
        sql(
          "INSERT INTO tasks SELECT ?,id,?,? FROM lists WHERE id=?",
          id(),
          label,
          Number(i < 2),
          list,
        ),
      ),
    ]);
  }
  const token = await hash(
    req.headers.get("cookie")?.match(/(?:^|; *)dv_session=([a-f0-9-]+)/)?.[1] ||
      "",
  );
  const cookie = (value: string, age: number) =>
    headers.set(
      "Set-Cookie",
      "dv_session=" +
        value +
        "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" +
        age +
        (new URL(req.url).protocol === "https:" ? "; Secure" : ""),
    );
  if (action === "logout") {
    await sql("DELETE FROM sessions WHERE token=?", token).run();
    cookie("", 0);
    return reply({});
  }
  let user = await sql(
    "SELECT u.id,u.email FROM users u JOIN sessions s ON s.owner=u.id WHERE s.token=? AND s.expires>?",
    token,
    Date.now(),
  ).first<{ id: string; email: string }>();
  if (action === "login" || action === "signup") {
    if (!email || !password.trim())
      return fail("Enter both your email and password.");
    if (!/^\S+@[^@\s]+\.\S+$/.test(email) || email.length > 254)
      return fail("Enter a valid email address.");
    if (password.length < 8 || password.length > 128)
      return fail("Use 8 to 128 characters for your password.");
    if (action === "signup") {
      const salt = id();
      user = { id: id(), email };
      const result = await sql(
        "INSERT OR IGNORE INTO users VALUES(?,?,?,?)",
        user.id,
        email,
        salt,
        await derive(password, salt),
      ).run();
      if (!result.meta.changes)
        return fail("This email already has an account. Please sign in.", 409);
    } else {
      const row = await sql("SELECT * FROM users WHERE email=?", email).first<{
        id: string;
        email: string;
        salt: string;
        digest: string;
      }>();
      const digest = await derive(password, row?.salt || id());
      if (!row || digest !== row.digest)
        return fail("Incorrect email or password.");
      user = { id: row.id, email };
    }
    const raw = id() + id();
    await db.batch([
      sql(
        "DELETE FROM sessions WHERE token=? OR expires<=?",
        token,
        Date.now(),
      ),
      sql(
        "INSERT INTO sessions VALUES(?,?,?)",
        await hash(raw),
        user.id,
        Date.now() + 604800000,
      ),
    ]);
    cookie(raw, 604800);
  }
  if (!user) return fail("Please sign in again.", 401);
  const owner = user.id;
  if (
    ["create", "rename", "add", "edit"].includes(action) &&
    (!value ||
      value.length > (["create", "rename"].includes(action) ? 80 : 300))
  )
    return fail("Enter a name within the character limit.");
  const own = " IN (SELECT id FROM lists WHERE owner=?)";
  let selected = "";
  let change;
  switch (action) {
    case "create":
      selected = id();
      change = sql("INSERT INTO lists VALUES(?,?,?)", selected, owner, value);
      break;
    case "rename":
      change = sql(
        "UPDATE lists SET name=? WHERE id=? AND owner=?",
        value,
        target,
        owner,
      );
      break;
    case "remove":
      change = sql("DELETE FROM lists WHERE id=? AND owner=?", target, owner);
      break;
    case "add":
      change = sql(
        "INSERT INTO tasks(id,list,label) SELECT ?,id,? FROM lists WHERE id=? AND owner=?",
        id(),
        value,
        target,
        owner,
      );
      break;
    case "edit":
      change = sql(
        "UPDATE tasks SET label=? WHERE id=? AND list" + own,
        value,
        target,
        owner,
      );
      break;
    case "toggle":
      change = sql(
        "UPDATE tasks SET done=1-done WHERE id=? AND list" + own,
        target,
        owner,
      );
      break;
    case "delete":
      change = sql(
        "DELETE FROM tasks WHERE id=? AND list" + own,
        target,
        owner,
      );
      break;
    case "login":
    case "signup":
    case "read":
      break;
    default:
      return fail("Unknown action");
  }
  if (change && !(await change.run()).meta.changes)
    return fail("This entry is unavailable. Refresh your lists.", 404);
  const [lists, tasks] = await db.batch([
    sql("SELECT id,name FROM lists WHERE owner=? ORDER BY rowid", owner),
    sql("SELECT * FROM tasks WHERE list" + own + " ORDER BY done,rowid", owner),
  ]);
  return reply({
    email: user.email,
    lists: lists.results,
    tasks: tasks.results,
    selected,
  });
}
