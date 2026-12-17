# Processors, data flows and the terms packet (DIP-174)

What leaves the production VM, to whom, and which agreement is still missing. The
goal of this page is that accepting the two click-through agreements below and
filing the receipts is the only step left; nothing here is legal advice, and the
provider's own agreement text governs.

## Where the data lives and who sees it

| Data | Where it rests | Who can see it in transit or at rest |
|---|---|---|
| Accounts, hashes, sessions, MFA secrets | SQLite on the `quest-data` volume of `diploma-quest-vm` | Google Cloud (compute + persistent disk) |
| Course progress, drafts, checkpoints, notifications | same volume | Google Cloud |
| Evidence files (PDF/screenshot) | same volume, outside the web root | Google Cloud |
| Nightly archive of the whole volume | SFTP host `vivi@40.160.4.49` **and** Cloudflare R2 bucket `diploma-quest-backups` (14 retained) | the SFTP host's owner; Cloudflare |
| Every HTTP request in transit | Cloudflare edge → Caddy → API | Cloudflare sees request metadata, headers and bodies up to the 8 MB Caddy cap |
| Study questions, chat history, course/module names, numeric grades, the player's first name (companion briefing only) | Cloudflare Workers AI (`@cf/deepseek-ai/deepseek-v4.1-flash-1017`) | Cloudflare, per inference |
| Server error traces | `<data>/logs/app.log` → the nightly archive | Google Cloud, the SFTP host, Cloudflare R2 |
| App builds | GitHub Actions and Codemagic | no learner data is in a build |

Two flows deserve their own sentence because they are easy to miss:

- **Evidence never reaches the model.** `study.mjs` sends course and module names,
  the learner's question and the last eight chat turns; the companion briefing
  sends course ids, a *numeric* grade only (`briefGrade` refuses free text),
  credit counts and the player's display name. Evidence files and raw grade
  strings stay on the VM.
- **The nightly archive is the widest copy.** It holds the database, the evidence
  files and the error log in one file on two providers. Deleting an account
  removes it from the live database and the volume, but an archive taken before
  the deletion still holds it until it ages out (14 retained, about two weeks).

## What is missing, and what accepting it looks like

Neither processor agreement is signed today, and that is the DIP-174 gap.

| Processor | Agreement to accept | Where | What to keep as evidence |
|---|---|---|---|
| Google Cloud | Cloud Data Processing Addendum (it is incorporated into the Cloud Terms of Service and accepted per project/billing account) | Cloud console → **IAM & Admin → Privacy & Security** (or the account's Terms page) | the accepted-terms record (screenshot with the project id and date) filed outside the repo |
| Cloudflare | Self-serve Data Processing Addendum (Cloudflare offers a click-through DPA for the account) | Cloudflare dashboard → **Manage Account → Billing/Account settings** for the DPA flow | the confirmation page or the generated DPA PDF |
| SFTP backup host | No standard DPA; it is a personal host | — | a one-paragraph written arrangement naming the data, the retention and the deletion duty, kept with the backup notes |

After accepting, record the date, the account/project id and where the receipt
lives in the pilot notes, not in this repository (receipts carry account
identifiers).

## Questions to put to each provider before an institutional pilot

1. Is the region fixed (us-central1 for the VM, the R2 bucket's location), and can
   data be pinned there in writing?
2. What is the sub-processor list and how are changes notified?
3. What is the breach-notification window?
4. For Workers AI: is prompt data used for training, and what is the retention on
   inference logs?
5. For R2: is server-side encryption on by default for this bucket, and who holds
   the keys?

The answers belong in this file's next revision, with the date they were
received. Until then the honest statement in `PILOT_READINESS.md` is that the
terms are unsigned, and an institutional pilot should not start.

## What the learner is told

`/privacy` already names Google Cloud and Cloudflare Workers AI as processors and
describes export and deletion. If a DPA answer changes what is collected or
retained, the notice version must move with it: `POLICY_VERSION` in
`server/server.mjs` gates a re-acceptance for every account.
