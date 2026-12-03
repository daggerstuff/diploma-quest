import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { Store, currentRevision } from "../dist/src/backend/database.js";
import { fixture, account, childServer, request, password } from "./helpers.mjs";
import { samplePack } from "../dist/src/sample-pack.js";
import { expeditionPack } from "../dist/src/expedition-pack.js";

test("foreign and future databases are refused without changing their bytes", async t => {
  const dir = await mkdtemp(join(tmpdir(), "adventure-packs-isolation-"));
  t.after(() => rm(dir, { recursive: true }));
  for (const foreign of [true, false]) {
    const path = join(dir, foreign ? "foreign.sqlite" : "future.sqlite");
    const db = new DatabaseSync(path);
    if (foreign) db.exec("CREATE TABLE personal_data (value TEXT); INSERT INTO personal_data VALUES ('synthetic-only')");
    else db.exec("PRAGMA application_id=1095781203; PRAGMA user_version=99");
    db.close();
    const before = await readFile(path);
    assert.throws(() => new Store(path), foreign ? /Not an Adventure Packs/ : /Unsupported database/);
    assert.deepEqual(await readFile(path), before);
  }
});

test("revision 1, 2 and 3 databases migrate to the current commerce schema", async t => {
  const dir = await mkdtemp(join(tmpdir(), "adventure-packs-migration-"));
  t.after(() => rm(dir, { recursive: true }));
  for (const revision of [1, 2, 3]) {
    const path = join(dir, `revision-${revision}.sqlite`);
    new Store(path).close();
    const legacy = new DatabaseSync(path);
    legacy.exec(`DROP TABLE billing_events; DROP TABLE orders; DROP TABLE offers; DROP TABLE products;
      ${revision === 1 ? "DROP TABLE entitlements;" : ""} ${revision < 4 ? "DROP TABLE password_recovery_tokens;" : ""}
      PRAGMA user_version=${revision};`);
    legacy.close();
    const migrated = new Store(path);
    assert.equal(migrated.db.prepare("PRAGMA user_version").get().user_version, currentRevision);
    const tables = migrated.db.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('entitlements','products','offers','orders','billing_events','password_recovery_tokens')",
    ).all().map(row => row.name).sort();
    assert.deepEqual(tables, ["billing_events", "entitlements", "offers", "orders", "password_recovery_tokens", "products"]);
    migrated.close();
  }
});

test("two independent HTTP processes serialize duplicate and competing submissions; progress survives restart", async t => {
  const f = await fixture(t);
  const publisher = await account(f, "publisher", "publisher");
  const learner = await account(f, "learner");
  assert.equal((await f.request("/api/packs", { cookie: publisher.cookie, body: samplePack })).status, 201);
  const enrollment = await f.request("/api/enrollments", { cookie: learner.cookie,
    body: { packId: samplePack.id, packVersion: samplePack.version } });
  const path = `/api/enrollments/${enrollment.body.enrollment.id}`;
  const first = await childServer(f);
  const second = await childServer(f);
  const submit = (base, key, questId, answers) => request(base, path + "/attempts", {
    cookie: learner.cookie, headers: { "Idempotency-Key": key }, body: { questId, answers },
  });
  const responses = await Promise.all(Array.from({ length: 12 }, (_, i) => submit(i % 2 ? first.url : second.url,
    "concurrent-key", "device-diagnostics", { "power-check": "a", "record-symptoms": "b" })));
  for (const response of responses) {
    assert.equal(response.status, 201);
    assert.deepEqual(response.body, responses[0].body);
  }
  assert.equal(f.store.db.prepare("SELECT count(*) n FROM attempts").get().n, 1);
  const competing = await Promise.all([first.url, second.url].map((base, i) => submit(base, `compete-key-${i}`,
    "network-basics", { reachability: "b" })));
  assert.deepEqual(competing.map(r => r.status).sort((a, b) => a - b), [201, 409]);
  assert.equal(f.store.db.prepare("SELECT count(*) n FROM attempts").get().n, 2);
  await first.stop();
  await second.stop();
  const restarted = await childServer(f);
  const progress = await request(restarted.url, path + "/progress", { cookie: learner.cookie });
  assert.equal(progress.status, 200);
  assert.equal(progress.body.progress.packVersion, "0.1.0");
  assert.equal(progress.body.progress.completionPct, 67);
  assert.deepEqual(progress.body.progress.availableQuestIds, ["support-scenario"]);
  const replay = await submit(restarted.url, "concurrent-key", "device-diagnostics", { "record-symptoms": "b", "power-check": "a" });
  assert.deepEqual(replay.body, responses[0].body);
});

test("publisher CLI provisions only the commercial database and its account can publish over HTTP", async t => {
  const f = await fixture(t);
  const execute = promisify(execFile);
  const env = { ...process.env, AP_DATA_DIR: f.dir, AP_PUBLISHER_EMAIL: "cli-publisher@example.test", AP_PUBLISHER_PASSWORD: password };
  const result = await execute(process.execPath, ["dist/src/backend/provision.js"], { env });
  assert.doesNotMatch(result.stdout + result.stderr, new RegExp(password));
  const login = await f.request("/api/auth/login", { body: { email: "cli-publisher@example.test", password } });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.role, "publisher");
  assert.equal((await f.request("/api/packs", { cookie: login.cookie, body: samplePack })).status, 201);
  assert.equal(f.store.db.prepare("SELECT count(*) n FROM users").get().n, 1);
});

test("seed refuses to take over a pack identity owned by another publisher", async t => {
  const f = await fixture(t);
  const publisher = await account(f, "existing-publisher", "publisher");
  assert.equal((await f.request("/api/packs", { cookie: publisher.cookie, body: samplePack })).status, 201);
  const execute = promisify(execFile);
  await assert.rejects(
    execute(process.execPath, ["dist/src/backend/seed.js"], {
      env: { ...process.env, AP_DATA_DIR: f.dir },
    }),
    error => {
      assert.match(String(error.stdout) + String(error.stderr), /pack_publisher_mismatch/);
      return true;
    },
  );
  assert.equal(f.store.db.prepare("SELECT count(*) n FROM packs WHERE id=? AND version=?").get(
    expeditionPack.id, expeditionPack.version,
  ).n, 0);
});
