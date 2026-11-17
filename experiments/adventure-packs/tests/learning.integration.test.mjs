import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, account } from "./helpers.mjs";
import { samplePack } from "../dist/src/sample-pack.js";

const correct = { "power-check": "a", "record-symptoms": "b" };
function assertLearnerSafe(value) {
  if (Array.isArray(value)) for (const entry of value) assertLearnerSafe(entry);
  else if (value && typeof value === "object") {
    assert.equal(Object.hasOwn(value, "correctChoiceId"), false);
    assert.equal(Object.hasOwn(value, "explanation"), false);
    for (const entry of Object.values(value)) assertLearnerSafe(entry);
  }
}
async function publish(f, cookie, pack = samplePack) {
  const result = await f.request("/api/packs", { cookie, body: pack });
  assert.equal(result.status, 201);
}
async function enroll(f, cookie, packVersion = samplePack.version) {
  const result = await f.request("/api/enrollments", { cookie, body: { packId: samplePack.id, packVersion } });
  assert.equal(result.status, 201);
  return result.body.enrollment.id;
}
function submit(f, cookie, id, key, answers = correct, questId = "device-diagnostics") {
  return f.request(`/api/enrollments/${id}/attempts`, { cookie, headers: { "Idempotency-Key": key }, body: { questId, answers } });
}

test("only publishers publish; pack ownership, structural validation, immutability and answer secrecy", async t => {
  const f = await fixture(t);
  const publisher = await account(f, "publisher", "publisher");
  const otherPublisher = await account(f, "other-publisher", "publisher");
  const learner = await account(f, "learner");
  assert.equal((await f.request("/api/packs", { body: samplePack })).status, 401);
  assert.equal((await f.request("/api/packs", { cookie: learner.cookie, body: samplePack })).status, 403);
  const cycle = structuredClone(samplePack);
  cycle.quests[0].prerequisiteQuestIds = ["support-scenario"];
  assert.equal((await f.request("/api/packs", { cookie: publisher.cookie, body: cycle })).status, 400);
  const bad = structuredClone(samplePack);
  bad.quests[0].questions[0].correctChoiceId = "absent";
  assert.equal((await f.request("/api/packs", { cookie: publisher.cookie, body: bad })).status, 400);
  await publish(f, publisher.cookie);
  assert.equal((await f.request("/api/packs", { cookie: publisher.cookie, body: samplePack })).status, 409);
  assert.equal((await f.request("/api/packs", { cookie: otherPublisher.cookie, body: { ...samplePack, version: "0.2.0" } })).status, 403);
  assert.throws(() => f.store.run("UPDATE packs SET content='{}'"), /immutable/);
  const catalog = await f.request("/api/packs");
  assert.equal(catalog.body.packs.length, 1);
  const detail = await f.request(`/api/packs/${samplePack.id}/${samplePack.version}`);
  assert.equal(detail.status, 200);
  assert.deepEqual(detail.body.pack.quests[0].questions[0].choices, samplePack.quests[0].questions[0].choices);
  assertLearnerSafe(catalog.body);
  assertLearnerSafe(detail.body);
  for (const path of ["/dist/src/sample-pack.js", "/src/sample-pack.ts", "/data/adventure-packs.sqlite", "/api/packs/missing-pack/0.1.0"]) {
    assert.equal((await f.request(path)).status, 404);
  }
});

