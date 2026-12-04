import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, account } from "./helpers.mjs";
import { expeditionPack } from "../dist/src/expedition-pack.js";

test("player pages escape publisher content and keep storage and grading keys private", async t => {
  const f = await fixture(t);
  const publisher = await account(f, "publisher", "publisher");
  const pack = structuredClone(expeditionPack);
  const invalid = structuredClone(pack);
  invalid.quests[0].lessons[0].body = " ";
  assert.equal((await f.request("/api/packs", { cookie: publisher.cookie, body: invalid })).status, 400);
  pack.title = '<script>alert("unsafe")</script>';
  pack.quests[0].lessons[0].body = '<img src=x onerror="alert(1)">';
  assert.equal((await f.request("/api/packs", { cookie: publisher.cookie, body: pack })).status, 201);
  const response = await fetch(f.url + `/packs/${pack.id}/${pack.version}`);
  assert.equal(response.status, 200);
  const body = await response.text();
  assert.match(body, /&lt;script&gt;/);
  assert.doesNotMatch(body, /<script>alert/);
  assert.match(response.headers.get("content-security-policy"), /form-action 'none'/);
  const learner = await account(f, "learner");
  const enrolled = await f.request("/api/enrollments", { cookie: learner.cookie, body: { packId: pack.id, packVersion: pack.version } });
  const quest = await fetch(f.url + `/learn/${enrolled.body.enrollment.id}/quests/device-diagnostics`, { headers: { Cookie: learner.cookie } });
  const markup = await quest.text();
  assert.match(markup, /&lt;img/);
  assert.doesNotMatch(markup, /<img|correctChoiceId/);
  for (const path of ["/assets/seed.ts", "/assets/database.sqlite", "/public/forms.js", "/dist/src/expedition-pack.js"]) {
    assert.equal((await fetch(f.url + path)).status, 404);
  }
  assert.match((await fetch(f.url + "/assets/forms.js")).headers.get("content-type"), /javascript/);
});

test("player results and locked lessons enforce learner ownership", async t => {
  const f = await fixture(t);
  const publisher = await account(f, "publisher", "publisher");
  const alice = await account(f, "alice");
  const bob = await account(f, "bob");
  await f.request("/api/packs", { cookie: publisher.cookie, body: expeditionPack });
  const enrolled = await f.request("/api/enrollments", { cookie: alice.cookie,
    body: { packId: expeditionPack.id, packVersion: expeditionPack.version } });
  const id = enrolled.body.enrollment.id;
  const result = await f.request(`/api/enrollments/${id}/attempts`, { cookie: alice.cookie,
    headers: { "Idempotency-Key": "player-receipt" }, body: {
      questId: "device-diagnostics", answers: { "power-check": "a", "record-symptoms": "b", "safety-stop": "c" },
    } });
  assert.equal(result.status, 201);
  for (const path of [`/learn/${id}`, `/learn/${id}/quests/device-diagnostics`, `/learn/${id}/results/${result.body.attempt.id}`]) {
    assert.equal((await fetch(f.url + path, { headers: { Cookie: bob.cookie } })).status, 404);
  }
  const receipt = await fetch(f.url + `/learn/${id}/results/${result.body.attempt.id}`, { headers: { Cookie: alice.cookie } });
  assert.match(await receipt.text(), /Quest mastered/);
  const locked = await fetch(f.url + `/learn/${id}/quests/support-scenario`, { headers: { Cookie: alice.cookie }, redirect: "manual" });
  assert.equal(locked.status, 302);
  assert.equal(locked.headers.get("location"), `/learn/${id}`);
});
