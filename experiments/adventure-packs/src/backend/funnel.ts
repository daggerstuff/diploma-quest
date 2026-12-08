import { z } from "zod";
import type { Store } from "./database.js";
import { listEnrollments, readProgress } from "./enrollments.js";
import { loadPack } from "./packs.js";

// The activation funnel is derived from rows the prototype already stores.
// Nothing here adds a tracker, a cookie, an IP address or a third-party call:
// an operator reads aggregate counts, never an individual's path.

const learnerRow = z.object({ id: z.string(), created_at: z.number() });
const orderRow = z.object({ state: z.string() });

const stageOrder = ["accounts", "enrolled", "answered", "mastered", "finished", "paid_intent", "paid"] as const;
type StageKey = typeof stageOrder[number];

const stageLabels: Record<StageKey, string> = {
  accounts: "Accounts created",
  enrolled: "Started an adventure",
  answered: "Answered a question",
  mastered: "Mastered a quest",
  finished: "Finished an adventure",
  paid_intent: "Chose a paid offer",
  paid: "Completed a payment",
};

export type FunnelWindow = Readonly<{
  since?: number; until?: number; cohort?: string; completionDays?: number;
}>;
export type FunnelStage = Readonly<{
  key: StageKey;
  label: string;
  learners: number;
  ofAccounts: number;
  ofPrevious: number | null;
}>;
export type PackFunnel = Readonly<{
  packId: string;
  packVersion: string;
  title: string;
  enrolled: number;
  answered: number;
  finished: number;
  completionPct: number;
}>;
export type FunnelReport = Readonly<{
  generatedAt: string;
  window: Readonly<{
    since: string | null; until: string | null; cohort: string | null; completionDays: number | null;
  }>;
  stages: readonly FunnelStage[];
  packs: readonly PackFunnel[];
  notes: readonly string[];
}>;

function percent(part: number, whole: number): number {
  return whole === 0 ? 0 : Math.round((part / whole) * 1000) / 10;
}

const dayMs = 24 * 60 * 60 * 1000;

