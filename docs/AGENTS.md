# docs

## OVERVIEW
Committed evidence documents: pilot readiness and runbook, ops and signing ledgers, notification specs, and one retired HTML prototype. `README.md` is the human-facing grouped index; `AGENTS.md` is the agent route map. Earned a file: the documents are truth-checked against code and cite committed evidence only, so writing rules apply that the rest of the repo does not have.

## WHERE TO LOOK
| Task | Location | Notes |
|------|----------|-------|
| Pilot readiness verdict (DIP-24) | `PILOT_READINESS.md` | security/privacy/deployment blockers for outside learners |
| Pilot runbook | `PILOT_RUNBOOK.md` | operator procedure, matched against a running server by `scripts/check-pilot-workspace.mjs` |
| Secrets handling | `DOTENVX.md` | repo `.env` is dotenvx-encrypted in place |
| Processor terms and data flows (DIP-174) | `DATA_PROCESSING.md` | what reaches Google Cloud, Cloudflare and the backup VM (the operator's own second GCP VM, presumed covered by the same Cloud DPA pending the provider's answer); a click-through agreement closes each cloud processor |
| Security self-assessment and pentest brief (DIP-250) | `SECURITY_ASSESSMENT.md` | findings with status plus the commissioning scope; never presented as a test |
| Cohorts, roles and tenancy delta (DIP-25) | `ORGANIZATIONS.md` | schema sketch, permission matrix, ADR, invariants and the questions a partner must answer |
| Native accessibility sweep (DIP-201) | `NATIVE_ACCESSIBILITY_SWEEP.md` | the TalkBack/VoiceOver script the automated checks cannot replace |
| iOS sideload | `IOS_SIDELOAD.md`, `APP_UPDATES.md` | unsigned-IPA and update distribution procedures |
| Notifications spec | `NOTIFICATIONS.md` (+ push addendum) | Quest Notes DQ-1..DQ-11 (DQ-11 master cheer) |
| Economy model + arcade numbers | `ECONOMY_MODEL.md`, `ARCADE.md` "Numbers" | generated tables from `scripts/economy-model.mjs` and `scripts/check_slots_ev.mjs`; rerun the relevant script and update its corresponding generated section, never hand-edit the values |
| Game design one-pager (DIP-345) | `GAME.md` | core loop, ships/cut lists, numeric provenance table (every number cites `file:line` + verifying command), ship rules, genre edge cases |
| Dated platform/policy facts (DIP-346) | `facts.md` | dated claims with re-check paths; re-verify rows older than ~6 months before quoting |
| Adventure Packs platform/BM fit (DIP-347) | `PACK_PLATFORM_FIT.md` | scored rubric: web/Android/iOS × one-time/subscription/IAP; an input, not the decision |
| Ops history | `*-request.txt` ledgers, signing request ledgers | append-only |

## CONVENTIONS
- Documents cite committed evidence only: workflow runs, tests, drill logs. The private narrative notes (birthday, handoff status, device acceptance, release hardening, artwork notes) are gitignored and must never be referenced from a committed doc.
- `PILOT_READINESS.md` and `PILOT_RUNBOOK.md` are living truth documents; `scripts/check_docs_truth.py` validates their claims against the tree, run it after editing either.
- Retired surfaces are documented as retired, with the reason, not silently deleted.

## ANTI-PATTERNS
- `lockscreen-prototype.html` is a retired export; do not redeploy it.
- Runbook matching is by course code or id only, never by title; never send raw portal page text to the API.
- A step that was not run is recorded as not run, never as pass.
- Never email a raw database; never claim USCI credit or affiliation.
- Never record credentials, signing material or personal learner data in any document.

## COMMANDS
```bash
python3 scripts/check_docs_truth.py             # from repo root; truth-checks the pilot docs against the tree
node scripts/check-pilot-workspace.mjs         # walks the runbook contract against a running server
```
