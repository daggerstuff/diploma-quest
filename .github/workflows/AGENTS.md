# .github/workflows

## OVERVIEW
33 workflow YAMLs, the repo's entire CI and deploy trigger surface. Earned a file: a uniform workflow shape enforced by tests, request-file triggers, and per-workflow invariants that are easy to break silently from a template copy.

## WHERE TO LOOK
| Task | Location | Notes |
|------|----------|-------|
| Signed release | `android-publish.yml` | digest contract gate, provenance validation, size bounds before allocation, re-verify immediately before publish |
| Deploy / maintenance | `dq-deploy.yml`, `dq-maintenance.yml` | `workflow_dispatch` with an `operation` input; in-progress run never cancelled |
| Release / health triggers | `dq-release-on-request.yml`, `dq-public-health.yml` | fire on push of the matching `deployment/*-request.txt` ledger |
| Schedules | `dq-watchdog.yml` (*/15), `dq-uptime.yml` (0 */6), `dq-runner-watchdog.yml` (*/15), `restore-capability.yml` (Mon 13:17) | |
| Android emulator gates | `android-emulator-selfhosted.yml`, `current-platform-acceptance.yml`, `android-emulator.yml` | API 35 publication gate, API 37 acceptance, API 36 hosted compatibility; emulator cleanup must not touch another job's emulator or the host AVD |
| iOS compile | `ios-compile-gate.yml` | the only workflow that compiles Swift: starts Codemagic `ios-simulator` via `ios/qa/codemagic_gate.py` with `CODEMAGIC_API_TOKEN`; a run that gives up cancels the build it waited for |
| Backend / web / lint | `backend.yml`, web integrity, browser regression, `native-lint.yml` (ktlint + SwiftLint + world-map parity) | |
| Bitbucket mirror | `bitbucket-mirror.yml` | on master/tag push or dispatch, force-pushes master and tags to `git@ssh.bitbucket.org:greatrun/diploma-quest.git` with `BITBUCKET_SSH_KEY`; Bitbucket Cloud has no native GitHub pull mirror |

## CONVENTIONS
- Uniform shape across all 33: pinned `actions/checkout` (v7 sha) with `persist-credentials: false` and `fetch-depth: 0`, `permissions: contents: read`, per-ref `concurrency` with `cancel-in-progress: true`, and an `if:` gate that lets only `pull_request`, `workflow_dispatch` or `refs/heads/master` jobs run (other listed branches skip); only `bitbucket-mirror.yml` also runs on `refs/tags/*`.
- Runner policy: PR jobs always run `ubuntu-latest`; master pushes and maintainer dispatches run the self-hosted `diploma-quest-deploy` / `diploma-quest-android` labels. `deployment/tests/test_workflow_runner_guard.py` parses these files and fails if a PR job ever resolves to a self-hosted or production runner.
- `actionlint.yaml` and `dependabot.yml` (weekly digest bump of `deployment/compose.yaml`) sit beside the workflows.
- `codemagic.yaml`'s `ios-simulator` workflow has no `triggering` block on purpose, so a master merge does not double-book the shared `mac_mini_m2`.

## ANTI-PATTERNS
- Never point a PR-triggered job at a self-hosted or production runner; the runner-guard test fails the suite.
- Never let a debug-signed build stay downloadable; publish refuses on digest mismatch ("Candidate APK bytes do not match the contract gate digest").
- Do not add `cancel-in-progress` semantics to `dq-deploy` (concurrent deploys would interleave; GitHub has no FIFO queue).
- Do not give the compile gate a soft pass when the Codemagic token is missing; it must fail loudly ("a gate nobody starts never runs").
- Triggers are edits to the request ledgers themselves; do not invent dispatch inputs that bypass the append history.

## VERIFYING CHANGES
```bash
# from repo root; parses every workflow here, fails on PR jobs that resolve self-hosted runners
python3 -m pytest deployment/tests/test_workflow_runner_guard.py
# lints the YAML with the pinned actionlint config (.github/actionlint.yaml)
actionlint
```
