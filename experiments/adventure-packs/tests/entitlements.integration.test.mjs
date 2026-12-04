import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { account, fixture, password } from "./helpers.mjs";
import { expeditionPack } from "../dist/src/expedition-pack.js";

const paidPack = { ...structuredClone(expeditionPack), version: "0.3.0", access: "paid", title: "Paid Expedition" };
const correct = { "power-check": "a", "record-symptoms": "b", "safety-stop": "c" };
// Grading material is judged structurally: a leaked grading field is a key,
// while learner-facing prose may legitimately contain these words.
const hasKey = (value, keys) => {
  if (Array.isArray(value)) return value.some(entry => hasKey(entry, keys));
  if (value && typeof value === "object") return Object.entries(value).some(([key, entry]) => keys.includes(key) || hasKey(entry, keys));
  return false;
};
const leaksText = (payload, texts) => texts.some(text => typeof text === "string" && JSON.stringify(payload).includes(text));
const explanationTexts = paidPack.quests.flatMap(quest => quest.questions.map(question => question.explanation));

test("paid pack access requires an active version entitlement and revocation preserves progress", async t => {
  const f = await fixture(t);
  const publisher = await account(f, "publisher", "publisher");
  const alice = await account(f, "alice");
  const bob = await account(f, "bob");
  assert.equal((await f.request("/api/packs", { cookie: publisher.cookie, body: paidPack })).status, 201);

  const catalog = await f.request("/api/packs");
  assert.equal(catalog.body.packs.find(pack => pack.version === paidPack.version).access, "paid");
  const preview = await f.request(`/api/packs/${paidPack.id}/${paidPack.version}/preview`);
  assert.equal(preview.status, 200);
  assert.equal(preview.body.pack.access, "paid");
  assert.ok(preview.body.pack.quests[0].objectives.length > 0);
  assert.ok(!hasKey(preview.body, ["questions", "lessons", "correctChoiceId", "explanation"]), "preview exposes grading material");
  assert.ok(!leaksText(preview.body, explanationTexts), "preview leaks an explanation");

  const fullPath = `/api/packs/${paidPack.id}/${paidPack.version}`;
  assert.equal((await f.request(fullPath)).status, 403);
  assert.equal((await f.request(fullPath, { cookie: alice.cookie })).status, 403);
  assert.equal((await f.request("/api/enrollments", { cookie: alice.cookie,
    body: { packId: paidPack.id, packVersion: paidPack.version } })).status, 403);

  const execute = promisify(execFile);
  const entitlement = action => execute(process.execPath, ["dist/src/backend/entitlement.js"], {
    env: {
      ...process.env, AP_DATA_DIR: f.dir, AP_ENTITLEMENT_ACTION: action,
      AP_LEARNER_EMAIL: "alice@example.test", AP_PACK_ID: paidPack.id,
      AP_PACK_VERSION: paidPack.version, AP_ENTITLEMENT_SOURCE: "integration-test",
    },
  });
  const granted = await entitlement("grant");
  assert.match(granted.stdout, /Entitlement granted/);
  const full = await f.request(fullPath, { cookie: alice.cookie });
  assert.equal(full.status, 200);
  assert.ok(!hasKey(full.body, ["correctChoiceId", "explanation"]), "learner pack exposes grading secrets");
  assert.ok(!leaksText(full.body, explanationTexts), "learner pack leaks an explanation");
  const enrolled = await f.request("/api/enrollments", { cookie: alice.cookie,
    body: { packId: paidPack.id, packVersion: paidPack.version } });
  assert.equal(enrolled.status, 201);
  const enrollmentId = enrolled.body.enrollment.id;
  const attempt = await f.request(`/api/enrollments/${enrollmentId}/attempts`, {
    cookie: alice.cookie, headers: { "Idempotency-Key": "paid-pack-attempt" },
    body: { questId: "device-diagnostics", answers: correct },
  });
  assert.equal(attempt.status, 201);
  assert.equal(attempt.body.completionPct, Math.round(100 / paidPack.quests.length));
  const exported = await f.request("/api/account/export", { cookie: alice.cookie });
  assert.deepEqual(exported.body.entitlements.map(entry => [entry.packVersion, entry.source, entry.revokedAt]), [
    [paidPack.version, "integration-test", null],
  ]);

  const revoked = await entitlement("revoke");
  assert.match(revoked.stdout, /Entitlement revoked/);
  assert.equal((await f.request(fullPath, { cookie: alice.cookie })).status, 403);
  assert.equal((await f.request(`/api/enrollments/${enrollmentId}/progress`, { cookie: alice.cookie })).status, 403);
  assert.equal((await f.request(`/api/enrollments/${enrollmentId}/attempts`, {
    cookie: alice.cookie, headers: { "Idempotency-Key": "paid-pack-attempt" },
    body: { questId: "device-diagnostics", answers: correct },
  })).status, 403);
  const map = await fetch(f.url + `/learn/${enrollmentId}`, { headers: { Cookie: alice.cookie }, redirect: "manual" });
  assert.equal(map.status, 302);
  assert.equal(map.headers.get("location"), "/journal");
  const revokedExport = await f.request("/api/account/export", { cookie: alice.cookie });
  assert.notEqual(revokedExport.body.entitlements[0].revokedAt, null);
  assert.equal((await f.request(fullPath, { cookie: bob.cookie })).status, 403);

  await entitlement("grant");
  const restored = await f.request(`/api/enrollments/${enrollmentId}/progress`, { cookie: alice.cookie });
  assert.equal(restored.status, 200);
  assert.equal(restored.body.progress.completionPct, Math.round(100 / paidPack.quests.length));

  assert.equal((await f.request("/api/account/delete", {
    cookie: alice.cookie, body: { password, confirmation: "DELETE" },
  })).status, 200);
  assert.equal(f.store.db.prepare("SELECT count(*) n FROM entitlements").get().n, 0);
  assert.equal(f.store.db.prepare("SELECT count(*) n FROM enrollments").get().n, 0);
  assert.equal(f.store.db.prepare("SELECT count(*) n FROM attempts").get().n, 0);
});