export function funnelReport(store: Store, window: FunnelWindow = {}): FunnelReport {
  const since = window.since ?? 0;
  const until = window.until ?? Number.MAX_SAFE_INTEGER;
  const completionWindow = window.completionDays === undefined ? undefined : window.completionDays * dayMs;
  const learners = window.cohort === undefined
    ? store.rows(learnerRow,
      "SELECT id, created_at FROM users WHERE role='learner' AND created_at>=? AND created_at<? ORDER BY created_at,id",
      [since, until])
    : store.rows(learnerRow, `SELECT users.id, users.created_at FROM users
        JOIN user_cohorts ON user_cohorts.user_id=users.id
        WHERE users.role='learner' AND user_cohorts.cohort=?
          AND users.created_at>=? AND users.created_at<? ORDER BY users.created_at,users.id`,
      [window.cohort, since, until]);
  const counts: Record<StageKey, number> = {
    accounts: learners.length, enrolled: 0, answered: 0, mastered: 0,
    finished: 0, paid_intent: 0, paid: 0,
  };
  const packs = new Map<string, { packId: string; packVersion: string; title: string;
    enrolled: number; answered: number; finished: number }>();
  for (const learner of learners) {
    const entries = listEnrollments(store, learner.id);
    if (entries.length > 0) counts.enrolled += 1;
    let answered = false;
    let mastered = false;
    let finished = false;
    for (const entry of entries) {
      const pack = loadPack(store, entry.pack_id, entry.pack_version);
      const progress = readProgress(store, learner.id, entry.id);
      const key = `${entry.pack_id}@${entry.pack_version}`;
      const row = packs.get(key) ?? {
        packId: entry.pack_id, packVersion: entry.pack_version, title: pack.title,
        enrolled: 0, answered: 0, finished: 0,
      };
      row.enrolled += 1;
      if (progress.attempts.length > 0) { answered = true; row.answered += 1; }
      if (progress.attempts.some(attempt => attempt.mastered)) mastered = true;
      const completedAt = progress.completionPct === 100 && progress.attempts.length > 0
        ? Math.max(...progress.attempts.map(attempt => Date.parse(attempt.recordedAt)))
        : undefined;
      if (completedAt !== undefined &&
        (completionWindow === undefined || completedAt <= entry.created_at + completionWindow)) {
        finished = true;
        row.finished += 1;
      }
      packs.set(key, row);
    }
    if (answered) counts.answered += 1;
    if (mastered) counts.mastered += 1;
    if (finished) counts.finished += 1;
    const orders = store.rows(orderRow, "SELECT state FROM orders WHERE learner_id=?", [learner.id]);
    if (orders.length > 0) counts.paid_intent += 1;
    if (orders.some(order => order.state === "paid")) counts.paid += 1;
  }
  const stages = stageOrder.map((key, index): FunnelStage => {
    const previous = index === 0 ? undefined : counts[stageOrder[index - 1] as StageKey];
    return {
      key, label: stageLabels[key], learners: counts[key],
      ofAccounts: percent(counts[key], counts.accounts),
      ofPrevious: previous === undefined ? null : percent(counts[key], previous),
    };
  });
  return {
    generatedAt: new Date().toISOString(),
    window: {
      since: window.since === undefined ? null : new Date(window.since).toISOString(),
      until: window.until === undefined ? null : new Date(window.until).toISOString(),
      cohort: window.cohort ?? null,
      completionDays: window.completionDays ?? null,
    },
    stages,
    packs: [...packs.values()]
      .map(row => ({ ...row, completionPct: percent(row.finished, row.enrolled) }))
      .sort((a, b) => a.packId.localeCompare(b.packId) || a.packVersion.localeCompare(b.packVersion)),
    notes: [
      "Aggregate counts only: no account identifiers, email addresses or per-learner paths are included.",
      window.cohort === undefined
        ? "No cohort filter: every learner account created in the window is included."
        : `Cohort filter: only accounts tagged ${window.cohort} at registration are included.`,
      window.completionDays === undefined
        ? "Finished counts lifetime completion of an adventure."
        : `Finished counts completion within ${window.completionDays} days of starting that adventure.`,
      "The cohort is every learner account created in the window; later stages are that cohort's state when the command runs.",
      "Anonymous landing-page views are not collected. A hosted preview should count them at the edge in the same aggregate-only shape.",
    ],
  };
}

export function formatFunnelReport(report: FunnelReport): string {
  const lines = [
    `Activation funnel — generated ${report.generatedAt}`,
    `Cohort window: ${report.window.since ?? "start"} to ${report.window.until ?? "now"}`,
    `Cohort filter: ${report.window.cohort ?? "none (all learners)"}`,
    `Completion window: ${report.window.completionDays === null ? "lifetime" : `within ${report.window.completionDays} days of starting`}`,
    "",
    "Stage                      Learners   % accounts   % previous",
  ];
  for (const stage of report.stages) {
    const previous = stage.ofPrevious === null ? "—" : `${stage.ofPrevious.toFixed(1)}%`;
    lines.push(`${stage.label.padEnd(26)} ${String(stage.learners).padStart(8)}   ${stage.ofAccounts.toFixed(1).padStart(9)}%   ${previous.padStart(10)}`);
  }
  lines.push("", "By adventure                 Enrolled   Answered   Finished   Finish %");
  for (const pack of report.packs) {
    lines.push(`${`${pack.packId}@${pack.packVersion}`.padEnd(28)} ${String(pack.enrolled).padStart(8)}   ${String(pack.answered).padStart(8)}   ${String(pack.finished).padStart(8)}   ${pack.completionPct.toFixed(1).padStart(7)}%`);
  }
  if (report.packs.length === 0) lines.push("(no enrollments in this cohort)");
  lines.push("", ...report.notes.map(note => `- ${note}`));
  return lines.join("\n");
}
