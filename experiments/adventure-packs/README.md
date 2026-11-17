# Adventure Packs: commercial backend foundation

The standalone backend now provides authenticated learners, publisher-owned immutable
pack versions, owner-scoped enrollments, persistent progress and transactionally
idempotent attempts. It runs only on loopback and has no deployment integration.
All commercial code/configuration/storage remains under this experiment.

## Backend quick start

Requires Node 24.13+ in the 24 series and pnpm. No paid services are required.

```sh
cd experiments/adventure-packs
pnpm install --frozen-lockfile
pnpm build
pnpm test
pnpm lint
pnpm demo
AP_ALLOW_REGISTRATION=1 pnpm start
```

Default listener/origin: `http://127.0.0.1:4317`. Default database: this experiment's
`data/adventure-packs.sqlite`, independent of shell working directory. Registration
is closed unless explicitly enabled. [.env.example](.env.example) lists environment
variables; it is documentation, not an automatically loaded file. Never reuse the
personal game's configuration, cookies, credentials or data directories.

Run `pnpm publisher` with `AP_PUBLISHER_EMAIL` and `AP_PUBLISHER_PASSWORD` supplied
privately in its process environment to create a publisher. Never put passwords in
command arguments, shell history or committed files. It creates a new account and
never promotes or overwrites an existing account. Registration always creates learners.

See [API](docs/API.md), [architecture](docs/ARCHITECTURE.md), [audit and test results](docs/AUDIT.md)
and [commercial roadmap](docs/ROADMAP.md). The original core API and console demo are
preserved; no new browser UI is included. Never serve `dist/` publicly: it contains
server-only grading content. No static filesystem route exists in the new service.

This foundation is not cleared for a public or paid launch. Production deployment,
paid services and merging into master require separate explicit approval.

This folder is a **standalone prototype** for certification and exam-preparation adventure packs. It is separate from the personal Diploma Quest release. Nothing here imports from, writes to, or deploys the current Node/SQLite game, Android client, birthday experience or reward economy.

## Start

The original prototype remains supported under the Node 24 toolchain above.

```sh
pnpm install --frozen-lockfile
pnpm test
pnpm demo
```

The first pack uses original, vendor-neutral IT-support fundamentals. It is not official certification content and does not confer credentials or credits.

## Prototype features

- A versioned learning-pack schema with explicit licensing and non-affiliation metadata
- Validation of unique IDs, all quest/world references, prerequisite cycles, question options and mastery thresholds
- Pure progression with version pinning, unlocks, retries, duplicate-attempt protection and deterministic grading
- Example pack and seven regression tests

## Commercialization boundary

**Do not deploy as a paid service.** Authentication, learner isolation, server-side grading and persistence now exist. Organization tenancy, reviewed full-length curriculum, entitlements, billing, telemetry and privacy/data export remain launch requirements. TypeScript content still includes server-only answer keys for domain testing; never deliver source or build output to browsers.

## Next milestones

1. Build a standalone player interface and complete identity/privacy operations.
2. Validate pricing demand; implement products and entitlements before billing.
3. Review original content and introduce organization tenancy with explicit roles.
4. Complete operational/security launch gates in separately approved staging.
5. Keep all changes on the commercial branch; no production deployment or merge into master.
