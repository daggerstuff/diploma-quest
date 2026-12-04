import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { once } from "node:events";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { chromium, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { getRequestListener } from "@hono/node-server";
import { Store } from "../dist/src/backend/database.js";
import { createApp } from "../dist/src/backend/app.js";
import { createUser } from "../dist/src/backend/auth.js";
import { publishPack } from "../dist/src/backend/packs.js";
import { expeditionPack } from "../dist/src/expedition-pack.js";

test("browser: preview, registration, failed attempt, interrupted response, resume, completion and review", { timeout: 60000 }, async t => {
  const dir = await mkdtemp(join(tmpdir(), "adventure-player-browser-"));
  const store = new Store(join(dir, "commercial.sqlite"));
  const publisher = await createUser(store, { email: "publisher@example.test", password: "synthetic-browser-password", role: "publisher" });
  publishPack(store, publisher, expeditionPack);
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const origin = `http://127.0.0.1:${address.port}`;
  const app = createApp({ store, origin, allowRegistration: true });
  server.on("request", getRequestListener(app.fetch));
  const browser = await chromium.launch({ headless: true });
  t.after(async () => {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
    store.close();
    await rm(dir, { recursive: true });
  });
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const captures = process.env.AP_QA_DIR;
  if (captures) await mkdir(captures, { recursive: true });
  const capture = async name => {
    for (const colorScheme of ["light", "dark"]) for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme });
      const audit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
      assert.deepEqual(audit.violations.map(v => ({ id: v.id, nodes: v.nodes.map(n => n.target) })), [], `${name}: accessibility ${width}/${colorScheme}`);
      if (captures) await page.screenshot({ path: join(captures, `${name}-${width}-${colorScheme}.png`), fullPage: true });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${name}: reflow ${width}/${colorScheme}`);
    }
    await page.setViewportSize({ width: 390, height: 900 });
  };
  await page.goto(origin);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Real capability");
  await capture("catalog");
  await page.getByRole("link", { name: "Preview adventure" }).click();
  await capture("preview");
  await page.getByRole("link", { name: "Sign in to begin" }).click();
  await capture("signin");
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), "solid");
  const register = page.locator('form[data-api="/api/auth/register"]');
  await register.getByLabel("Email").fill("adult-learner@example.test");
  await register.getByLabel("Password", { exact: false }).fill("synthetic-browser-password");
  await register.getByRole("button").click();
  await expect(page).toHaveURL(origin + "/journal");
  await page.getByRole("link", { name: "Account" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Account and data");
  await capture("account");
  const passwordForm = page.locator('form[data-api="/api/account/password"]');
  await passwordForm.getByLabel("Current password").fill("synthetic-browser-password");
  await passwordForm.locator('input[name="newPassword"]').fill("synthetic-browser-password-updated");
  await passwordForm.getByLabel("Confirm new password").fill("synthetic-browser-password-updated");
  await passwordForm.getByRole("button", { name: "Update password" }).click();
  await expect(page).toHaveURL(origin + "/account?updated=password");
  await expect(page.getByRole("status")).toContainText("Password updated");
  await page.getByRole("link", { name: "Explore", exact: true }).click();
  await page.getByRole("link", { name: "Preview adventure" }).click();
  await page.getByRole("button", { name: "Begin or resume adventure" }).click();
  await expect(page).toHaveURL(/\/learn\/[a-f0-9-]+$/);
  const mapUrl = page.url();
  await capture("map");
  await page.getByRole("link", { name: "Begin quest" }).click();
  await expect(page.getByRole("heading", { name: "Observe before changing" })).toBeVisible();
  await capture("quest");
  for (const field of await page.locator("fieldset").all()) await field.getByRole("radio").nth(1).check();
  await page.getByRole("button", { name: "Submit assessment" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("A useful next step");
  await capture("feedback-retry");
  await page.getByRole("link", { name: "Review and try again" }).click();
  await page.locator('input[name="answer:power-check"][value=a]').check();
  await page.locator('input[name="answer:record-symptoms"][value=b]').check();
  await page.locator('input[name="answer:safety-stop"][value=c]').check();
  let interruptedKey;
  await page.route("**/attempts", async route => {
    interruptedKey = route.request().headers()["idempotency-key"];
    await route.fetch();
    await route.abort("connectionfailed");
  }, { times: 1 });
  const submit = page.getByRole("button", { name: "Submit assessment" });
  const before = await submit.boundingBox();
  await submit.click();
  await expect(page.getByRole("alert").last()).toContainText("Connection interrupted");
  const after = await submit.boundingBox();
  assert.equal(before.width, after.width);
  assert.equal(before.height, after.height);
  await page.route("**/attempts", async route => {
    assert.equal(route.request().headers()["idempotency-key"], interruptedKey);
    await route.continue();
  }, { times: 1 });
  await submit.click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Quest mastered");
  assert.equal(store.db.prepare("SELECT count(*) n FROM attempts").get().n, 2);
  await capture("feedback-success");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(origin + "/");
  await page.goto(mapUrl);
  await expect(page).toHaveURL(origin + "/signin");
  const login = page.locator('form[data-api="/api/auth/login"]');
  await login.getByLabel("Email").fill("adult-learner@example.test");
  await login.getByLabel("Password", { exact: false }).fill("synthetic-browser-password-updated");
  await login.getByRole("button").click();
  await expect(page).toHaveURL(origin + "/journal");
  const firstMasteredPct = Math.round(100 / expeditionPack.quests.length);
  await expect(page.getByText(`Version ${expeditionPack.version} · ${firstMasteredPct}% of quests mastered`)).toBeVisible();
  await page.getByRole("link", { name: "Open adventure" }).click();
  for (const quest of expeditionPack.quests.filter(entry => entry.id !== "device-diagnostics")) {
    await page.locator(`a[href$="/quests/${quest.id}"]`).click();
    for (const question of quest.questions) await page.locator(`input[name="answer:${question.id}"][value=${question.correctChoiceId}]`).check();
    await page.getByRole("button", { name: "Submit assessment" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Quest mastered");
    await page.getByRole("link", { name: "Continue expedition" }).click();
  }
  await expect(page.getByRole("heading", { name: "Expedition complete" })).toBeVisible();
  await capture("complete");
  await page.getByRole("link", { name: "Review lesson" }).first().click();
  await expect(page.getByRole("heading", { name: "Already mastered" })).toBeVisible();
  assert.equal(await page.getByRole("button", { name: "Submit assessment" }).count(), 0);
  await page.setViewportSize({ width: 320, height: 900 });
  await page.route("**/assets/player.css", async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: await response.text() + "\n* { line-height: 1.5 !important; letter-spacing: .12em !important; word-spacing: .16em !important } p { margin-bottom: 2em !important }" });
  });
  await page.reload();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await page.unroute("**/assets/player.css");
  await page.setViewportSize({ width: 320, height: 900 });
  await page.getByRole("link", { name: "Account" }).click();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  const deleteForm = page.locator('form[data-api="/api/account/delete"]');
  await deleteForm.getByLabel("Password").fill("synthetic-browser-password-updated");
  await deleteForm.getByLabel("Type DELETE to confirm").fill("DELETE");
  await deleteForm.getByRole("button", { name: "Delete my account" }).click();
  await expect(page).toHaveURL(origin + "/?account=deleted");
  await expect(page.getByRole("status")).toContainText("account and progress were deleted");
  assert.equal(store.db.prepare("SELECT count(*) n FROM users WHERE role='learner'").get().n, 0);
  assert.equal(store.db.prepare("SELECT count(*) n FROM attempts").get().n, 0);
  await page.goto(mapUrl);
  await expect(page).toHaveURL(origin + "/signin");
  assert.deepEqual(errors, []);
});

test("browser: paid preview requires entitlement and revocation pauses access", { timeout: 60000 }, async t => {
  const dir = await mkdtemp(join(tmpdir(), "adventure-paid-browser-"));
  const store = new Store(join(dir, "adventure-packs.sqlite"));
  const publisher = await createUser(store, { email: "publisher@example.test", password: "synthetic-browser-password", role: "publisher" });
  const paidPack = { ...structuredClone(expeditionPack), version: "0.3.0", access: "paid", title: "Paid Expedition" };
  await createUser(store, { email: "paid-learner@example.test", password: "synthetic-browser-password", role: "learner" });
  publishPack(store, publisher, paidPack);
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const origin = `http://127.0.0.1:${address.port}`;
  const app = createApp({ store, origin, allowRegistration: true });
  server.on("request", getRequestListener(app.fetch));
  const browser = await chromium.launch({ headless: true });
  t.after(async () => {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
    store.close();
    await rm(dir, { recursive: true });
  });
  const context = await browser.newContext({ viewport: { width: 390, height: 900 }, colorScheme: "light" });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const captures = process.env.AP_QA_DIR;
  if (captures) await mkdir(captures, { recursive: true });
  const capture = async name => {
    const audit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    assert.deepEqual(audit.violations.map(violation => violation.id), [], `${name}: accessibility`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${name}: reflow`);
    if (captures) await page.screenshot({ path: join(captures, `${name}-390-light.png`), fullPage: true });
  };
  await page.goto(origin);
  await page.getByRole("article").filter({ hasText: paidPack.title }).getByRole("link", { name: "Preview adventure" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(paidPack.title);
  await expect(page.getByRole("status")).toContainText("needs an active entitlement");
  assert.equal(await page.getByRole("button", { name: "Begin or resume adventure" }).count(), 0);
  await capture("paid-preview");

  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Sign in" }).click();
  const login = page.locator('form[data-api="/api/auth/login"]');
  await login.getByLabel("Email").fill("paid-learner@example.test");
  await login.getByLabel("Password", { exact: false }).fill("synthetic-browser-password");
  await login.getByRole("button").click();
  await expect(page).toHaveURL(origin + "/journal");
  const previewUrl = `${origin}/packs/${paidPack.id}/${paidPack.version}`;
  await page.goto(previewUrl);
  await expect(page.getByRole("status")).toContainText("needs an active entitlement");

  const execute = promisify(execFile);
  const entitlement = action => execute(process.execPath, ["dist/src/backend/entitlement.js"], {
    env: {
      ...process.env, AP_DATA_DIR: dir, AP_ENTITLEMENT_ACTION: action,
      AP_LEARNER_EMAIL: "paid-learner@example.test", AP_PACK_ID: paidPack.id,
      AP_PACK_VERSION: paidPack.version, AP_ENTITLEMENT_SOURCE: "browser-test",
    },
  });
  await entitlement("grant");
  await page.reload();
  await expect(page.getByRole("button", { name: "Begin or resume adventure" })).toBeVisible();
  await capture("paid-entitled");
  await page.getByRole("button", { name: "Begin or resume adventure" }).click();
  await expect(page).toHaveURL(/\/learn\/[a-f0-9-]+$/);
  const mapUrl = page.url();

  await entitlement("revoke");
  await page.goto(mapUrl);
  await expect(page).toHaveURL(origin + "/journal");
  await expect(page.getByText("Access paused")).toBeVisible();
  assert.deepEqual(errors, []);
});
