import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { account, fixture, password } from "./helpers.mjs";
import { expeditionPack } from "../dist/src/expedition-pack.js";

const paidPack = { ...structuredClone(expeditionPack), version: "0.3.0", access: "paid", title: "Commerce Expedition" };
const billingSecret = "synthetic-test-billing-secret-32-characters";
const execute = promisify(execFile);

function sign(raw, timestamp) {
  return createHmac("sha256", billingSecret).update(`${timestamp}.${raw}`).digest("hex");
}

async function webhook(f, event, options = {}) {
  const raw = options.raw ?? JSON.stringify(event);
  const timestamp = options.timestamp ?? Date.now();
  const response = await fetch(f.url + "/api/billing/test/webhook", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Test-Billing-Timestamp": String(timestamp),
      "X-Test-Billing-Signature": options.signature ?? sign(raw, timestamp),
    },
    body: raw,
  });
  return { status: response.status, body: await response.json() };
}

test("test billing webhook is disabled unless explicitly configured", async t => {
  const f = await fixture(t);
  const raw = "{}";
  const timestamp = Date.now();
  const response = await fetch(f.url + "/api/billing/test/webhook", {
    method: "POST",
    headers: {
      "Content-Type": "application/json", "X-Test-Billing-Timestamp": String(timestamp),
      "X-Test-Billing-Signature": sign(raw, timestamp),
    },
    body: raw,
  });
  assert.deepEqual([response.status, await response.json()], [404, { error: "test_billing_disabled" }]);
});

