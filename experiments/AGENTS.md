# experiments

## OVERVIEW
Isolated commercial prototype (DIP-19): `adventure-packs` is its own pnpm package (`@diploma-quest/adventure-packs`) with its own SQLite database and ledger. It shares no data, no code, and no CI with the diploma-quest game server.

## WHERE TO LOOK
| Task | Location | Notes |
|------|----------|-------|
| Package | `adventure-packs/` | TypeScript + pnpm; `tsconfig.json`, oxlint; no build step in the game repo |
| Milestone status | `adventure-packs/docs/STATUS.md` | baseline, isolation guarantees, what landed and where |
| Content packs | `adventure-packs/src/expedition-pack.ts` (+ `demo-pack.ts`, `sample-pack.ts`) | the expedition is the full offering; the free `it-support-demo` is the entry point (DIP-23) |
| Backend | `adventure-packs/src/backend/` | `app.ts` server-rendered UI, `auth.ts`/`account.ts`/`billing.ts`/`entitlements.ts`, commerce-cli, recovery, seed, funnel |
| Tests | `adventure-packs/tests/` | `node --test`; `player.browser.mjs` is a Playwright browser test needing Chromium |
| Design/config | `adventure-packs/DESIGN.md` + `.env.example` | own brand and config, separate from the game |

## CONVENTIONS
- Run everything from `adventure-packs/`: `pnpm test` = `pnpm build` + `node --test tests/*.test.mjs`; `pnpm lint` = `oxlint --type-aware src tests public`.
- Landing to master is by cherry-picking single commits from `commercial/adventure-packs`; that branch predates the repo restructure, so never PR the whole branch.

## ANTI-PATTERNS
- NEVER write to the game's `server/data/` ledger or call the game API from this package; isolation is the contract.
- NEVER install dependencies at the repo root; only `adventure-packs/` has a `package.json`.

## COMMANDS
```bash
cd experiments/adventure-packs && pnpm install
pnpm test
pnpm test:browser    # needs Chromium 1255+: pnpm exec playwright install chromium
pnpm demo
```

## NOTES
- The commercial worktree anchor is recorded in `adventure-packs/docs/STATUS.md`; check the live `commercial/adventure-packs` branch with `git status` before comparing.
