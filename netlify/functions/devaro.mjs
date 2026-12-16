import { makeHandler } from "../../deploy/netlify-handler.mjs";

export const config = {
  path: ["/", "/login", "/dashboard", "/api/*", "/healthz", "/calendar/reminders.ics"],
};

export default makeHandler({
  publicOrigin: "https://devaro-todo.netlify.app",
  serviceOrigin: "https://devaro-v3-preview-production.up.railway.app",
});
