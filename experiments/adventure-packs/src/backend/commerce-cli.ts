import { z } from "zod";
import { createOffer, createProduct } from "./commerce.js";
import { configuration, openStorage } from "./config.js";
import { slug, userRow, version } from "./schemas.js";

const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
const text = z.string().trim().min(1).max(1000);
const input = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create-product"), operatorEmail: email, packId: slug,
    title: text, description: text,
  }),
  z.object({
    action: z.literal("create-offer"), operatorEmail: email, productId: z.uuid(),
    packVersion: version, amountMinor: z.coerce.number().int().positive().max(1_000_000_000),
    currency: z.string().regex(/^[A-Z]{3}$/),
  }),
]).parse({
  action: process.env["AP_COMMERCE_ACTION"],
  operatorEmail: process.env["AP_OPERATOR_EMAIL"],
  packId: process.env["AP_PACK_ID"],
  title: process.env["AP_PRODUCT_TITLE"],
  description: process.env["AP_PRODUCT_DESCRIPTION"],
  productId: process.env["AP_PRODUCT_ID"],
  packVersion: process.env["AP_PACK_VERSION"],
  amountMinor: process.env["AP_AMOUNT_MINOR"],
  currency: process.env["AP_CURRENCY"],
});

process.umask(0o077);
const store = openStorage(configuration().dataDir);
try {
  const publisher = store.row(userRow, "SELECT * FROM users WHERE email=?", [input.operatorEmail]);
  if (!publisher || publisher.role !== "publisher") throw new Error("Publisher account not found");
  if (input.action === "create-product") {
    const product = createProduct(store, publisher, input);
    console.log(`Product created: ${product.id}`);
  } else {
    const offer = createOffer(store, publisher, input);
    console.log(`Offer created: ${offer.id}`);
  }
} finally { store.close(); }
