import { chmodSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { z } from "zod";
import { Store } from "./database.js";
import { cohortName } from "./schemas.js";

const settings = z.object({
  AP_DATA_DIR: z.string().min(1).optional(),
  AP_PORT: z.coerce.number().int().min(0).max(65535).default(4317),
  AP_ORIGIN: z.url().default("http://127.0.0.1:4317"),
  AP_ALLOW_REGISTRATION: z.enum(["0", "1"]).default("0"),
  AP_COHORT: z.preprocess(value => value === "" ? undefined : value, cohortName.optional()),
  AP_ENABLE_TEST_BILLING: z.enum(["0", "1"]).default("0"),
  AP_TEST_BILLING_SECRET: z.string().optional(),
});
export function configuration() {
  const env = settings.parse(process.env);
  const root = fileURLToPath(new URL("../../../", import.meta.url));
  const dataDir = resolve(env.AP_DATA_DIR ?? resolve(root, "data"));
  const testBillingEnabled = env.AP_ENABLE_TEST_BILLING === "1";
  const testBillingSecret = testBillingEnabled ? env.AP_TEST_BILLING_SECRET || undefined : undefined;
  if (testBillingEnabled && (!testBillingSecret || testBillingSecret.length < 32)) {
    throw new Error("AP_TEST_BILLING_SECRET must contain at least 32 characters when test billing is enabled");
  }
  return {
    dataDir, port: env.AP_PORT, origin: env.AP_ORIGIN,
    allowRegistration: env.AP_ALLOW_REGISTRATION === "1",
    ...(env.AP_COHORT === undefined ? {} : { cohort: env.AP_COHORT }),
    ...(testBillingSecret ? { testBillingSecret } : {}),
  };
}
export function openStorage(dataDir: string): Store {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const filename = resolve(dataDir, "adventure-packs.sqlite");
  const store = new Store(filename);
  chmodSync(filename, 0o600);
  return store;
}
