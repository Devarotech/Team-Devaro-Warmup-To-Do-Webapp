import { previewRoutes } from "./preview.js";
import { publicPage } from "./public-pages.js";
import express from "express";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { fileURLToPath } from "node:url";
import { sessionLookup } from "./session.js";
import { accounts } from "./routes/accounts.js";
import { calendarFeed } from "./routes/calendar.js";
import { notifications } from "./routes/notifications.js";
import { lists } from "./routes/lists.js";
import { RequestError } from "./validation.js";

const root = fileURLToPath(new URL("../frontend/", import.meta.url));
const fonts = fileURLToPath(
  new URL("../node_modules/@fontsource-variable/dm-sans/", import.meta.url),
);

export function createApp(
  pool,
  {
    production = false,
    preview = false,
    origin,
    sendRecovery,
    identity,
    delivery,
    railway = false,
  } = {},
) {
  if (
    production &&
    (!origin || new URL(origin).protocol !== "https:" || new URL(origin).origin !== origin)
  ) {
    throw new Error("Set APP_ORIGIN to the public HTTPS origin without a trailing slash.");
  }
  const app = express();
  // Railway's public edge forwards requests to Express. Keep login limits per client.
  if (production && railway) app.set("trust proxy", 1);
  app.use(
    helmet({
      strictTransportSecurity: production,
      contentSecurityPolicy: {
        directives: {
          "default-src": ["'self'"],
          "style-src": ["'self'"],
          "font-src": ["'self'"],
          "frame-ancestors": ["'none'"],
          "upgrade-insecure-requests": production ? [] : null,
        },
      },
    }),
  );

  app.get("/healthz", async (_req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      await pool.query(
        `SELECT (SELECT version FROM studio_boards LIMIT 0),(SELECT studio_security FROM users LIMIT 0),(SELECT studio_extras FROM users LIMIT 0), (SELECT device FROM sessions LIMIT 0), t.effort,t.stage,t.quadrant, pe.imported, t.subtasks, t.schedule, t.starred, t.estimate_minutes,t.time_block, (SELECT focus_session FROM users LIMIT 0), pe.checks, d.due_at, d.receipt_id, d.confirmed_at, d.retry_pending, p.accepted, c.titles
          FROM tasks t CROSS JOIN planner_entries pe CROSS JOIN reminder_deliveries d CROSS JOIN calendar_subscriptions c
          CROSS JOIN push_tests p LIMIT 0`,
      );
      res.json({ ready: true });
    } catch {
      res.status(503).json({ ready: false });
    }
  });
  for (const file of ["robots.txt", "sitemap.xml"]) {
    app.get("/" + file, (_req, res) => res.sendFile(file, { root }));
  }
  app.get("/sw.js", (_req, res) =>
    res.set("Cache-Control", "no-cache").sendFile("sw.js", { root }),
  );
  app.get("/unsubscribe", (_req, res) => res.sendFile("unsubscribe.html", { root }));
  app.get("/calendar/reminders.ics", calendarFeed(pool));
  app.get("/demo", (_req, res) => res.sendFile("demo.html", { root }));
  app.get("/assets/vendor-ical.js", (_req, res) =>
    res.sendFile(
      fileURLToPath(new URL("../node_modules/ical.js/dist/ical.min.js", import.meta.url)),
    ),
  );
  app.use("/assets", express.static(root + "assets"));
  app.use("/fonts", express.static(fonts, { index: false }));
  app.use((req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    if (!["GET", "HEAD"].includes(req.method)) {
      // Only same-origin JSON writes. Ordinary cross-origin forms cannot send this media type.
      const expected = origin || req.protocol + "://" + req.get("host");
      if (
        (req.get("origin") && req.get("origin") !== expected) ||
        req.get("sec-fetch-site") === "cross-site"
      ) {
        throw new RequestError(403, "Submit this form from Devaro.");
      }
      if (!req.is("application/json")) throw new RequestError(415, "Expected a JSON request.");
    }
    next();
  });
  app.use(express.json({ limit: "256kb" }), cookieParser(), sessionLookup(pool));
  app.get(["/", "/privacy", "/terms"], async (req, res) => {
    if (req.path === "/" && req.user) return res.redirect("/dashboard");
    if (preview && !production && req.path === "/" && !req.query.about)
      return res.redirect("/login");
    const path = req.path.toLowerCase().replace(/\/$/, "") || "/";
    if (path === "/") res.set("X-Devaro-Page", "home");
    res
      .set("Referrer-Policy", "no-referrer")
      .send(
        await publicPage(
          path,
          origin || "https://devaro-studio.netlify.app",
          process.env.GOOGLE_SITE_VERIFICATION,
        ),
      );
  });
  app.get("/login", (req, res) =>
    req.user && !["callback", "forgot", "google"].some((key) => Object.hasOwn(req.query, key))
      ? res.redirect("/dashboard")
      : res.sendFile("index.html", { root }),
  );
  app.get("/dashboard", (req, res) =>
    req.user ? res.sendFile("dashboard.html", { root }) : res.redirect("/login"),
  );
  if (preview && !production) previewRoutes(app, pool, origin?.startsWith("https:") ?? false);
  app.use(
    "/api/auth",
    accounts(pool, production || origin?.startsWith("https:") === true, sendRecovery, identity),
  );
  app.use("/api/notifications", notifications(pool, delivery));
  app.use("/api", lists(pool));
  app.use((req, res) => res.status(404).json({ error: "Page not found." }));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof RequestError)
      return res.status(error.status).json({ error: error.message });
    if (error.type === "entity.too.large")
      return res.status(413).json({ error: "Request is too large." });
    if (error.type === "entity.parse.failed")
      return res.status(400).json({ error: "Invalid JSON." });
    if (error.status >= 400 && error.status < 500)
      return res.status(error.status).json({ error: "Invalid request." });
    console.error("Request failed", error.code || error.name);
    res.status(500).json({ error: "We couldn't complete that request. Please try again." });
  });
  return app;
}
