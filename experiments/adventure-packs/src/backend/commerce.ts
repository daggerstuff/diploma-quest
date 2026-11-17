import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Store } from "./database.js";
import { hasPackAccess } from "./entitlements.js";
import { ApiError } from "./errors.js";
import { loadPack } from "./packs.js";
import { slug, version } from "./schemas.js";
import type { User } from "./schemas.js";

const commerceText = z.string().trim().min(1).max(1000);
const currency = z.string().regex(/^[A-Z]{3}$/);
const productRow = z.object({
  id: z.string(), publisher_id: z.string(), pack_id: z.string(), title: z.string(),
  description: z.string(), active: z.number(), created_at: z.number(),
});
const offerRow = z.object({
  id: z.string(), product_id: z.string(), pack_id: z.string(), pack_version: z.string(),
  amount_minor: z.number(), currency: z.string(), active: z.number(), created_at: z.number(),
});
export const orderRow = z.object({
  id: z.string(), learner_id: z.string(), offer_id: z.string(), product_id: z.string(),
  pack_id: z.string(), pack_version: z.string(), amount_minor: z.number(), currency: z.string(),
  provider: z.string(), state: z.enum(["pending", "paid", "refunded", "disputed", "expired", "revoked"]),
  provider_sequence: z.number(), created_at: z.number(), updated_at: z.number(),
});
const billingEventRow = z.object({
  provider: z.string(), event_id: z.string(), order_id: z.string(),
  type: z.enum(["payment_succeeded", "payment_refunded", "payment_disputed", "order_revoked"]),
  provider_sequence: z.number(), payload_hash: z.string(), processed_at: z.number(),
});
export type Order = z.infer<typeof orderRow>;
export type BillingEvent = z.infer<typeof billingEventRow>;
export const productInput = z.strictObject({ packId: slug, title: commerceText, description: commerceText });
export const offerInput = z.strictObject({
  productId: z.uuid(), packVersion: version, amountMinor: z.number().int().positive().max(1_000_000_000),
  currency,
});
export const orderInput = z.strictObject({ offerId: z.uuid() });

export function createProduct(store: Store, publisher: User, input: Readonly<z.infer<typeof productInput>>) {
  if (publisher.role !== "publisher") throw new ApiError(403, "publisher_required");
  const owner = store.row(z.object({ publisher_id: z.string() }),
    "SELECT publisher_id FROM packs WHERE id=? LIMIT 1", [input.packId]);
  if (!owner) throw new ApiError(404, "pack_not_found");
  if (owner.publisher_id !== publisher.id) throw new ApiError(403, "pack_publisher_mismatch");
  const product = {
    id: randomUUID(), publisher_id: publisher.id, pack_id: input.packId,
    title: input.title, description: input.description, active: 1, created_at: Date.now(),
  };
  store.run("INSERT INTO products VALUES (?,?,?,?,?,?,?)", [
    product.id, product.publisher_id, product.pack_id, product.title, product.description,
    product.active, product.created_at,
  ]);
  return product;
}

export function createOffer(store: Store, publisher: User, input: Readonly<z.infer<typeof offerInput>>) {
  if (publisher.role !== "publisher") throw new ApiError(403, "publisher_required");
  const product = store.row(productRow, "SELECT * FROM products WHERE id=?", [input.productId]);
  if (!product) throw new ApiError(404, "product_not_found");
  if (product.publisher_id !== publisher.id) throw new ApiError(403, "product_publisher_mismatch");
  const pack = loadPack(store, product.pack_id, input.packVersion);
  if (pack.access !== "paid") throw new ApiError(400, "pack_is_free");
  const offer = {
    id: randomUUID(), product_id: product.id, pack_id: product.pack_id, pack_version: input.packVersion,
    amount_minor: input.amountMinor, currency: input.currency, active: 1, created_at: Date.now(),
  };
  store.run("INSERT INTO offers VALUES (?,?,?,?,?,?,?,?)", [
    offer.id, offer.product_id, offer.pack_id, offer.pack_version,
    offer.amount_minor, offer.currency, offer.active, offer.created_at,
  ]);
  return offer;
}

export function listOffers(store: Store) {
  return store.rows(offerRow, `SELECT offers.* FROM offers JOIN products ON products.id=offers.product_id
    WHERE offers.active=1 AND products.active=1 ORDER BY offers.amount_minor,offers.id`)
    .map(offer => {
      const product = store.row(productRow, "SELECT * FROM products WHERE id=?", [offer.product_id]);
      if (!product) throw new Error("Offer product invariant violated");
      const pack = loadPack(store, offer.pack_id, offer.pack_version);
      return {
        id: offer.id, productId: product.id, title: product.title, description: product.description,
        packId: offer.pack_id, packVersion: offer.pack_version, packTitle: pack.title,
        amountMinor: offer.amount_minor, currency: offer.currency,
      };
    });
}

export function createOrder(store: Store, learner: User, offerId: string): Order {
  if (learner.role !== "learner") throw new ApiError(403, "learner_required");
  return store.transaction(() => {
    const offer = store.row(offerRow, `SELECT offers.* FROM offers JOIN products ON products.id=offers.product_id
      WHERE offers.id=? AND offers.active=1 AND products.active=1`, [offerId]);
    if (!offer) throw new ApiError(404, "offer_not_found");
    const pack = loadPack(store, offer.pack_id, offer.pack_version);
    if (hasPackAccess(store, learner, pack)) throw new ApiError(409, "already_entitled");
    const pending = store.row(orderRow, `SELECT * FROM orders
      WHERE learner_id=? AND offer_id=? AND state='pending'`, [learner.id, offer.id]);
    if (pending) return pending;
    const now = Date.now();
    const order = {
      id: randomUUID(), learner_id: learner.id, offer_id: offer.id, product_id: offer.product_id,
      pack_id: offer.pack_id, pack_version: offer.pack_version, amount_minor: offer.amount_minor,
      currency: offer.currency, provider: "test", state: "pending" as const,
      provider_sequence: 0, created_at: now, updated_at: now,
    };
    store.run("INSERT INTO orders VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)", [
      order.id, order.learner_id, order.offer_id, order.product_id, order.pack_id, order.pack_version,
      order.amount_minor, order.currency, order.provider, order.state, order.provider_sequence,
      order.created_at, order.updated_at,
    ]);
    return order;
  });
}

export function order(store: Store, learnerId: string, id: string): Order {
  const result = store.row(orderRow, "SELECT * FROM orders WHERE id=? AND learner_id=?", [id, learnerId]);
  if (!result) throw new ApiError(404, "order_not_found");
  return result;
}

export function listOrders(store: Store, learnerId: string): Order[] {
  return store.rows(orderRow, "SELECT * FROM orders WHERE learner_id=? ORDER BY created_at,id", [learnerId]);
}

export function listOrderEvents(store: Store, learnerId: string): BillingEvent[] {
  return store.rows(billingEventRow, `SELECT billing_events.* FROM billing_events
    JOIN orders ON orders.id=billing_events.order_id WHERE orders.learner_id=?
    ORDER BY billing_events.provider_sequence,billing_events.event_id`, [learnerId]);
}
