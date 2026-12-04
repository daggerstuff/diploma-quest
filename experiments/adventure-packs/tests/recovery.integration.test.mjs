import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { account, fixture, password } from "./helpers.mjs";
import { digest } from "../dist/src/backend/auth.js";

const execute = promisify(execFile);
const recoveredPassword = "recovered-account-password";

async function issueToken(f, email) {
  const result = await execute(process.execPath, ["dist/src/backend/recovery.js"], {
    env: { ...process.env, AP_DATA_DIR: f.dir, AP_RECOVERY_EMAIL: email },
  });
  const token = result.stdout.trim();
  assert.match(token, /^[a-f0-9]{64}$/);
  return token;
}

test("single-use recovery tokens reset learner passwords and revoke every session", async t => {
  const f = await fixture(t);
  const alice = await account(f, "alice");
  const secondSession = await f.request("/api/auth/login", {
    body: { email: "alice@example.test", password },
  });
  assert.equal(secondSession.status, 200);
  const page = await fetch(f.url + "/recover");
  assert.equal(page.status, 200);
  const markup = await page.text();
  assert.match(markup, /Recover access/);
  assert.match(markup, /Recovery token/);

  const token = await issueToken(f, "alice@example.test");
  const stored = f.store.db.prepare("SELECT * FROM password_recovery_tokens").get();
  assert.equal(stored.token_hash, digest(token));
  assert.equal(JSON.stringify(stored).includes(token), false);
  const mismatch = await f.request("/api/auth/recover", {
    body: { token, newPassword: recoveredPassword, confirmPassword: "different-recovered-password" },
  });
  assert.deepEqual([mismatch.status, mismatch.body], [400, { error: "password_confirmation_mismatch" }]);
  const invalid = await f.request("/api/auth/recover", {
    body: { token: "0".repeat(64), newPassword: recoveredPassword, confirmPassword: recoveredPassword },
  });
  assert.deepEqual([invalid.status, invalid.body], [400, { error: "invalid_recovery_token" }]);

  const recovered = await f.request("/api/auth/recover", {
    body: { token, newPassword: recoveredPassword, confirmPassword: recoveredPassword },
  });
  assert.equal(recovered.status, 200);
  assert.equal(recovered.body.recovered, true);
  assert.ok(recovered.cookie);
  assert.equal((await f.request("/api/me", { cookie: alice.cookie })).status, 401);
  assert.equal((await f.request("/api/me", { cookie: secondSession.cookie })).status, 401);
  assert.equal((await f.request("/api/me", { cookie: recovered.cookie })).status, 200);
  assert.equal((await f.request("/api/auth/login", {
    body: { email: "alice@example.test", password },
  })).status, 401);
  assert.equal((await f.request("/api/auth/login", {
    body: { email: "alice@example.test", password: recoveredPassword },
  })).status, 200);
  assert.equal((await f.request("/api/auth/recover", {
    body: { token, newPassword: "another-recovered-password", confirmPassword: "another-recovered-password" },
  })).status, 400);

  const expiredToken = await issueToken(f, "alice@example.test");
  f.store.run("UPDATE password_recovery_tokens SET expires_at=0 WHERE token_hash=?", [digest(expiredToken)]);
  assert.deepEqual((await f.request("/api/auth/recover", {
    body: { token: expiredToken, newPassword: "expired-recovered-password", confirmPassword: "expired-recovered-password" },
  })).body, { error: "invalid_recovery_token" });

  assert.equal((await f.request("/api/account/delete", {
    cookie: recovered.cookie, body: { password: recoveredPassword, confirmation: "DELETE" },
  })).status, 200);
  assert.equal(f.store.db.prepare("SELECT count(*) n FROM password_recovery_tokens").get().n, 0);
});
