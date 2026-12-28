import serverless from "serverless-http";
import { createApp } from "../backend/app.js";
import { netlifyIdentity } from "../backend/identity.js";
import { makeHandler } from "./netlify-handler.mjs";

// Keep the same origin checks, session filter and private page gate as the
// Railway path. Adapt only requests already approved by that gate to Express.
export function makeLocalHandler({
  publicOrigin,
  database,
  identity = netlifyIdentity(publicOrigin),
}) {
  let api, pool;
  return (request, context = {}) => {
    const send = async (target, options) => {
      if (!api) {
        pool = database();
        api = serverless(createApp(pool, { production: true, origin: publicOrigin, identity }));
      }
      const url = new URL(target);
      const event = {
        version: "2.0",
        rawPath: url.pathname,
        rawQueryString: url.search.slice(1),
        requestContext: { http: { method: options.method, sourceIp: context.ip || "127.0.0.1" } },
        headers: { host: url.host, ...Object.fromEntries(options.headers) },
        body: options.body ? Buffer.from(options.body) : "",
      };
      const invoke = () => api(event, context);
      // Public provider discovery has no user data. Never forward a session
      // when it can be handled without loading the private workspace.
      const discovery =
        options.method === "GET" &&
        ["/api/auth/identity", "/api/auth/recovery"].includes(url.pathname);
      if (discovery) delete event.headers.cookie;
      let result;
      try {
        result = pool.execute && !discovery ? await pool.execute(event, invoke) : await invoke();
      } catch (error) {
        console.error("Studio request failed", error.name, error.code);
        throw error;
      }
      const headers = new Headers(result.headers);
      for (const cookie of result.cookies || []) headers.append("set-cookie", cookie);
      const empty = options.method === "HEAD" || [204, 304].includes(result.statusCode);
      const body = empty
        ? null
        : Buffer.from(result.body, result.isBase64Encoded ? "base64" : "utf8");
      return new Response(body, { status: result.statusCode, headers });
    };
    return makeHandler({ publicOrigin, serviceOrigin: publicOrigin, send })(request);
  };
}
