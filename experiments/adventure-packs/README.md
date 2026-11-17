# Adventure Packs: local commercial learning application

The standalone backend now provides authenticated learners, publisher-owned immutable
pack versions, owner-scoped enrollments, persistent progress and transactionally
idempotent attempts. It runs only on loopback and has no deployment integration.
All commercial code/configuration/storage remains under this experiment. The browser
player includes discovery, preview, accounts, enrollment, a region trail, lessons,
assessment, feedback, saved progress, resume and completion.
Signed-in learners can rotate their password with global session revocation, download
their records as JSON and permanently delete their learner account.

## Backend quick start

Requires Node 24.13+ in the 24 series and pnpm. No paid services are required.

```sh
cd experiments/adventure-packs
pnpm install --frozen-lockfile
pnpm build
pnpm test
pnpm lint
pnpm demo
pnpm seed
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
preserved. Never serve `dist/` publicly: it contains server-only grading content.
Only two named browser assets are served; there is no static filesystem route.

Open `http://127.0.0.1:4317`, preview the adventure, create a synthetic adult account,
then select the pack and begin. `pnpm seed` publishes the original 0.2.0 introduction
to a new dedicated commercial database; reruns preserve the immutable version. It
does not change existing 0.1.0 content. If another publisher already owns that pack
ID, use that publisher's authenticated publishing API instead of the seed command.

Browser verification: `pnpm exec playwright install chromium` once, then
`pnpm test:browser`. Optional `AP_QA_DIR=/tmp/adventure-packs-qa pnpm test:browser`
saves synthetic-data screenshots outside the repository. No browser evidence or
learner records should be committed. See [current status](docs/STATUS.md).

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
- Original four-question engine fixture and expanded seven-question introduction

## Commercialization boundary

**Do not deploy as a paid service.** Authentication, learner isolation, server-side grading and persistence now exist. Organization tenancy, reviewed full-length curriculum, entitlements, billing, telemetry and privacy/data export remain launch requirements. TypeScript content still includes server-only answer keys for domain testing; never deliver source or build output to browsers.
Learner password rotation, session revocation, JSON export and self-deletion now
exist. Email verification and recovery, organization tenancy, reviewed full-length
curriculum, entitlements, billing and telemetry remain launch requirements.
TypeScript content still includes server-only answer keys for domain testing; never
deliver source or build output to browsers.

## Next milestones

1. Add email verification and recovery, then complete independent subject-matter review.
2. Validate pricing demand; implement products and entitlements before billing.
3. Review original content and introduce organization tenancy with explicit roles.
4. Complete operational/security launch gates in separately approved staging.
5. Keep all changes on the commercial branch; no production deployment or merge into master.
