import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { account, fixture } from "./helpers.mjs";
import { issueSession } from "../dist/src/backend/auth.js";
import { formatFunnelReport, funnelReport } from "../dist/src/backend/funnel.js";
import { demoPack } from "../dist/src/demo-pack.js";

// A synthetic rehearsal of Experiment 1. It exercises the readout, not password
// hashing: the registration-tag path is covered in funnel.integration.test.mjs.

const day = 24 * 60 * 60 * 1000;
const dummyHash = `${"00".repeat(16)}:${"00".repeat(64)}`;

function syntheticLearner(f, cohort, name, createdAt) {
  const id = randomUUID();
  const email = `${cohort}-${name}@example.test`;
  f.store.run("INSERT INTO users (id,email,password_hash,role,created_at) VALUES (?,?,?,?,?)",
    [id, email, dummyHash, "learner", createdAt]);
  f.store.run("INSERT INTO user_cohorts (user_id,cohort,assigned_at) VALUES (?,?,?)", [id, cohort, createdAt]);
  const token = issueSession(f.store, { id, email, role: "learner" });
  return { cookie: `ap_session=${token}`, user: { id, email, role: "learner" } };
}

const correctAnswers = questId => Object.fromEntries(
  demoPack.quests.find(quest => quest.id === questId).questions
    .map(question => [question.id, question.correctChoiceId]));

async function enroll(f, learner) {
  const response = await f.request("/api/enrollments", {
    cookie: learner.cookie, body: { packId: demoPack.id, packVersion: demoPack.version },
  });
  assert.equal(response.status, 201);
  return response.body.enrollment.id;
}

async function submit(f, learner, enrollmentId, key, questId) {
  const response = await f.request(`/api/enrollments/${enrollmentId}/attempts`, {
    cookie: learner.cookie, headers: { "Idempotency-Key": key },
    body: { questId, answers: correctAnswers(questId) },
  });
  assert.equal(response.status, 201);
  return response.body;
}

async function buildCohort(f, name, pattern) {
  const now = Date.now();
  let index = 0;
  const make = async (kind, late = false) => {
    const learner = syntheticLearner(f, name, String(index).padStart(3, "0"), now);
    index += 1;
    if (kind === "accounts") return;
    const enrollmentId = await enroll(f, learner);
    if (kind === "enrolled") return;
    await submit(f, learner, enrollmentId, `${name}-${index}-first`, "take-the-report");
    if (kind === "partial") return;
    if (late) {
      f.store.run("UPDATE enrollments SET created_at=? WHERE id=?", [now - 9 * day, enrollmentId]);
    }
    await submit(f, learner, enrollmentId, `${name}-${index}-second`, "close-the-loop");
  };
  for (let i = 0; i < pattern.complete; i += 1) await make("complete");
  for (let i = 0; i < (pattern.late ?? 0); i += 1) await make("complete", true);
  for (let i = 0; i < pattern.partial; i += 1) await make("partial");
  for (let i = 0; i < pattern.enrolled; i += 1) await make("enrolled");
  for (let i = 0; i < pattern.accounts; i += 1) await make("accounts");
}

const decision = rate => rate >= 40 ? "go" : rate >= 20 ? "iterate" : "stop";

test("synthetic H1 cohorts produce the exact pass, iterate and stop readouts", async t => {
  const f = await fixture(t);
  const publisher = await account(f, "publisher", "publisher");
  assert.equal((await f.request("/api/packs", { cookie: publisher.cookie, body: demoPack })).status, 201);

  await buildCohort(f, "synthetic-h1-pass", { complete: 45, late: 1, partial: 0, enrolled: 4, accounts: 50 });
  await buildCohort(f, "synthetic-h1-iterate", { complete: 15, late: 0, partial: 10, enrolled: 25, accounts: 50 });
  await buildCohort(f, "synthetic-h1-stop", { complete: 8, late: 0, partial: 12, enrolled: 30, accounts: 50 });

  const pass = funnelReport(f.store, { cohort: "synthetic-h1-pass", completionDays: 7 });
  assert.deepEqual(pass.stages.map(stage => [stage.key, stage.learners]), [
    ["accounts", 100], ["enrolled", 50], ["answered", 46], ["mastered", 46],
    ["finished", 45], ["paid_intent", 0], ["paid", 0],
  ]);
  assert.equal(pass.stages[4].ofAccounts, 45);
  assert.equal(pass.packs.length, 1);
  assert.equal(pass.packs[0].packId, demoPack.id);
  assert.equal(pass.packs[0].enrolled, 50);
  assert.equal(pass.packs[0].finished, 45);
  assert.equal(pass.packs[0].completionPct, 90);
  assert.equal(decision(pass.packs[0].completionPct), "go");

  // The late completer is excluded by the 7-day window but counted in lifetime.
  const lifetime = funnelReport(f.store, { cohort: "synthetic-h1-pass" });
  assert.equal(lifetime.packs[0].finished, 46);
  assert.equal(lifetime.packs[0].completionPct, 92);
  assert.equal(lifetime.window.completionDays, null);

  const iterate = funnelReport(f.store, { cohort: "synthetic-h1-iterate", completionDays: 7 });
  assert.equal(iterate.packs[0].completionPct, 30);
  assert.equal(decision(iterate.packs[0].completionPct), "iterate");

  const stop = funnelReport(f.store, { cohort: "synthetic-h1-stop", completionDays: 7 });
  assert.equal(stop.packs[0].completionPct, 16);
  assert.equal(decision(stop.packs[0].completionPct), "stop");

  const all = funnelReport(f.store, { completionDays: 7 });
  assert.equal(all.stages[0].learners, 300);
  assert.equal(all.packs.length, 1);
  assert.equal(all.packs[0].enrolled, 150);
  assert.equal(all.packs[0].finished, 68);
  assert.equal(all.packs[0].completionPct, 45.3);
  assert.doesNotMatch(JSON.stringify(all), /@example\.test/);
  assert.doesNotMatch(JSON.stringify(all), /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/);

  const text = formatFunnelReport(pass);
  assert.match(text, /Cohort filter: synthetic-h1-pass/);
  assert.match(text, /Completion window: within 7 days/);
  assert.match(text, /it-support-demo@1\.0\.1/);
  assert.match(text, /90\.0%/);
});
