import { publicPage } from "../backend/public-pages.js";
import { readFile } from "node:fs/promises";

// All dynamic traffic stays on the Netlify origin. There is no browser database key
// and no additional worker claiming tasks from the 3.0 reminder queue.
const security = {
  "Cache-Control": "private, no-store",
  "Netlify-CDN-Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "Content-Security-Policy":
    "default-src 'self'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; object-src 'none'; img-src 'self' data: blob:; script-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self'",
};
const fail = (status, error) => Response.json({ error }, { status, headers: security });
const redirect = (path) =>
  new Response(null, { status: 302, headers: { ...security, Location: path } });
async function reconnect(method) {
  const body = method === "HEAD" ? null : await readFile("frontend/unavailable.html");
  return new Response(body, {
    status: 503,
    headers: { ...security, "Content-Type": "text/html; charset=utf-8", "Retry-After": "15" },
  });
}
const pages = { "/login": "index", "/dashboard": "dashboard" };
const forwarded = ["user-agent", "x-account", "x-revision", "x-mutation", "if-none-match"];
const returned = [
  "content-type",
  "content-disposition",
  "etag",
  "retry-after",
  "ratelimit",
  "ratelimit-policy",
];

export function makeHandler({
  publicOrigin,
  serviceOrigin,
  send = fetch,
  verification = process.env.GOOGLE_SITE_VERIFICATION,
}) {
  return async (request) => {
    const { pathname, search, origin } = new URL(request.url);
    const method = request.method;
    const reads = method === "GET" || method === "HEAD";
    const api = pathname.startsWith("/api/");
    const calendar = pathname === "/calendar/reminders.ics";
    const policy = pathname === "/privacy" || pathname === "/terms";
    const page = policy || pathname === "/" || Object.hasOwn(pages, pathname);
    if (!page && !api && !calendar && pathname !== "/healthz") return fail(404, "Page not found.");
    if (!reads) {
      if (!api || !["POST", "PATCH", "DELETE"].includes(method))
        return fail(405, "Method not allowed.");
      // Validate the original browser request before making the trusted server hop.
      if (
        origin !== publicOrigin ||
        request.headers.get("origin") !== publicOrigin ||
        request.headers.get("sec-fetch-site") === "cross-site"
      )
        return fail(403, "Submit this form from Devaro.");
      if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") || ""))
        return fail(415, "Expected a JSON request.");
    }
    const headers = new Headers();
    const session = (request.headers.get("cookie") || "").match(
      /(?:^|;\s*)devaro_session=([\w-]{43})(?:;|$)/,
    );
    if (session && !calendar) headers.set("cookie", "devaro_session=" + session[1]);
    const options = { method, headers, redirect: "manual", signal: AbortSignal.timeout(11500) };
    try {
      if (page) {
        let destination = "/login";
        // A recovery email may open in a browser with an existing session.
        const params = new URLSearchParams(search);
        const callback =
          pathname === "/login" && ["callback", "forgot", "google"].some((key) => params.has(key));
        if (session && !callback && !policy) {
          const check = await send(serviceOrigin + "/", { ...options, method: "HEAD" });
          const location = check.headers.get("location");
          if (check.status === 302 && Object.hasOwn(pages, location)) destination = location;
          else if (check.status !== 200 || check.headers.get("x-devaro-page") !== "home")
            return reconnect(method);
        }
        if (policy || (pathname === "/" && destination === "/login")) {
          const body =
            method === "HEAD" ? null : await publicPage(pathname, publicOrigin, verification);
          return new Response(body, {
            headers: {
              ...security,
              "X-Robots-Tag": "index, follow",
              "Content-Type": "text/html; charset=utf-8",
            },
          });
        }
        if (pathname !== destination) return redirect(destination);
        const content =
          method === "HEAD" ? null : await readFile("frontend/" + pages[destination] + ".html");
        return new Response(content, {
          headers: { ...security, "Content-Type": "text/html; charset=utf-8" },
        });
      }
      for (const key of forwarded)
        if (request.headers.has(key)) headers.set(key, request.headers.get(key));
      if (!reads) {
        headers.set("origin", serviceOrigin);
        headers.set("content-type", "application/json");
        options.body = await request.arrayBuffer();
        if (options.body.byteLength > 256 * 1024) return fail(413, "Request is too large.");
      }
      const target = new URL(serviceOrigin);
      target.pathname = pathname;
      target.search = search;
      const result = await send(target, options);
      const type = result.headers.get("content-type") || "";
      if (
        result.status !== 304 &&
        !type.startsWith("application/json") &&
        !(calendar && (type.startsWith("text/calendar") || type.startsWith("text/plain")))
      )
        return fail(503, "Couldn’t reach Devaro. Try again shortly.");
      const output = new Headers(security);
      for (const name of returned)
        if (result.headers.has(name)) output.set(name, result.headers.get(name));
      // Relay only the app's host-only session, including deletion on logout.
      const cookie = result.headers.get("set-cookie");
      if (
        api &&
        cookie &&
        /^devaro_session=[\w-]*;/.test(cookie) &&
        !/(?:^|;)\s*domain=/i.test(cookie)
      )
        output.set("set-cookie", cookie);
      const body = method === "HEAD" || result.status === 304 ? null : await result.arrayBuffer();
      return new Response(body, { status: result.status, headers: output });
    } catch {
      if (page) return reconnect(method);
      return fail(503, "Couldn’t reach Devaro. Check your connection and try again.");
    }
  };
}
