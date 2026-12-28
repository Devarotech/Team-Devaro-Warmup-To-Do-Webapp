import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { netlifyIdentity } from "../backend/identity.js";

const origin = "https://devaro-studio.netlify.app",
  base = origin + "/.netlify/identity/";
const access = randomUUID(),
  email = "test@example.org",
  id = randomUUID();
const profile = {
  email,
  id,
  recovery_sent_at: new Date().toISOString(),
  confirmation_sent_at: new Date(0).toISOString(),
  confirmed_at: new Date().toISOString(),
  app_metadata: { provider: "google" },
};

test("Google requires a confirmed Google profile from this exact Identity project", async () => {
  assert.equal(netlifyIdentity(), null);
  assert.throws(() => netlifyIdentity("https://untrusted.example.org"));
  let result = profile;
  const api = netlifyIdentity(origin, async (url, options) => {
    assert.equal(url, base + "user");
    assert.equal(options.headers.Authorization, "Bearer " + access);
    assert.equal(options.redirect, "error");
    return Response.json(result);
  });
  assert.equal((await api.google(access)).email, email);
  result = { ...profile, confirmed_at: null };
  await assert.rejects(api.google(access), { status: 401 });
  result = {
    ...profile,
    app_metadata: { provider: "email" },
    user_metadata: { provider: "google" },
  };
  await assert.rejects(api.google(access), { status: 403 });
  await assert.rejects(api.google("bad"), { status: 401 });
  await assert.rejects(
    netlifyIdentity(origin, async () => Response.json({}, { status: 401 })).google(access),
    { status: 401 },
  );
});
test("Netlify verifies the emailed token server-side and derives the address from the returned session", async () => {
  const token = randomUUID();
  const api = netlifyIdentity(origin, async (url, options) => {
    if (url === base + "user") return Response.json(profile);
    assert.equal(url, base + "verify");
    assert.deepEqual(JSON.parse(options.body), { type: "recovery", token });
    return Response.json({ access_token: access });
  });
  assert.equal((await api.verify("recovery", token)).email, email);
  const old = netlifyIdentity(origin, async (url) =>
    Response.json(url === base + "user" ? profile : { access_token: access }),
  );
  await assert.rejects(old.verify("signup", token), { status: 400 });
  await assert.rejects(api.verify("google", token), { status: 400 });
  await assert.rejects(api.verify("signup", null), { status: 400 });
});
test("A first-time email sends verification, a registered account gets recovery", async () => {
  const paths = [];
  let existing = false;
  const api = netlifyIdentity(origin, async (url, options) => {
    paths.push(url);
    assert.equal(JSON.parse(options.body).email, email);
    if (url.endsWith("signup") && existing) return Response.json({}, { status: 400 });
    return Response.json({});
  });
  await api.sendLink(email);
  existing = true;
  await api.sendLink(email);
  assert.deepEqual(paths, [base + "signup", base + "signup", base + "recover"]);
});

test("A first-time Netlify confirmation can open a Studio password reset", async () => {
  const token = randomUUID();
  const api = netlifyIdentity(origin, async (url, options) => {
    if (url === base + "verify") {
      assert.deepEqual(JSON.parse(options.body), { type: "signup", token });
      return Response.json({ access_token: access });
    }
    assert.equal(url, base + "user");
    return Response.json({
      ...profile,
      app_metadata: { provider: "email" },
      recovery_sent_at: undefined,
      confirmation_sent_at: new Date().toISOString(),
    });
  });
  assert.equal((await api.verify("signup", token)).email, email);
});

test("Only advertise the sign-in and recovery methods enabled on Studio", async () => {
  const options = {
    disable_signup: false,
    autoconfirm: false,
    external: { google: true, email: true },
  };
  const discover = (settings) =>
    netlifyIdentity(origin, async (url) => {
      assert.equal(url, base + "settings");
      return Response.json(settings);
    }).methods();
  assert.deepEqual(await discover(options), { origin, googleEnabled: true, emailEnabled: true });
  assert.deepEqual(await discover({ ...options, external: { email: true } }), {
    origin,
    googleEnabled: false,
    emailEnabled: true,
  });
  assert.equal((await discover({ ...options, autoconfirm: true })).emailEnabled, false);
  assert.equal((await discover({ ...options, disable_signup: true })).origin, null);
  const offline = netlifyIdentity(origin, async () => new Response(null, { status: 404 }));
  assert.deepEqual(await offline.methods(), {
    origin: null,
    googleEnabled: false,
    emailEnabled: false,
    unavailable: true,
  });
});

test("A temporary provider outage does not hide Google or email for the next request", async () => {
  let calls = 0;
  const identity = netlifyIdentity(origin, async () => {
    if (++calls === 1) throw Error("offline");
    return Response.json({
      disable_signup: false,
      autoconfirm: false,
      external: { google: true, email: true },
    });
  });
  assert.equal((await identity.methods()).unavailable, true);
  assert.deepEqual(await identity.methods(), { origin, googleEnabled: true, emailEnabled: true });
  await identity.methods();
  assert.equal(calls, 2);
});
