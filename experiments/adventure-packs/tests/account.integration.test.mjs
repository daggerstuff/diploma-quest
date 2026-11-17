import { test } from "node:test";
import assert from "node:assert/strict";
import { account, fixture, password } from "./helpers.mjs";
import { samplePack } from "../dist/src/sample-pack.js";

const updatedPassword = "updated-account-password";
const correct = { "power-check": "a", "record-symptoms": "b" };

test("password rotation revokes every existing session and accepts only the new credential", async t => {
  const f = await fixture(t);
  const alice = await account(f, "alice");
  const secondSession = await f.request("/api/auth/login", {
    body: { email: "alice@example.test", password },
  });
  assert.equal(secondSession.status, 200);
  assert.notEqual(secondSession.cookie, alice.cookie);
  const page = await fetch(f.url + "/account", { headers: { Cookie: alice.cookie } });
  assert.equal(page.status, 200);
  const markup = await page.text();
  assert.match(markup, /Download my data/);
  assert.match(markup, /Change password/);

  const mismatch = await f.request("/api/account/password", {
    cookie: alice.cookie,
    body: { currentPassword: password, newPassword: updatedPassword, confirmPassword: "different-account-password" },
  });
  assert.deepEqual([mismatch.status, mismatch.body], [400, { error: "password_confirmation_mismatch" }]);
  const wrong = await f.request("/api/account/password", {
    cookie: alice.cookie,
    body: { currentPassword: "incorrect-account-password", newPassword: updatedPassword, confirmPassword: updatedPassword },
  });
  assert.deepEqual([wrong.status, wrong.body], [403, { error: "current_password_invalid" }]);
  assert.equal((await f.request("/api/me", { cookie: alice.cookie })).status, 200);
  assert.equal((await f.request("/api/me", { cookie: secondSession.cookie })).status, 200);

  const changed = await f.request("/api/account/password", {
    cookie: alice.cookie,
    body: { currentPassword: password, newPassword: updatedPassword, confirmPassword: updatedPassword },
  });
  assert.deepEqual([changed.status, changed.body], [200, { passwordChanged: true }]);
  assert.ok(changed.cookie);
  assert.equal((await f.request("/api/me", { cookie: alice.cookie })).status, 401);
  assert.equal((await f.request("/api/me", { cookie: secondSession.cookie })).status, 401);
  assert.equal((await f.request("/api/me", { cookie: changed.cookie })).status, 200);
  assert.equal((await f.request("/api/auth/login", {
    body: { email: "alice@example.test", password },
  })).status, 401);
  assert.equal((await f.request("/api/auth/login", {
    body: { email: "alice@example.test", password: updatedPassword },
  })).status, 200);
});

test("account export is owner-scoped and learner deletion preserves other identities and content", async t => {
  const f = await fixture(t);
  const publisher = await account(f, "publisher", "publisher");
  const alice = await account(f, "alice");
  const bob = await account(f, "bob");
  assert.equal((await f.request("/api/packs", { cookie: publisher.cookie, body: samplePack })).status, 201);
  const enroll = async learner => {
    const response = await f.request("/api/enrollments", {
      cookie: learner.cookie,
      body: { packId: samplePack.id, packVersion: samplePack.version },
    });
    assert.equal(response.status, 201);
    return response.body.enrollment.id;
  };
  const aliceEnrollment = await enroll(alice);
  const bobEnrollment = await enroll(bob);
  const submit = (learner, enrollmentId, key) => f.request(`/api/enrollments/${enrollmentId}/attempts`, {
    cookie: learner.cookie,
    headers: { "Idempotency-Key": key },
    body: { questId: "device-diagnostics", answers: correct },
  });
  assert.equal((await submit(alice, aliceEnrollment, "alice-account-export")).status, 201);
  assert.equal((await submit(bob, bobEnrollment, "bob-account-export")).status, 201);
  assert.equal((await f.request("/api/account/export")).status, 401);

  const exported = await f.request("/api/account/export", { cookie: alice.cookie });
  assert.equal(exported.status, 200);
  assert.match(exported.headers.get("content-disposition"), /^attachment; filename="adventure-packs-/);
  assert.match(exported.headers.get("content-type"), /^application\/json; charset=utf-8$/);
  assert.match(exported.headers.get("cache-control"), /no-store/);
  assert.equal(exported.body.format, "adventure-packs-account");
  assert.equal(exported.body.account.email, "alice@example.test");
  assert.equal(exported.body.enrollments.length, 1);
  assert.equal(exported.body.enrollments[0].id, aliceEnrollment);
  assert.equal(exported.body.enrollments[0].progress.attempts.length, 1);
  const serialized = JSON.stringify(exported.body);
  assert.doesNotMatch(serialized, /bob@example\.test|password_hash|token_hash/);

  const wrongConfirmation = await f.request("/api/account/delete", {
    cookie: alice.cookie,
    body: { password, confirmation: "delete" },
  });
  assert.deepEqual([wrongConfirmation.status, wrongConfirmation.body], [400, { error: "invalid_input" }]);
  const wrongPassword = await f.request("/api/account/delete", {
    cookie: alice.cookie,
    body: { password: "incorrect-account-password", confirmation: "DELETE" },
  });
  assert.deepEqual([wrongPassword.status, wrongPassword.body], [403, { error: "current_password_invalid" }]);
  assert.equal((await f.request("/api/me", { cookie: alice.cookie })).status, 200);

  const publisherDelete = await f.request("/api/account/delete", {
    cookie: publisher.cookie,
    body: { password, confirmation: "DELETE" },
  });
  assert.deepEqual([publisherDelete.status, publisherDelete.body], [403, { error: "publisher_account_requires_operator" }]);
  assert.equal(f.store.db.prepare("SELECT count(*) n FROM packs").get().n, 1);

  const deleted = await f.request("/api/account/delete", {
    cookie: alice.cookie,
    body: { password, confirmation: "DELETE" },
  });
  assert.deepEqual([deleted.status, deleted.body], [200, { deleted: true }]);
  assert.match(deleted.headers.get("set-cookie"), /ap_session=;/);
  assert.equal((await f.request("/api/me", { cookie: alice.cookie })).status, 401);
  assert.equal((await f.request("/api/auth/login", {
    body: { email: "alice@example.test", password },
  })).status, 401);
  assert.equal(f.store.db.prepare("SELECT count(*) n FROM users WHERE email='alice@example.test'").get().n, 0);
  assert.equal(f.store.db.prepare("SELECT count(*) n FROM enrollments").get().n, 1);
  assert.equal(f.store.db.prepare("SELECT count(*) n FROM attempts").get().n, 1);
  assert.equal(f.store.db.prepare("SELECT count(*) n FROM packs").get().n, 1);
  const bobProgress = await f.request(`/api/enrollments/${bobEnrollment}/progress`, { cookie: bob.cookie });
  assert.equal(bobProgress.status, 200);
  assert.equal(bobProgress.body.progress.completionPct, 33);
});
