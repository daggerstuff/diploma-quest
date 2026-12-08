import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { account, fixture, password } from "./helpers.mjs";
import { samplePack } from "../dist/src/sample-pack.js";
import { createUser } from "../dist/src/backend/auth.js";
import { createOffer, createProduct } from "../dist/src/backend/commerce.js";
import { formatFunnelReport, funnelReport } from "../dist/src/backend/funnel.js";

const paidPack = { ...samplePack, id: "it-support-paid-test", version: "1.0.0", access: "paid" };
const firstQuest = { "power-check": "a", "record-symptoms": "b" };
const secondQuest = { reachability: "b" };
const thirdQuest = { "update-user": "a" };

async function enroll(f, learner, pack) {
  const response = await f.request("/api/enrollments", {
    cookie: learner.cookie, body: { packId: pack.id, packVersion: pack.version },
  });
  assert.equal(response.status, 201);
  return response.body.enrollment.id;
}

async function submit(f, learner, enrollmentId, key, questId, answers) {
  const response = await f.request(`/api/enrollments/${enrollmentId}/attempts`, {
    cookie: learner.cookie, headers: { "Idempotency-Key": key }, body: { questId, answers },
  });
  assert.equal(response.status, 201);
  return response.body;
}

test("the funnel counts a cohort through activation and reports no identifiers", async t => {
  const f = await fixture(t);
  const publisher = await account(f, "publisher", "publisher");
  assert.equal((await f.request("/api/packs", { cookie: publisher.cookie, body: samplePack })).status, 201);
  assert.equal((await f.request("/api/packs", { cookie: publisher.cookie, body: paidPack })).status, 201);
  const alice = await account(f, "alice");
  const bob = await account(f, "bob");
  const carol = await account(f, "carol");

  const aliceEnrollment = await enroll(f, alice, samplePack);
  await submit(f, alice, aliceEnrollment, "alice-first", "device-diagnostics", firstQuest);
  await submit(f, alice, aliceEnrollment, "alice-second", "network-basics", secondQuest);
  const finished = await submit(f, alice, aliceEnrollment, "alice-third", "support-scenario", thirdQuest);
  assert.equal(finished.completionPct, 100);
  await enroll(f, bob, samplePack);
  const carolEnrollment = await enroll(f, carol, samplePack);
  const wrong = await submit(f, carol, carolEnrollment, "carol-first", "device-diagnostics",
    { "power-check": "b", "record-symptoms": "a" });
  assert.equal(wrong.grade.mastered, false);

  const product = createProduct(f.store, publisher.user, {
    packId: paidPack.id, title: "Paid expedition", description: "A paid practice expedition.",
  });
  const offer = createOffer(f.store, publisher.user, {
    productId: product.id, packVersion: paidPack.version, amountMinor: 1900, currency: "USD",
  });
  assert.equal((await f.request("/api/orders", { cookie: alice.cookie, body: { offerId: offer.id } })).status, 201);

  const report = funnelReport(f.store);
  const counts = Object.fromEntries(report.stages.map(stage => [stage.key, stage.learners]));
  assert.deepEqual(counts, {
    accounts: 3, enrolled: 3, answered: 2, mastered: 1, finished: 1, paid_intent: 1, paid: 0,
  });
  assert.deepEqual(report.stages.map(stage => stage.key),
    ["accounts", "enrolled", "answered", "mastered", "finished", "paid_intent", "paid"]);
  assert.equal(report.stages[0].ofPrevious, null);
  assert.equal(report.stages[2].ofPrevious, 66.7);
  assert.equal(report.stages[3].ofAccounts, 33.3);
  const pack = report.packs.find(entry => entry.packId === samplePack.id);
  assert.deepEqual(pack, {
    packId: samplePack.id, packVersion: samplePack.version, title: samplePack.title,
    enrolled: 3, answered: 2, finished: 1, completionPct: 33.3,
  });

  const serialized = JSON.stringify(report);
  assert.doesNotMatch(serialized, /example\.test|alice|bob|carol|password_hash|token_hash/);
  assert.doesNotMatch(serialized, /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/);

  const later = funnelReport(f.store, { since: Date.now() + 60_000 });
  assert.equal(later.stages[0].learners, 0);
  assert.equal(later.stages[1].ofPrevious, 0);

  const text = formatFunnelReport(report);
  assert.match(text, /Accounts created\s+3/);
  assert.match(text, new RegExp(`${samplePack.id}@${samplePack.version}`));
  assert.match(text, /Aggregate counts only/);
});

