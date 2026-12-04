import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { digest } from "./auth.js";
import { orderRow } from "./commerce.js";
import type { Order } from "./commerce.js";
import type { Store } from "./database.js";
import { grantEntitlementInTransaction, revokeEntitlementInTransaction } from "./entitlements.js";
import { ApiError } from "./errors.js";

const webhookWindowMs = 5 * 60 * 1000;
const eventId = z.string().regex(/^[A-Za-z0-9_-]{8,128}$/);
const eventCurrency = z.string().regex(/^[A-Z]{3}$/);
const billingEvent = z.strictObject({
  id: eventId,
  type: z.enum(["payment_succeeded", "payment_refunded", "payment_disputed", "order_revoked"]),
  sequence: z.number().int().positive(),
  data: z.strictObject({
    orderId: z.uuid(), amountMinor: z.number().int().positive().max(1_000_000_000), currency: eventCurrency,
  }),
});
export type TestBillingEvent = z.infer<typeof billingEvent>;
const storedEvent = z.object({ payload_hash: z.string() });

export function parseTestBillingEvent(raw: string): TestBillingEvent {
  try { return billingEvent.parse(JSON.parse(raw)); }
  catch (error) {
    if (error instanceof SyntaxError) throw new ApiError(400, "invalid_json");
    throw error;
  }
}

export function verifyTestBillingSignature(input: Readonly<{
  secret: string; timestamp: number; signature: string | undefined; raw: string; now?: number;
}>): void {
  const now = input.now ?? Date.now();
  if (!Number.isSafeInteger(input.timestamp) || Math.abs(now - input.timestamp) > webhookWindowMs) {
    throw new ApiError(401, "stale_webhook");
  }
  if (!input.signature || !/^[a-f0-9]{64}$/.test(input.signature)) {
    throw new ApiError(401, "invalid_webhook_signature");
  }
  const expected = createHmac("sha256", input.secret)
    .update(`${input.timestamp}.${input.raw}`).digest();
  const supplied = Buffer.from(input.signature, "hex");
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    throw new ApiError(401, "invalid_webhook_signature");
  }
}

function targetState(type: TestBillingEvent["type"]): Order["state"] {
  switch (type) {
    case "payment_succeeded": return "paid";
    case "payment_refunded": return "refunded";
    case "payment_disputed": return "disputed";
    case "order_revoked": return "revoked";
  }
}

export function applyTestBillingEvent(store: Store, event: TestBillingEvent, raw: string): Readonly<{
  duplicate: boolean; order: Order;
}> {
  const payloadHash = digest(raw);
  return store.transaction(() => {
    const previous = store.row(storedEvent,
      "SELECT payload_hash FROM billing_events WHERE provider='test' AND event_id=?", [event.id]);
    const current = store.row(orderRow, "SELECT * FROM orders WHERE id=?", [event.data.orderId]);
    if (!current) throw new ApiError(404, "order_not_found");
    if (previous) {
      if (previous.payload_hash !== payloadHash) throw new ApiError(409, "billing_event_id_conflict");
      return { duplicate: true, order: current };
    }
    if (current.provider !== "test") throw new ApiError(409, "billing_provider_mismatch");
    if (event.sequence <= current.provider_sequence) throw new ApiError(409, "stale_billing_event");
    if (event.data.amountMinor !== current.amount_minor || event.data.currency !== current.currency) {
      throw new ApiError(409, "billing_amount_mismatch");
    }
    const state = targetState(event.type);
    const updatedAt = Date.now();
    store.run("UPDATE orders SET state=?, provider_sequence=?, updated_at=? WHERE id=?",
      [state, event.sequence, updatedAt, current.id]);
    const entitlementInput = {
      learnerId: current.learner_id, packId: current.pack_id, packVersion: current.pack_version,
    };
    if (state === "paid") {
      grantEntitlementInTransaction(store, { ...entitlementInput, source: `test-billing:${current.id}` });
    } else {
      revokeEntitlementInTransaction(store, entitlementInput);
    }
    store.run("INSERT INTO billing_events VALUES (?,?,?,?,?,?,?)", [
      "test", event.id, current.id, event.type, event.sequence, payloadHash, updatedAt,
    ]);
    return {
      duplicate: false,
      order: { ...current, state, provider_sequence: event.sequence, updated_at: updatedAt },
    };
  });
}
