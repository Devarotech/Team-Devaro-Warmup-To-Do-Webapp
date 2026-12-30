import { tables, upgradeSnapshot } from "../database/studio-tables.mjs";
import { readFile } from "node:fs/promises";

// A low-traffic preview on plans without managed Postgres. Use a single private,
// site-scoped snapshot so a session rotation and its related writes are atomic.
// Publication must succeed BEFORE any new cookie or recovery key reaches a client.
const key = "studio-v1";
const dump =
  "SELECT json_build_object(" +
  tables.map((t) => `'${t}', (SELECT coalesce(json_agg(r), '[]'::json) FROM ${t} r)`).join(",") +
  ")::text AS snapshot";

export function snapshotDatabase(store) {
  let frozen = false;
  let db,
    version,
    queue = Promise.resolve();
  const client = {
    async query(text, values) {
      const result = await db.query(text, values);
      return { rows: result.rows, rowCount: result.affectedRows || result.rows.length };
    },
    async connect() {
      return client;
    },
    release() {},
  };
  async function load() {
    const current = await store.getWithMetadata(key, {
      type: "json",
      consistency: "strong",
      ...(version ? { etag: version } : {}),
    });
    if (current && !current.etag) throw Error("No database version");
    if (version && current?.etag === version) return;
    if (!db) {
      const { PGlite } = await import("@electric-sql/pglite");
      const template = await readFile("database/studio-empty.tar.gz").catch((error) => {
        if (error.code !== "ENOENT") throw error;
        return null;
      });
      const next = new PGlite(template ? { loadDataDir: new Blob([template]) } : {});
      // Local preview builds may reuse an older empty template. Apply the same
      // additive migrations before hydrating any saved rows.
      await next.exec(await readFile("database/schema.sql", "utf8"));
      await next.waitReady;
      db = next;
    }
    await db.transaction(async (tx) => {
      await tx.exec("TRUNCATE " + tables.join(","));
      if (!current) return;
      const data = upgradeSnapshot(current.data);
      for (const table of tables) {
        const rows = data?.[table];
        if (!Array.isArray(rows)) throw Error("Invalid Studio snapshot");
        if (rows.length)
          await tx.query(
            `INSERT INTO ${table} SELECT * FROM json_populate_recordset(NULL::${table}, $1::json)`,
            [JSON.stringify(rows)],
          );
      }
    });
    frozen = current?.data?.migrationFrozen === true;
    version = current?.etag;
  }
  async function run(event, invoke) {
    await load();
    const writes = !["GET", "HEAD"].includes(event.requestContext.http.method);
    if (writes && frozen) {
      return {
        statusCode: 503,
        headers: { "content-type": "application/json", "retry-after": "30" },
        body: JSON.stringify({ error: "Studio is updating storage. Try saving again shortly." }),
      };
    }
    const previous = version;
    // A thrown error, failed publish, or rejected request must force a reload.
    if (writes) version = undefined;
    const result = await invoke();
    if (!writes || result.statusCode >= 400) return result;
    await db.exec(
      "DELETE FROM deletions WHERE expires_at <= now(); DELETE FROM sessions WHERE expires_at <= now();",
    );
    const { rows } = await db.query(dump);
    const saved = await store.set(
      key,
      rows[0].snapshot,
      previous ? { onlyIfMatch: previous } : { onlyIfNew: true },
    );
    if (!saved.modified) {
      return {
        statusCode: 409,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ error: "Another change was saved first. Refresh and try again." }),
      };
    }
    version = saved.etag;
    return result;
  }
  // Serialize access to this instance's embedded connection. Different function
  // instances coordinate with strong reads and conditional writes at Netlify.
  client.execute = (event, invoke) => {
    const pending = queue.then(() => run(event, invoke));
    queue = pending.then(
      () => {},
      () => {},
    );
    return pending;
  };
  client.end = async () => {
    await queue;
    await db?.close();
  };
  return client;
}
