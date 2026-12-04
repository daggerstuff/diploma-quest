import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, password } from "./helpers.mjs";
import { digest } from "../dist/src/backend/auth.js";

test("registration, credential validation, session rotation, revocation and expiry over HTTP", async t => {
  const f = await fixture(t);
  const body = { email: " Alice@EXAMPLE.TEST ", password };
  assert.equal((await f.request("/api/me")).status, 401);
  assert.equal((await f.request("/api/auth/register", { body: { ...body, role: "publisher" } })).status, 400);
  const registered = await f.request("/api/auth/register", { body });
  assert.equal(registered.status, 201);
  assert.deepEqual(registered.body.user, { id: registered.body.user.id, email: "alice@example.test", role: "learner" });
  assert.match(registered.headers.get("set-cookie"), /HttpOnly/i);
  assert.match(registered.headers.get("set-cookie"), /SameSite=Strict/i);
  assert.match(registered.headers.get("cache-control"), /no-store/);
  const dbUser = f.store.db.prepare("SELECT * FROM users").get();
  assert.notEqual(dbUser.password_hash, password);
  assert.equal(dbUser.password_hash.split(":")[1].length, 128);
  const token = registered.cookie.split("=")[1];
  assert.equal(f.store.db.prepare("SELECT token_hash FROM sessions").get().token_hash, digest(token));
  assert.equal((await f.request("/api/auth/register", { body })).status, 409);
  for (const email of ["alice@example.test", "missing@example.test"]) {
    const denied = await f.request("/api/auth/login", { body: { email, password: "incorrect-password" } });
    assert.deepEqual([denied.status, denied.body], [401, { error: "invalid_credentials" }]);
  }
  const signedIn = await f.request("/api/auth/login", { body, cookie: registered.cookie });
  assert.equal(signedIn.status, 200);
  assert.notEqual(signedIn.cookie, registered.cookie);
  assert.equal((await f.request("/api/me", { cookie: registered.cookie })).status, 401);
  assert.equal((await f.request("/api/me", { cookie: signedIn.cookie })).status, 200);
  assert.equal((await f.request("/api/auth/logout", { body: {}, cookie: signedIn.cookie })).status, 200);
  assert.equal((await f.request("/api/me", { cookie: signedIn.cookie })).status, 401);
  const again = await f.request("/api/auth/login", { body });
  f.store.run("UPDATE sessions SET expires_at=0");
  assert.equal((await f.request("/api/me", { cookie: again.cookie })).status, 401);
});

test("registration is closed by default; HTTPS origins use secure host-only cookies", async t => {
  const f = await fixture(t, { origin: "https://adventure.example.test", allowRegistration: false });
  const headers = { Origin: "https://adventure.example.test" };
  assert.equal((await f.request("/api/auth/register", { body: { email: "closed@example.test", password }, headers })).status, 403);
  await accountProvision(f);
  const login = await f.request("/api/auth/login", { body: { email: "secure@example.test", password }, headers });
  assert.equal(login.status, 200);
  assert.match(login.cookie, /^__Host-ap_session=/);
  assert.match(login.headers.get("set-cookie"), /; Secure/);
  assert.doesNotMatch(login.headers.get("set-cookie"), /Domain=/);
});
async function accountProvision(f) {
  const { createUser } = await import("../dist/src/backend/auth.js");
  await createUser(f.store, { email: "secure@example.test", password, role: "learner" });
}

test("API enforces origin, JSON type, bounded bodies and auth throttling despite spoofed forwarding headers", async t => {
  const f = await fixture(t);
  const body = { email: "learner@example.test", password };
  assert.equal((await f.request("/api/auth/register", { body, headers: { Origin: "https://evil.test" } })).status, 403);
  assert.equal((await f.request("/api/auth/register", { body, headers: { Origin: "" } })).status, 403);
  assert.equal((await f.request("/api/auth/register", { body, headers: { "Content-Type": "text/plain" } })).status, 415);
  assert.equal((await f.request("/api/auth/register", { body: "{", raw: true })).status, 400);
  assert.equal((await f.request("/api/auth/register", { body: "x".repeat(1024 * 1024 + 1), raw: true })).status, 413);
  for (let i = 0; i < 19; i++) {
    assert.equal((await f.request("/api/auth/login", { body: {}, headers: { "X-Forwarded-For": `198.51.100.${i}` } })).status, 400);
  }
  assert.equal((await f.request("/api/auth/login", { body })).status, 429);
  assert.equal((await f.request("/api/me", { cookie: "ap_session=malformed" })).status, 401);
});
