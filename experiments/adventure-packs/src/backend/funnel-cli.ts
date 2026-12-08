import { z } from "zod";
import { configuration, openStorage } from "./config.js";
import { formatFunnelReport, funnelReport } from "./funnel.js";
import { cohortPattern } from "./schemas.js";

const input = z.object({
  since: z.string().trim().min(1).optional(),
  until: z.string().trim().min(1).optional(),
  cohort: z.string().trim().min(1).optional(),
  days: z.string().trim().min(1).optional(),
  json: z.enum(["0", "1"]).default("0"),
}).parse({
  since: process.env["AP_FUNNEL_SINCE"],
  until: process.env["AP_FUNNEL_UNTIL"],
  cohort: process.env["AP_FUNNEL_COHORT"],
  days: process.env["AP_FUNNEL_COMPLETION_DAYS"],
  json: process.env["AP_FUNNEL_JSON"],
});

function boundary(value: string | undefined, name: string): number | undefined {
  if (value === undefined) return undefined;
  const time = new Date(value).getTime();
  if (Number.isNaN(time)) throw new Error(`${name} must be an ISO date or timestamp`);
  return time;
}

function cohort(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  if (!cohortPattern.test(value)) {
    throw new Error("AP_FUNNEL_COHORT must be 2-64 lowercase letters, digits or hyphens");
  }
  return value;
}

function completionDays(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 365) {
    throw new Error("AP_FUNNEL_COMPLETION_DAYS must be a whole number of days from 1 to 365");
  }
  return Number(value);
}

process.umask(0o077);
const store = openStorage(configuration().dataDir);
try {
  const since = boundary(input.since, "AP_FUNNEL_SINCE");
  const until = boundary(input.until, "AP_FUNNEL_UNTIL");
  const cohortFilter = cohort(input.cohort);
  const days = completionDays(input.days);
  const report = funnelReport(store, {
    ...(since === undefined ? {} : { since }),
    ...(until === undefined ? {} : { until }),
    ...(cohortFilter === undefined ? {} : { cohort: cohortFilter }),
    ...(days === undefined ? {} : { completionDays: days }),
  });
  console.log(input.json === "1" ? JSON.stringify(report, null, 2) : formatFunnelReport(report));
} finally { store.close(); }
