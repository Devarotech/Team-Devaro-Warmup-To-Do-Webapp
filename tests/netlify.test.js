import test from "node:test";
import assert from "node:assert/strict";
import { makeHandler } from "../deploy/netlify-handler.mjs";
const publicOrigin = "https://devaro-studio.netlify.app";
const serviceOrigin = "https://studio-api.example.org";
const cookie = "devaro_session=" + "a".repeat(43);
const request = (path, opts) => new Request(publicOrigin + path, opts);
const json = { origin: publicOrigin, "content-type": "application/json" };
const serve = (send) => makeHandler({ publicOrigin, serviceOrigin, send });

test("Netlify serves sign-in privately and checks a session before serving the dashboard", async () => {
  let calls = 0;
  const handler = serve(async (url, opts) => {
    calls++;
    assert.equal(url, serviceOrigin + "/");
    assert.equal(opts.method, "HEAD");
    assert.equal(opts.redirect, "manual");
    assert.equal(opts.headers.get("cookie"), cookie);
    return new Response(null, { status: 302, headers: { location: "/dashboard" } });
  });
  assert.equal((await handler(request("/dashboard"))).headers.get("location"), "/login");
  const login = await handler(request("/login"));
  assert.match(await login.text(), /Welcome back/);
  assert.equal(calls, 0);
  assert.equal(
    (await handler(request("/", { headers: { cookie } }))).headers.get("location"),
    "/dashboard",
  );
  for (const action of ["callback", "forgot", "google"]) {
    const reset = await handler(request("/login?" + action + "=1", { headers: { cookie } }));
    assert.equal(reset.status, 200);
    assert.match(await reset.text(), /id="confirm"/);
  }
  const page = await handler(request("/dashboard", { headers: { cookie } }));
  assert.equal(page.status, 200);
  assert.match(await page.text(), /id="alarm-center"/);
  assert.match(page.headers.get("cache-control"), /no-store/);
  assert.match(page.headers.get("content-security-policy"), /frame-ancestors 'none'/);
  assert.equal(calls, 2);
});

test("The Netlify function checks the browser origin before relaying JSON changes", async () => {
  let count = 0;
  const handler = serve(async () => {
    count++;
    throw Error("unexpected call");
  });
  const post = (headers, path = "/api/lists") =>
    handler(request(path, { method: "POST", headers, body: "{}" }));
  assert.equal((await post({ ...json, origin: "https://another.netlify.app" })).status, 403);
  assert.equal((await post({ ...json, "sec-fetch-site": "cross-site" })).status, 403);
  assert.equal((await post({ "content-type": "application/json" })).status, 403);
  assert.equal((await post({ origin: publicOrigin })).status, 415);
  assert.equal((await post(json, "/calendar/reminders.ics")).status, 405);
  assert.equal((await post(json, "/another")).status, 404);
  assert.equal(
    (
      await handler(
        new Request("https://another.netlify.app/api/lists", { method: "POST", headers: json }),
      )
    ).status,
    403,
  );
  assert.equal(count, 0);
});

test("Netlify preserves revision checks and only forwards the app cookie to the fixed backend", async () => {
  const handler = serve(async (url, options) => {
    assert.equal(url.href, serviceOrigin + "/api/tasks/123");
    assert.equal(options.headers.get("origin"), serviceOrigin);
    assert.equal(options.headers.get("cookie"), cookie);
    assert.equal(options.headers.get("authorization"), null);
    assert.equal(options.headers.get("x-account"), "owner");
    assert.equal(options.headers.get("x-revision"), "42");
    assert.equal(options.headers.get("x-mutation"), "op");
    assert.equal(Buffer.from(options.body).toString(), '{"done":true}');
    return Response.json(
      { revision: 43 },
      {
        headers: {
          "set-cookie": cookie + "; Path=/; Secure; HttpOnly; SameSite=Lax",
          "cache-control": "public",
        },
      },
    );
  });
  const res = await handler(
    request("/api/tasks/123", {
      method: "PATCH",
      headers: {
        ...json,
        cookie: "unrelated=a; " + cookie + "; another=b",
        authorization: "unrelated",
        "x-account": "owner",
        "x-revision": "42",
        "x-mutation": "op",
      },
      body: '{"done":true}',
    }),
  );
  assert.equal(res.status, 200);
  assert.match(res.headers.get("set-cookie"), /Secure; HttpOnly/);
  assert.match(res.headers.get("cache-control"), /no-store/);
  assert.deepEqual(await res.json(), { revision: 43 });
});

