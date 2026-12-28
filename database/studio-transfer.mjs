// Operator-only migration for a Studio preview. This module is never imported
// by the app. It accepts credentials through the operator's process environment.
import { getStore } from "@netlify/blobs";
import { initialize, openDatabase } from "../backend/database.js";
import { importStudioSnapshot } from "./import-studio.mjs";

const { STUDIO_SITE_ID: siteID, NETLIFY_AUTH_TOKEN: token, STUDIO_DIRECT_URL } = process.env;
const action = process.argv[2];
if (!siteID || siteID === "9d74df75-f029-4ce4-81f2-5b21f27cf9bf" || !token)
  throw Error("Set STUDIO_SITE_ID and authorize Netlify for the separate Studio site.");
if (!["freeze", "resume", "import"].includes(action))
  throw Error("Choose freeze, import or resume.");
const store = getStore({ name: "studio-private", siteID, token, consistency: "strong" });
const key = "studio-v1";
async function transfer() {
  const snapshot = await store.getWithMetadata(key, { type: "json" });
  if (!snapshot?.etag || !Array.isArray(snapshot.data?.users)) throw Error("Missing snapshot");
  const frozen = snapshot.data.migrationFrozen === true;
  if (action !== "import") {
    const freeze = action === "freeze";
    if (frozen !== freeze) {
      const result = await store.setJSON(
        key,
        { ...snapshot.data, migrationFrozen: freeze },
        { onlyIfMatch: snapshot.etag },
      );
      if (!result.modified) throw Error("Snapshot changed");
    }
    console.log(freeze ? "Studio preview writes paused." : "Studio preview writes resumed.");
    return;
  }
  if (!frozen) throw Error("Pause preview writes first");
  const url = new URL(STUDIO_DIRECT_URL);
  if (
    !["postgresql:", "postgres:"].includes(url.protocol) ||
    !/^ep-[a-z0-9-]+\.[a-z0-9.-]+\.neon\.tech$/.test(url.hostname) ||
    url.hostname.split(".")[0].endsWith("-pooler") ||
    url.pathname.length < 2
  )
    throw Error("Set STUDIO_DIRECT_URL to the new Studio database.");
  url.search = "?sslmode=verify-full";
  const pool = openDatabase(url.href);
  try {
    const { rows } = await pool.query(
      "SELECT 1 FROM pg_tables WHERE schemaname = current_schema() LIMIT 1",
    );
    if (rows.length) throw Error("Target is not an empty database");
    await initialize(pool);
    const counts = await importStudioSnapshot(pool, snapshot.data);
    console.log("Studio import verified.", counts);
  } finally {
    await pool.end();
  }
}
try {
  await transfer();
} catch (error) {
  // Client errors can include credentials or user records. Only report codes.
  console.error("Studio transfer stopped.", error.code ?? error.name);
  process.exitCode = 1;
}
