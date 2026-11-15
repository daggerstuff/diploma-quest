# Adventure Packs (isolated commercial prototype)

This folder is a **standalone prototype** for certification and exam-preparation adventure packs. It is separate from the personal Diploma Quest release. Nothing here imports from, writes to, or deploys the current Node/SQLite game, Android client, birthday experience or reward economy.

## Start

Requires Node.js >=22.

```sh
npm install
npm test
npm run demo
```

The first pack uses original, vendor-neutral IT-support fundamentals. It is not official certification content and does not confer credentials or credits.

## Prototype features

- A versioned learning-pack schema with explicit licensing and non-affiliation metadata
- Validation of unique IDs, all quest/world references, prerequisite cycles, question options and mastery thresholds
- Pure progression with version pinning, unlocks, retries, duplicate-attempt protection and deterministic grading
- Example pack and seven regression tests

## Commercialization boundary

**Do not deploy as a paid service.** No authentication, tenant isolation, server-side answer secrecy, persistence, original full-length curriculum, billing, licensing checkout, telemetry or privacy/data export exist yet. The TypeScript content includes answer keys by design for local domain testing; do not deliver it directly to browsers.

## Next milestones

1. Create a commercial-only backend with tenant-scoped enrollments, immutable published pack versions, attempts and entitlements.
2. Add authenticated server-side grading; never send correct answers before submission.
3. Implement persistent progress and concurrent, transactionally idempotent submissions.
4. Build a standalone player-facing interface with real practice, error feedback and accessibility.
5. Add purchase/subscription entitlements only after testing actual pricing demand.
6. Publish original reviewed content; no copied exam-bank questions or implied exam provider affiliation.
7. Keep all changes on the commercial branch until separately approved; no production deployment or merge into master.