test("learner-owned enrollments, server grading, retries, unlocks, replay and version pinning", async t => {
  const f = await fixture(t);
  const publisher = await account(f, "publisher", "publisher");
  const alice = await account(f, "alice");
  const bob = await account(f, "bob");
  await publish(f, publisher.cookie);
  const id = await enroll(f, alice.cookie);
  assert.equal(await enroll(f, alice.cookie), id);
  const bobId = await enroll(f, bob.cookie);
  assert.notEqual(bobId, id);
  assert.equal((await f.request(`/api/enrollments/${id}/progress`, { cookie: bob.cookie })).status, 404);
  assert.equal((await submit(f, bob.cookie, id, "stolen-key")).status, 404);
  assert.deepEqual((await f.request("/api/enrollments", { cookie: bob.cookie })).body.enrollments.map(e => e.id), [bobId]);
  assert.equal((await submit(f, alice.cookie, id, "locked-key", { reachability: "b" }, "network-basics")).status, 409);
  for (const answers of [{}, { ...correct, extra: "a" }, { ...correct, "power-check": "invalid" }]) {
    assert.equal((await submit(f, alice.cookie, id, "bad-answer", answers)).status, 400);
  }
  assert.equal((await submit(f, alice.cookie, id, "")).status, 400);
  assert.equal(f.store.db.prepare("SELECT count(*) n FROM attempts").get().n, 0);
  const failed = await submit(f, alice.cookie, id, "retry-key", { "power-check": "b", "record-symptoms": "a" });
  assert.deepEqual([failed.status, failed.body.grade.scorePct, failed.body.grade.mastered, failed.body.completionPct], [201, 0, false, 0]);
  const mastered = await submit(f, alice.cookie, id, "mastery-key");
  assert.deepEqual([mastered.status, mastered.body.grade.scorePct, mastered.body.grade.mastered, mastered.body.completionPct], [201, 100, true, 33]);
  assert.deepEqual(mastered.body.availableQuestIds, ["network-basics"]);
  const replay = await submit(f, alice.cookie, id, "mastery-key", { "record-symptoms": "b", "power-check": "a" });
  assert.deepEqual(replay.body, mastered.body);
  assert.equal(replay.status, 201);
  assert.equal((await submit(f, alice.cookie, id, "mastery-key", { ...correct, "power-check": "b" })).status, 409);
  assert.equal((await submit(f, alice.cookie, id, "another-key")).status, 409);
  assert.equal((await submit(f, bob.cookie, bobId, "mastery-key")).status, 201);
  const next = structuredClone(samplePack);
  next.version = "0.2.0";
  next.quests[0].questions[0].correctChoiceId = "b";
  await publish(f, publisher.cookie, next);
  const newId = await enroll(f, alice.cookie, "0.2.0");
  assert.notEqual(newId, id);
  const pinned = (await f.request(`/api/enrollments/${id}/progress`, { cookie: alice.cookie })).body.progress;
  assert.equal(pinned.packVersion, "0.1.0");
  assert.equal(pinned.attempts.length, 2);
  assert.equal(pinned.completionPct, 33);
  const changed = await submit(f, alice.cookie, newId, "new-pack-key");
  assert.equal(changed.body.grade.scorePct, 50);
  assert.equal(changed.body.grade.mastered, false);
});

test("failed attempt insertion rolls back and permits retry with the same key", async t => {
  const f = await fixture(t);
  const publisher = await account(f, "publisher", "publisher");
  const learner = await account(f, "learner");
  await publish(f, publisher.cookie);
  const id = await enroll(f, learner.cookie);
  f.store.db.exec("CREATE TRIGGER fail_insert BEFORE INSERT ON attempts BEGIN SELECT RAISE(ABORT,'test storage fault'); END");
  const failed = await submit(f, learner.cookie, id, "rollback-key");
  assert.equal(failed.status, 500);
  assert.equal(failed.body.error, "internal_error");
  assert.equal(f.store.db.prepare("SELECT count(*) n FROM attempts").get().n, 0);
  const progress = (await f.request(`/api/enrollments/${id}/progress`, { cookie: learner.cookie })).body.progress;
  assert.deepEqual([progress.attempts.length, progress.completionPct], [0, 0]);
  f.store.db.exec("DROP TRIGGER fail_insert");
  const retried = await submit(f, learner.cookie, id, "rollback-key");
  assert.equal(retried.status, 201);
  assert.equal(retried.body.completionPct, 33);
});
