# Adventure Packs: local commercial learning application

The standalone backend now provides authenticated learners, publisher-owned immutable
pack versions, owner-scoped enrollments, persistent progress and transactionally
idempotent attempts. It runs only on loopback and has no deployment integration.
All commercial code/configuration/storage remains under this experiment. The browser
player includes discovery, preview, accounts, enrollment, a region trail, lessons,
assessment, feedback, saved progress, resume and completion.
Signed-in learners can rotate their password with global session revocation, download
their records as JSON and permanently delete their learner account.
Free packs remain open; paid pack versions require an active, version-specific local
entitlement before enrollment or premium content is delivered.
Publisher-owned products and offers snapshot an exact paid pack version. Learner
orders remain pending until a signed local test-provider event atomically changes the
order and entitlement.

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
pnpm funnel
AP_ALLOW_REGISTRATION=1 pnpm start
```

Default listener/origin: `http://127.0.0.1:4317`. Default database: this experiment's
`data/adventure-packs.sqlite`, independent of shell working directory. Registration
is closed unless explicitly enabled. For the Experiment 1 study, start with
`AP_ALLOW_REGISTRATION=1 AP_COHORT=<code>` on a dedicated `AP_DATA_DIR`; the
[operator kit](docs/OPERATOR_KIT.md) has the consent note, session script, cohort
commands and data handling. [.env.example](.env.example) lists environment
variables; it is documentation, not an automatically loaded file. Never reuse the
personal game's configuration, cookies, credentials or data directories.

Run `pnpm publisher` with `AP_PUBLISHER_EMAIL` and `AP_PUBLISHER_PASSWORD` supplied
privately in its process environment to create a publisher. Never put passwords in
command arguments, shell history or committed files. It creates a new account and
never promotes or overwrites an existing account. Registration always creates learners.

Grant or revoke a local paid-version entitlement with synthetic account details:

```sh
AP_ENTITLEMENT_ACTION=grant \
AP_LEARNER_EMAIL=learner@example.test \
AP_PACK_ID=it-support-foundations \
AP_PACK_VERSION=0.3.0 \
pnpm entitlement
```

Use `AP_ENTITLEMENT_ACTION=revoke` to pause access. Revocation retains the learner's
enrollment and progress. This CLI is an operator tool, not a purchase flow.

Create a publisher-owned product and offer with `pnpm commerce`:

```sh
AP_COMMERCE_ACTION=create-product \
AP_OPERATOR_EMAIL=publisher@example.test \
AP_PACK_ID=it-support-foundations \
AP_PRODUCT_TITLE="Safe IT Support Scenarios" \
AP_PRODUCT_DESCRIPTION="A paid practice expedition." \
pnpm commerce

AP_COMMERCE_ACTION=create-offer \
AP_OPERATOR_EMAIL=publisher@example.test \
AP_PRODUCT_ID=<product-id> \
AP_PACK_VERSION=0.3.0 \
AP_AMOUNT_MINOR=1200 \
AP_CURRENCY=USD \
pnpm commerce
```

Amounts are integer minor units. Offers reference an immutable pack version. Learner
orders are created through `POST /api/orders`; no browser redirect can fulfill an
order. Test billing is disabled unless `AP_ENABLE_TEST_BILLING=1` and a private
`AP_TEST_BILLING_SECRET` of at least 32 characters are configured. The signed test
webhook exists only for local contract testing and never contacts a payment provider.

See [API](docs/API.md), [architecture](docs/ARCHITECTURE.md), [audit and test results](docs/AUDIT.md),
[growth experiments and the activation funnel](docs/GROWTH_EXPERIMENTS.md),
[Experiment 1 operator kit](docs/OPERATOR_KIT.md),
[segment decision for the first paid pack](docs/SEGMENT_DECISION.md),
[commercial roadmap](docs/ROADMAP.md) and [Linear tracking](docs/LINEAR.md). The
original core API and console demo are preserved. Never serve `dist/` publicly: it
contains server-only grading content. Only two named browser assets are served; there
is no static filesystem route.

Open `http://127.0.0.1:4317`, preview the adventure, create a synthetic adult account,
then select a pack and begin. `pnpm seed` publishes two packs to a new dedicated
commercial database: the free demo **IT Support: The First Shift** (`it-support-demo`
1.0.1, two quests, about ten minutes) and the full expedition 0.4.1. Reruns preserve
the immutable versions and only fill in what is missing; they do not change existing
0.1.0 content. If another publisher already owns a pack ID, use that publisher's
authenticated publishing API instead of the seed command.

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
- Free and paid version access models, public previews, operator grants and reversible
  entitlements without a billing provider
- Publisher-owned products and versioned offers, learner orders, signed test-provider
  events, amount validation, event deduplication, stale-event rejection and atomic
  paid/refunded/disputed/revoked transitions

## Commercialization boundary

**Do not deploy as a paid service.** Authentication, learner isolation, server-side
grading, persistence, version entitlements, products/offers/orders, a signed local
test-billing contract, password rotation, JSON export and self-deletion now exist.
Email verification and recovery, organization tenancy, reviewed full-length curriculum,
a real sandbox/live payment provider and telemetry remain launch requirements.
TypeScript content still includes server-only answer keys for domain testing; never
deliver source or build output to browsers.

## Next milestones

1. Add email verification and recovery, then complete independent subject-matter review.
2. Validate pricing demand and select a sandbox payment provider after business review.
3. Review original content and introduce organization tenancy with explicit roles.
4. Complete operational/security launch gates in separately approved staging.
5. Keep all changes on the commercial branch; no production deployment or merge into master.
