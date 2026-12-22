# server/tests

## OVERVIEW
75 files, ~9k LOC of Node 24 tests: 62 `*.test.mjs` suites under `npm test`, 9 `*.browser.mjs` Playwright scripts run only by path, one shared harness (`testkit.mjs`) imported by 47 suites. Earned a file: its harness contract and env knobs are the most-coupled test surface in the repo.

## WHERE TO LOOK
| Task | Location | Notes |
|------|----------|-------|
| Harness | `testkit.mjs` | `startServer(t, {...})` spawns `server.mjs` on a free port with `PORT` + `DQ_DATA_DIR`; `waitFor()` polls a live WAL DB; `ROOT` resolves `server/` |
| Clock pinning | `ordinary-day-clock.mjs` | 3-line `--import` preload for deterministic day/quiet-hours browser runs |
| Browser scripts | `arcade`, `birthday`, `christmas`, `command-center`, `coursework`, `lock`, `notifications-a11y`, `phone-shell`, `workspace` (`.browser.mjs`) | `arcade`, `birthday`, `lock` are also `node:test` suites; the rest are top-level-await scripts with hand-rolled asserts |
| Largest suites | `study.test.mjs` (556), `pdf-guard.test.mjs` (423), `usci-schedule-api.test.mjs` (391), `sw-runtime.test.mjs` (327) | |

## CONVENTIONS
- Tests treat the server as a black box: spawn `server.mjs` as a child, talk HTTP with `fetch`, then open the temp SQLite file with `node:sqlite` to assert persistence. Never import `server.mjs` directly.
- Naming encodes the runner: `*.test.mjs` is picked up by the `npm test` glob; `*.browser.mjs` is deliberately outside it.
- Layout is flat, no `describe`: top-level `test('lowercase behavior sentence', async t => ...)`, assertions carry a message stating the invariant.
- Every run gets an isolated `fs.mkdtempSync` data dir plus `DQ_TEST=1`/`DQ_QUIET_START`/`DQ_QUIET_END` to silence policy noise. Determinism comes from injected knobs (`DQ_COUNTDOWN_TARGET`, `DQ_COUNTDOWN_TIME_ZONE`, `DQ_STALE_COPY_DAYS`, `DQ_USCI_SYNC_STALE_DAYS`) or the clock preload, never from ad-hoc mocks.
- `serverErrors` pattern: `onOutput` accumulates stderr and the suite asserts it stayed empty, so unexpected server logs fail the test.
- Browser scripts launch `chromium.launch({executablePath: CHROME_PATH, args: ['--no-sandbox'], headless: true})` on fixed default ports in the 18777-18791 range, overridable with `DQ_BROWSER_PORT`; `notifications-a11y.browser.mjs` additionally requires `AXE_PATH`.

## ANTI-PATTERNS
- Never trust one instant read of the live WAL DB; poll with `waitFor` (a second process can briefly see a pre-commit snapshot).
- With an explicit `port`, `startServer` makes exactly one attempt and fails loudly; never widen it back to retries, which risk talking to a foreign server that answered the probe.
- Browser tests without `CHROME_PATH` must fail fast, not silently pass.
- Invariants encoded here are contracts: birthday preview writes zero rows, daily quest mints no coins, free spins never touch the wallet, learner grade text never reaches the companion prompt, a new password never appears in process output, the account export never contains the password hash or session token.

## COMMANDS
```bash
cd server
npm test                                   # node --test tests/*.test.mjs
node --test tests/study.test.mjs           # single suite
CHROME_PATH=/path/to/chrome node tests/birthday.browser.mjs
AXE_PATH=/path/to/axe.min.js CHROME_PATH=... node tests/notifications-a11y.browser.mjs
DQ_BROWSER_PORT=18800 CHROME_PATH=... node tests/phone-shell.browser.mjs
```