test("Calendar requests keep their private query and never forward a browser session", async () => {
  const handler = serve(async (url, options) => {
    assert.equal(url.href, serviceOrigin + "/calendar/reminders.ics?key=sample");
    assert.equal(options.headers.has("cookie"), false);
    assert.equal(options.headers.get("if-none-match"), "saved");
    return new Response(null, { status: 304, headers: { etag: "saved" } });
  });
  const result = await handler(
    request("/calendar/reminders.ics?key=sample", {
      headers: { cookie, "if-none-match": "saved" },
    }),
  );
  assert.equal(result.status, 304);
  assert.equal(result.headers.get("etag"), "saved");
});

test("Unexpected redirects and outages return a retryable error without backend details", async () => {
  for (const send of [
    async () => {
      throw Error("internal");
    },
    async () => Response.redirect("https://example.com"),
  ]) {
    const result = await serve(send)(request("/api/lists"));
    assert.equal(result.status, 503);
    assert.doesNotMatch(await result.text(), /internal|example.com/);
    const page = await serve(send)(request("/dashboard", { headers: { cookie } }));
    assert.equal(page.status, 503);
    assert.match(page.headers.get("content-type"), /text\/html/);
    assert.match(await page.text(), /Try again/);
  }
});

test("Public pages work without Railway, even for signed-in users reading policies", async () => {
  let calls = 0;
  const verification = "A_valid-verification-token";
  const handler = makeHandler({
    publicOrigin,
    serviceOrigin,
    verification,
    send: async () => {
      calls++;
      throw Error("offline");
    },
  });
  for (const path of ["/", "/privacy", "/terms"]) {
    const opts = path === "/" ? {} : { headers: { cookie } };
    const response = await handler(request(path, opts));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-robots-tag"), "index, follow");
    const html = await response.text();
    assert.ok(html.includes('rel="canonical" href="' + publicOrigin + path + '"'));
    assert.ok(html.includes('href="mailto:omokunmi2017@gmail.com"'));
    assert.doesNotMatch(html, /\{\{\w+\}\}/);
    if (path === "/") {
      assert.ok(
        html.includes('<meta name="google-site-verification" content="' + verification + '" />'),
      );
      assert.ok(html.includes("/assets/identity-return.js"));
      assert.ok(html.includes('href="/login?signup=1"'));
    } else {
      assert.doesNotMatch(html, /google-site-verification/);
      assert.match(html, /class="legal wrap"/);
    }
    const head = await handler(request(path, { ...opts, method: "HEAD" }));
    assert.equal(head.status, 200);
    assert.equal(await head.text(), "");
  }
  const login = await handler(request("/login?signup=1"));
  assert.match(login.headers.get("x-robots-tag"), /noindex/);
  assert.doesNotMatch(await login.text(), /google-site-verification/);
  assert.equal(calls, 0);
});

test("Verification cannot be supplied via query parameters or HTML injection", async () => {
  for (const verification of [
    "",
    'abc123456789"><script>alert(1)</script>',
    '<meta name="google-site-verification" content="abcdefghijk">',
  ]) {
    const handler = makeHandler({ publicOrigin, serviceOrigin, verification });
    const res = await handler(request("/?google-site-verification=user-supplied-value"));
    assert.equal(res.status, 200);
    assert.doesNotMatch(
      await res.text(),
      /google-site-verification|user-supplied-value|alert\(1\)/,
    );
  }
});
test("Expired cookies resolve to the public home with either API version", async () => {
  for (const [status, headers] of [
    [302, { location: "/login" }],
    [200, { "x-devaro-page": "home" }],
  ]) {
    const handler = serve(async () => new Response(null, { status, headers }));
    const res = await handler(request("/", { headers: { cookie } }));
    assert.equal(res.status, 200);
    assert.match(await res.text(), /Interactive sample task list/);
    assert.equal(
      (await handler(request("/dashboard", { headers: { cookie } }))).headers.get("location"),
      "/login",
    );
  }
});