test("a registration cohort tag scopes the funnel and is deleted with the account", async t => {
  const f = await fixture(t, { cohort: "pilot-a" });
  const alice = await f.request("/api/auth/register", {
    body: { email: "alice@example.test", password },
  });
  assert.equal(alice.status, 201);
  const bob = await account(f, "bob");
  assert.equal(f.store.db.prepare("SELECT count(*) n FROM user_cohorts").get().n, 1);

  const scoped = funnelReport(f.store, { cohort: "pilot-a" });
  assert.equal(scoped.stages[0].learners, 1);
  assert.equal(scoped.window.cohort, "pilot-a");
  assert.equal(funnelReport(f.store).stages[0].learners, 2);
  assert.equal(funnelReport(f.store).window.cohort, null);

  const exported = await f.request("/api/account/export", { cookie: alice.cookie });
  assert.equal(exported.body.account.cohort, "pilot-a");
  assert.equal((await f.request("/api/account/export", { cookie: bob.cookie })).body.account.cohort, null);

  // The previous binary inserts users positionally; the side table must not break it.
  assert.doesNotThrow(() => f.store.run("INSERT INTO users VALUES (?,?,?,?,?)",
    [randomUUID(), "legacy@example.test", `${"00".repeat(16)}:${"00".repeat(64)}`, "learner", Date.now()]));

  const deleted = await f.request("/api/account/delete", {
    cookie: alice.cookie, body: { password, confirmation: "DELETE" },
  });
  assert.equal(deleted.status, 200);
  assert.equal(f.store.db.prepare("SELECT count(*) n FROM user_cohorts WHERE user_id=?",
    [alice.body.user.id]).get().n, 0);
});

test("the funnel CLI reads the commercial database and refuses an invalid window", async t => {
  const f = await fixture(t);
  await account(f, "alice");
  const cli = env => new Promise(resolve => {
    execFile(process.execPath, ["dist/src/backend/funnel-cli.js"],
      { env: { ...process.env, AP_DATA_DIR: f.dir, ...env } },
      (error, stdout, stderr) => resolve({ code: error ? error.code : 0, stdout, stderr }));
  });
  const observed = await cli({ AP_FUNNEL_JSON: "1" });
  assert.equal(observed.code, 0, observed.stderr);
  assert.equal(JSON.parse(observed.stdout).stages[0].learners, 1);

  // Sourcing .env.example supplies "" for every unset optional variable; that
  // must mean "unset", not a validation failure.
  const blank = await cli({
    AP_FUNNEL_SINCE: "", AP_FUNNEL_UNTIL: "", AP_FUNNEL_COHORT: "",
    AP_FUNNEL_COMPLETION_DAYS: "", AP_FUNNEL_JSON: "",
  });
  assert.equal(blank.code, 0, blank.stderr);
  assert.match(blank.stdout, /Accounts created\s+1/);
  const invalid = await cli({ AP_FUNNEL_SINCE: "not-a-date" });
  assert.notEqual(invalid.code, 0);
  assert.match(invalid.stderr, /AP_FUNNEL_SINCE must be an ISO date or timestamp/);

  await createUser(f.store, { email: "tagged@example.test", password, role: "learner", cohort: "pilot-a" });
  const scoped = await cli({ AP_FUNNEL_JSON: "1", AP_FUNNEL_COHORT: "pilot-a" });
  assert.equal(scoped.code, 0, scoped.stderr);
  assert.equal(JSON.parse(scoped.stdout).stages[0].learners, 1);
  assert.equal(JSON.parse(scoped.stdout).window.cohort, "pilot-a");
  const invalidCohort = await cli({ AP_FUNNEL_COHORT: "Pilot A" });
  assert.notEqual(invalidCohort.code, 0);
  assert.match(invalidCohort.stderr, /AP_FUNNEL_COHORT/);
  const invalidDays = await cli({ AP_FUNNEL_COMPLETION_DAYS: "0" });
  assert.notEqual(invalidDays.code, 0);
  assert.match(invalidDays.stderr, /AP_FUNNEL_COMPLETION_DAYS/);
});
