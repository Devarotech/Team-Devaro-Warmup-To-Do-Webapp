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
export default isOrigin(publicOrigin) && isOrigin(serviceOrigin) && publicOrigin !== serviceOrigin
  ? makeHandler({ publicOrigin, serviceOrigin })
  : () => Response.json({ error: "Studio deployment origins are missing." }, { status: 503 });
