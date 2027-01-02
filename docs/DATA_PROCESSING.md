# Processors, data flows and the terms packet (DIP-174)

What leaves the production VM, to whom, and how each agreement applies. The
goal of this page is that filing the receipts below is the only step left;
nothing here is legal advice, and the provider's own agreement text governs.

## Where the data lives and who sees it

| Data | Where it rests | Who can see it in transit or at rest |
|---|---|---|
| Accounts, hashes, sessions, MFA secrets | SQLite on the `quest-data` volume of `diploma-quest-vm` | Google Cloud (compute + persistent disk) |
| Course progress, drafts, checkpoints, notifications | same volume | Google Cloud |
| Evidence files (PDF/screenshot) | same volume, outside the web root | Google Cloud |
| Nightly archive of the whole volume | the operator's second Google Cloud VM (`daphne`, same project `one-moon-505501-u3`), copied with `rsync` over SSH, key-only **and** Cloudflare R2 bucket `diploma-quest-backups` (14 retained) | the operator (same Google Cloud account as the app host); Cloudflare |
| Every HTTP request in transit | Cloudflare edge → Caddy → API | Cloudflare sees request metadata, headers and bodies up to the 8 MB Caddy cap |
| Study questions and chat turns, course/module names, numeric grades; and, for the companion from either role, the learner's free-form display name, level and XP, verified courses, streak, focus sessions today, module progress, today's quest and coins (the Game Master's call adds the pending review and funding figures) | Cloudflare Workers AI (`@cf/deepseek-ai/deepseek-v4.1-flash-1017`) | Cloudflare, per inference |
| Server error traces | `<data>/logs/app.log` → the nightly archive | Google Cloud, the SSH backup server, Cloudflare R2 |
| App builds | GitHub Actions and Codemagic | no learner data is in a build |

Two flows deserve their own sentence because they are easy to miss:

- **Evidence never reaches the model.** `study.mjs` sends course and module names,
  the learner's question and the last eight chat turns; the companion briefing
  sends course ids, a *numeric* grade only (`briefGrade` refuses free text), the
  learner's free-form display name, level and XP, verified courses, streak, focus
  sessions today, module progress, today's quest and coins - the companion runs for
  either role - and the Game Master's call adds the pending review and funding
  figures. Evidence files and raw grade strings stay on the VM.
- **The nightly archive is the widest copy.** It holds the database, the evidence
  files and the error log in one file on two providers. Deleting an account
  removes it from the live database and the volume, but an archive taken before
  the deletion still holds it until it ages out (14 retained, about two weeks).

## Status and receipts

As of 2027-01-02, Google Cloud's Cloud Data Processing Addendum is confirmed for
project `one-moon-505501-u3`, and Cloudflare's Customer DPA v6.4 (effective
2026-04-03) is incorporated by reference into Cloudflare's Self-Serve Subscription
Agreement §6.1 (Data Processing) - both the current agreement and the update
effective 2027-01-15. There is no Cloudflare dashboard DPA button or generated
per-account DPA to find: the DPA forms part of the Main Agreement, and the
Self-Serve Subscription Agreement takes effect when the account accepts or uses
the Services. Workers AI is a Cloudflare Service under that agreement; Cloudflare's
[Workers AI data-usage page](https://developers.cloudflare.com/workers-ai/platform/data-usage/)
says standard inference is zero data retention, Customer Content is not used to
train models, and only operational metadata is retained.

| Processor | Agreement | Where it applies | What to keep as evidence |
|---|---|---|---|
| Google Cloud | Cloud Data Processing Addendum, incorporated into the Cloud Terms of Service | Cloud console → **IAM & Admin → Privacy & Security** (confirmed 2027-01-02 for `one-moon-505501-u3`) | a screenshot/confirmation of the DPA page, filed outside the repository |
| Cloudflare | Customer DPA v6.4 (effective 2026-04-03), incorporated by reference into the Self-Serve Subscription Agreement §6.1 | No dashboard acceptance step; download the [DPA](https://www.cloudflare.com/cloudflare-customer-dpa/) and the [Self-Serve Subscription Agreement](https://www.cloudflare.com/terms/) §6.1 | the DPA PDF plus the SSA §6.1 page, dated and filed outside the repository |
| Backup VM (`daphne`, rsync over SSH) | Same Google Cloud project as the app host, so covered by the project's Cloud DPA | No separate vendor agreement; question 6 below is about documenting the scope | an internal note in the backup runbook: what is stored (the archive), the retention (14 per target) and the deletion duty (delete the target's copy on request, not just the live row) |

The receipts - a screenshot, PDF or dated copy of the agreement section - are kept
outside the repository; this page names the processor, not the account.

## Questions to put to each provider before an institutional pilot

1. Is the region fixed (us-central1 for the VM, the R2 bucket's location), and can
   data be pinned there in writing?
2. What is the sub-processor list and how are changes notified?
3. What is the breach-notification window?
4. For Workers AI: is prompt data used for training, and what is the retention on
   inference logs?
5. For R2: is server-side encryption on by default for this bucket, and who holds
   the keys?
6. Does the Cloud DPA as accepted cover a second VM in the same project used only as
   a backup target, or does it need its own recorded scope?

The answers belong in this file's next revision, with the date they were
received. Until the receipts and backup note are filed, the honest statement in
`PILOT_READINESS.md` is that the filing is incomplete, and an institutional pilot
should not start.

## What the learner is told

Version 2 of `/privacy` (2026-12-17, `POLICY_VERSION = 2`) names Google Cloud for the
hosting, disk and error log, Cloudflare for the edge, the R2 backup and Workers AI,
and lists what the companion sends to the model. It says the second backup copy goes
to "a separate backup server"; that server is the operator's own Google Cloud VM in
the same project, so no third processor is unnamed - the notice could say "a second
Google Cloud VM" for clarity, which is a version-3 wording change, not a new party. If a DPA answer changes what is collected or retained, the notice
version moves with it: `POLICY_VERSION` in `server/server.mjs` gates a re-acceptance
for every account.
