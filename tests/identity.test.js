import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { netlifyIdentity } from "../backend/identity.js";

const origin = "https://devaro-todo.netlify.app",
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
