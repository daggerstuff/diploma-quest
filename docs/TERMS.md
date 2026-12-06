# Terms of use: policy, version and change process

**Version 1, effective 2026-12-06. Served at `/terms` from `server/public/terms.html`.** The served page is the agreement; this file records its scope and the change process.

## What the terms say

- Diploma Quest is an independent study companion, **not affiliated with or endorsed by U.S. Career Institute**; it grants no credits, grades or diplomas.
- Accounts are invitation-only, one learner per account; the account holder keeps their password private.
- Upload only your own schoolwork and evidence; nothing unlawful or malicious. Submitted evidence is unverified until the Game Master reviews it.
- The service is small and personal, provided as-is: backups are nightly to two off-site targets, but outages and data loss are possible, so export anything irreplaceable.
- The learner can delete the account at any time; the operator may suspend an account that abuses the service.
- Changes bump the version and require acceptance at the next session.

## What the code enforces

The same acceptance record covers both documents: `POST /api/register` requires `acceptPolicy: true`, and the acceptance row names the version of both pages (`POLICY_VERSION`). The pages are public at `/privacy` and `/terms` so a learner can read them before registering.

## Revising it

Edit `server/public/terms.html`, update the version line, bump `POLICY_VERSION`, and mirror the change in `docs/PRIVACY.md`'s process section. Terms that change liability, data use or account closure are a pilot-blocking change and ship with the notice revision, not after it.