test("products, offers, orders and signed test billing events fulfill entitlements atomically", async t => {
  const f = await fixture(t, { testBillingSecret: billingSecret });
  const publisher = await account(f, "publisher", "publisher");
  const alice = await account(f, "alice");
  const bob = await account(f, "bob");
  assert.equal((await f.request("/api/packs", { cookie: publisher.cookie, body: paidPack })).status, 201);

  const productResult = await execute(process.execPath, ["dist/src/backend/commerce-cli.js"], {
    env: {
      ...process.env, AP_DATA_DIR: f.dir, AP_COMMERCE_ACTION: "create-product",
      AP_OPERATOR_EMAIL: "publisher@example.test", AP_PACK_ID: paidPack.id,
      AP_PRODUCT_TITLE: "Safe IT Support Scenarios", AP_PRODUCT_DESCRIPTION: "A paid practice expedition.",
    },
  });
  const productId = productResult.stdout.match(/Product created: ([a-f0-9-]+)/)?.[1];
  assert.ok(productId);
  const offerResult = await execute(process.execPath, ["dist/src/backend/commerce-cli.js"], {
    env: {
      ...process.env, AP_DATA_DIR: f.dir, AP_COMMERCE_ACTION: "create-offer",
      AP_OPERATOR_EMAIL: "publisher@example.test", AP_PRODUCT_ID: productId,
      AP_PACK_VERSION: paidPack.version, AP_AMOUNT_MINOR: "1200", AP_CURRENCY: "USD",
    },
  });
  const offerId = offerResult.stdout.match(/Offer created: ([a-f0-9-]+)/)?.[1];
  assert.ok(offerId);

  const offers = await f.request("/api/offers");
  assert.equal(offers.status, 200);
  assert.deepEqual(offers.body.offers.map(offer => [
    offer.id, offer.productId, offer.packVersion, offer.amountMinor, offer.currency,
  ]), [[offerId, productId, paidPack.version, 1200, "USD"]]);
  assert.equal((await f.request("/api/orders", {
    cookie: alice.cookie, body: { offerId, amountMinor: 1 },
  })).status, 400);
  const created = await f.request("/api/orders", { cookie: alice.cookie, body: { offerId } });
  assert.equal(created.status, 201);
  assert.deepEqual([
    created.body.order.state, created.body.order.amount_minor,
    created.body.order.currency, created.body.order.provider_sequence,
  ], ["pending", 1200, "USD", 0]);
  const orderId = created.body.order.id;
  const repeated = await f.request("/api/orders", { cookie: alice.cookie, body: { offerId } });
  assert.deepEqual([repeated.status, repeated.body.order.id], [201, orderId]);
  assert.equal((await f.request(`/api/orders/${orderId}`, { cookie: bob.cookie })).status, 404);
  assert.deepEqual((await f.request("/api/orders", { cookie: alice.cookie })).body.orders.map(order => order.id), [orderId]);

  const paid = {
    id: "evt-paid-0002", type: "payment_succeeded", sequence: 2,
    data: { orderId, amountMinor: 1200, currency: "USD" },
  };
  assert.equal((await webhook(f, paid, { signature: "0".repeat(64) })).status, 401);
  const staleTimestamp = await webhook(f, paid, { timestamp: Date.now() - 6 * 60 * 1000 });
  assert.deepEqual([staleTimestamp.status, staleTimestamp.body], [401, { error: "stale_webhook" }]);
  const paidResponse = await webhook(f, paid);
  assert.deepEqual([paidResponse.status, paidResponse.body.order.state, paidResponse.body.duplicate], [200, "paid", false]);
  assert.deepEqual(Object.keys(paidResponse.body.order).sort(), ["id", "providerSequence", "state"]);
  assert.equal((await f.request(`/api/packs/${paidPack.id}/${paidPack.version}`, { cookie: alice.cookie })).status, 200);
  assert.equal((await f.request("/api/enrollments", { cookie: alice.cookie,
    body: { packId: paidPack.id, packVersion: paidPack.version } })).status, 201);
  assert.equal((await f.request("/api/orders", { cookie: alice.cookie, body: { offerId } })).status, 409);
  const duplicate = await webhook(f, paid);
  assert.deepEqual([duplicate.status, duplicate.body.duplicate], [200, true]);
  const stale = await webhook(f, { ...paid, id: "evt-paid-0001", sequence: 1 });
  assert.deepEqual([stale.status, stale.body.error], [409, "stale_billing_event"]);
  const conflict = await webhook(f, { ...paid, type: "payment_refunded", sequence: 3 });
  assert.deepEqual([conflict.status, conflict.body.error], [409, "billing_event_id_conflict"]);

  const refunded = await webhook(f, {
    id: "evt-refund-0003", type: "payment_refunded", sequence: 3,
    data: { orderId, amountMinor: 1200, currency: "USD" },
  });
  assert.deepEqual([refunded.status, refunded.body.order.state], [200, "refunded"]);
  assert.equal((await f.request(`/api/packs/${paidPack.id}/${paidPack.version}`, { cookie: alice.cookie })).status, 403);
  const disputed = await webhook(f, {
    id: "evt-dispute-0004", type: "payment_disputed", sequence: 4,
    data: { orderId, amountMinor: 1200, currency: "USD" },
  });
  assert.deepEqual([disputed.status, disputed.body.order.state], [200, "disputed"]);
  const restored = await webhook(f, {
    id: "evt-paid-0005", type: "payment_succeeded", sequence: 5,
    data: { orderId, amountMinor: 1200, currency: "USD" },
  });
  assert.deepEqual([restored.status, restored.body.order.state], [200, "paid"]);
  const mismatch = await webhook(f, {
    id: "evt-mismatch-0006", type: "payment_succeeded", sequence: 6,
    data: { orderId, amountMinor: 100, currency: "USD" },
  });
  assert.deepEqual([mismatch.status, mismatch.body.error], [409, "billing_amount_mismatch"]);
  assert.equal(f.store.db.prepare("SELECT state FROM orders WHERE id=?").get(orderId).state, "paid");
  assert.equal(f.store.db.prepare("SELECT count(*) n FROM entitlements").get().n, 1);
  assert.equal(f.store.db.prepare("SELECT count(*) n FROM billing_events").get().n, 4);

  const exported = await f.request("/api/account/export", { cookie: alice.cookie });
  assert.equal(exported.body.orders[0].state, "paid");
  assert.equal(exported.body.orders[0].amountMinor, 1200);
  assert.deepEqual(exported.body.billingEvents.map(event => event.sequence), [2, 3, 4, 5]);

  assert.equal((await f.request("/api/account/delete", {
    cookie: alice.cookie, body: { password, confirmation: "DELETE" },
  })).status, 200);
  assert.equal(f.store.db.prepare("SELECT count(*) n FROM orders").get().n, 0);
  assert.equal(f.store.db.prepare("SELECT count(*) n FROM billing_events").get().n, 0);
  assert.equal(f.store.db.prepare("SELECT count(*) n FROM entitlements").get().n, 0);
});
