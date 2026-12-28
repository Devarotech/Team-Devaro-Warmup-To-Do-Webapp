import { getDatabase } from "@netlify/database";
import { makeLocalHandler } from "../../deploy/netlify-express.mjs";
import { makeHandler } from "../../deploy/netlify-handler.mjs";

export const config = {
  path: [
    "/",
    "/privacy",
    "/terms",
    "/login",
    "/dashboard",
    "/api/*",
    "/healthz",
    "/calendar/reminders.ics",
  ],
};

// A Studio deployment must opt in to its own origins. Never default to the
// ATF service, which has a different database schema and real user accounts.
const publicOrigin = process.env.STUDIO_PUBLIC_ORIGIN;
const serviceOrigin = process.env.STUDIO_API_ORIGIN;
function isOrigin(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.origin === value;
  } catch {
    return false;
  }
}
function configure() {
  const unavailable = () =>
    Response.json({ error: "Studio deployment is not configured." }, { status: 503 });
  if (!isOrigin(publicOrigin) || publicOrigin === "https://devaro-todo.netlify.app")
    return unavailable;
  if (process.env.STUDIO_BACKEND === "netlify" && !serviceOrigin) {
    return makeLocalHandler({
      publicOrigin,
      database: () => {
        // Netlify attaches only the database belonging to this site and deploy.
        const { pool } = getDatabase();
        pool.on("error", (error) => console.error("Studio database connection error", error.code));
        return pool;
      },
    });
  }
  if (
    !isOrigin(serviceOrigin) ||
    publicOrigin === serviceOrigin ||
    serviceOrigin === "https://devaro-v3-preview-production.up.railway.app"
  )
    return unavailable;
  return makeHandler({ publicOrigin, serviceOrigin });
}
export default configure();
