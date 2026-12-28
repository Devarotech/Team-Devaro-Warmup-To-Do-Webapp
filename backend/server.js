import { netlifyIdentity } from "./identity.js";
import { createDelivery, runWorker } from "./delivery.js";
import { openDatabase } from "./database.js";
import { createApp } from "./app.js";

const pool = openDatabase();
const production = process.env.NODE_ENV === "production";
const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || "127.0.0.1";

try {
  await pool.query("SELECT id FROM users LIMIT 0");
  const delivery = await createDelivery(pool, {
    origin: process.env.APP_ORIGIN || "http://127.0.0.1:" + (process.env.PORT || 3000),
  });
  const app = createApp(pool, {
    delivery,
    production,
    preview: process.env.STUDIO_PREVIEW === "true" && !process.env.NETLIFY_IDENTITY_ORIGIN,
    identity: netlifyIdentity(process.env.NETLIFY_IDENTITY_ORIGIN),
    origin: process.env.APP_ORIGIN,
    railway: Boolean(process.env.RAILWAY_SERVICE_ID),
  });

  const server = app.listen(port, host, () =>
    console.log("Devaro listening on " + host + ":" + port),
  );
  setInterval(
    () =>
      pool
        .query("DELETE FROM deletions WHERE expires_at<=now()")
        .catch(() => console.warn("Undo cleanup delayed")),
    60000,
  ).unref();
  const stopWorker = runWorker(pool, delivery);
  const shutdown = () =>
    server.close(async () => {
      await stopWorker();
      await pool.end();
    });
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
} catch (error) {
  console.error("Check DATABASE_URL and run npm run db:init before starting.", error.code);
  await pool.end();
  process.exitCode = 1;
}
