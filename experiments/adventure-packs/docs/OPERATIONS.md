# Local operations

Use the commercial worktree and Node 24.13+ (24 series), never the personal game's
database, configuration or production helpers. No production or paid resources are
needed. Never use real learner data in these checks.

```sh
cd experiments/adventure-packs
pnpm install --frozen-lockfile
pnpm test
pnpm lint
pnpm exec playwright install chromium
pnpm test:browser
pnpm seed
AP_ALLOW_REGISTRATION=1 pnpm start
```

Open http://127.0.0.1:4317. `pnpm seed` publishes the free demo `it-support-demo`
1.0.1 and the expedition 0.4.1 in the dedicated
commercial database. Repeating it does not replace content. It creates a synthetic
publisher with a discarded random password, not a learner or a usable login.
Use `pnpm publisher` and the authenticated publish API for operator-managed content.
If that pack identity already belongs to another publisher, seed must not take it over.

Signed-in learners can change their password, download a JSON export and delete their
account from `/account`. Password changes revoke all sessions. Deletion removes that
learner's sessions, enrollments and attempts while retaining immutable packs and other
learners' records. Publisher accounts cannot be self-deleted. Email verification and
recovery are not implemented, so this remains a synthetic-data preview.

Paid versions remain locked until the local operator grants that exact pack version:

```sh
AP_ENTITLEMENT_ACTION=grant \
AP_LEARNER_EMAIL=learner@example.test \
AP_PACK_ID=it-support-foundations \
AP_PACK_VERSION=0.4.1 \
AP_ENTITLEMENT_SOURCE=local-operator \
pnpm entitlement
```

Set `AP_ENTITLEMENT_ACTION=revoke` to pause access. Revocation preserves enrollments,
attempts and receipts. Regranting restores access to the same version. This command
never creates a learner, charges money, calls a payment provider or grants a different
pack version. Existing revision-1 databases migrate to revision 2 by adding the
entitlement relation; revision 3 adds products, offers, orders and billing events;
revision 4 adds single-use password recovery tokens. The current schema revision is 4,
and the service fails closed on unknown future revisions. A separate `user_cohorts`
side table is additive: the previous binary ignores it, so the revision stays 4 and a
rollback keeps opening the database. Do not move that label onto `users` without
changing the previous binary's positional user insert first.

Create products and offers only against synthetic pack versions:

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
AP_PACK_VERSION=0.4.1 \
AP_AMOUNT_MINOR=1200 \
AP_CURRENCY=USD \
pnpm commerce
```

Test billing stays off by default. To exercise the signed webhook locally, set
`AP_ENABLE_TEST_BILLING=1` and a private `AP_TEST_BILLING_SECRET` of at least 32
characters in the service process. Sign `<timestamp>.<raw-body>` with HMAC-SHA256 and
send the timestamp and signature in `X-Test-Billing-Timestamp` and
`X-Test-Billing-Signature`. Keep the secret out of command arguments, logs and
committed files. This is a local contract fixture, not a payment integration.

AP_DATA_DIR selects a dedicated trusted directory. The default is the experiment's
data/ folder. AP_PORT and AP_ORIGIN must agree with the browser origin; do not change
only the port and expect authenticated forms to work. The listener remains loopback.
Registration is off without AP_ALLOW_REGISTRATION=1. The .env.example file is not
loaded automatically. Shut down with SIGTERM or Ctrl-C. Rebuild after source edits.

For an Experiment 1 cohort, start the service with `AP_ALLOW_REGISTRATION=1
AP_COHORT=<code>` on a dedicated `AP_DATA_DIR`. Every learner registered in that
process is tagged in `user_cohorts`; `pnpm funnel` scopes with
`AP_FUNNEL_COHORT=<code>`, the study window (`AP_FUNNEL_SINCE`/`AP_FUNNEL_UNTIL`) and
`AP_FUNNEL_COMPLETION_DAYS=7`. The label is an experiment code, never a name or school
record, and it is deleted with the account. The [operator kit](OPERATOR_KIT.md) has
the full procedure.

`pnpm test` uses disposable database directories, ephemeral HTTP ports and synthetic
accounts. The browser test uses its actual ephemeral origin, real Chromium and axe.
It needs installed browser system dependencies; on a fresh Linux CI image use
`pnpm exec playwright install --with-deps chromium` in a dedicated runner environment.
No commercial GitHub workflow was added and no CI success is claimed for this pass.
AP_QA_DIR optionally writes screenshots outside the repository. They contain only
test fixtures; do not point real-account captures into committed folders.

Observed separately: `pnpm demo` completes the original pack at 100%; `pnpm seed`
on a disposable AP_DATA_DIR publishes each missing pack once and reports existing
content on rerun (one synthetic publisher, created only when something is missing).

Recovery before any external pilot: define retention and deletion policies; quiesce
writers, take a consistent SQLite backup using its backup facility, protect the
backup with distinct access controls, restore to a new dedicated directory, and
verify identity, sessions, pinned enrollment progress and replay receipts. This
procedure has not been exercised; copying the main file alone while WAL writers
are active is not an approved backup. A restore drill is a launch gate.

No public deployment, DNS, payment, messaging or production-maintenance commands
are authorized by this local runbook.
