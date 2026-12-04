# API reference

Local base: http://127.0.0.1:4317. Bodies and responses are JSON. Mutations require
the configured Origin and Content-Type: application/json, except the signed local test
webhook documented below. Unknown body fields are rejected. Retain the session cookie
returned by login/registration. No bearer-token endpoint or permissive CORS exists.
Never use the personal game's cookie.

| Method / path | Authentication | Request / response |
| --- | --- | --- |
| GET /health | None | service and status |
| POST /api/auth/register | Registration enabled | {email,password} → 201 {user:{id,email,role}} and cookie |
| POST /api/auth/login | Credentials | {email,password} → 200 {user} and rotated cookie |
| POST /api/auth/logout | Optional cookie | {} → 200 {signedOut:true}; revokes session |
| GET /api/me | Session | {user} |
| GET /api/account/export | Session | JSON attachment with account, entitlements, orders, billing events, enrollments, progress and attempts |
| POST /api/account/password | Session | {currentPassword,newPassword,confirmPassword} → 200 {passwordChanged:true}; revokes all sessions and sets one replacement cookie |
| POST /api/account/delete | Learner session | {password,confirmation:"DELETE"} → 200 {deleted:true}; deletes learner records and clears cookie |
| GET /api/packs | None | {packs:[metadata]}; metadata includes `access:"free"|"paid"` |
| GET /api/packs/:id/:version/preview | None | Public metadata, worlds, quest titles/descriptions/objectives; no lessons, questions or grading data |
| GET /api/packs/:id/:version | Free or active paid access | {pack} with questions/choices, without keys/explanations |
| POST /api/packs | Publisher | Full AdventurePack → 201 {pack:metadata} |
| GET /api/offers | None | Active publisher offers with integer amountMinor, three-letter currency and exact pack version |
| GET /api/orders | Session | Learner-owned order snapshots and current states |
| GET /api/orders/:id | Owner | One learner-owned order; other learners receive 404 |
| POST /api/orders | Learner session | {offerId} → 201 pending order; amount and currency come from the server offer |
| GET /api/enrollments | Session | {enrollments:[{id,pack_id,pack_version,created_at}]} for actor |
| POST /api/enrollments | Session | {packId,packVersion} → 201 {enrollment}; repeats return same enrollment |
| GET /api/enrollments/:id/progress | Owner with active pack access | {progress:{packId,packVersion,attempts,completionPct,availableQuestIds}} |
| POST /api/enrollments/:id/attempts | Owner with active pack access | {questId,answers:{questionId:choiceId}} plus Idempotency-Key → 201 receipt |

Enrollment and attempt IDs are UUIDs. Content IDs are lowercase slugs and versions
have three numeric components. Email is normalized to lowercase after trimming.
created_at is Unix milliseconds; recordedAt is server-generated ISO UTC. Paid
entitlements are granted or revoked only through the local operator CLI; no public
grant endpoint exists.

Products and offers are created only by the local `pnpm commerce` operator command.
An offer freezes the product, pack ID, exact pack version, amount in integer minor
units and currency. An order snapshots those values. The browser cannot submit or
alter order amounts.

## Local test billing webhook

`POST /api/billing/test/webhook` exists only when test billing is explicitly enabled.
It accepts no session or Origin header and requires:

- `Content-Type: application/json`
- `X-Test-Billing-Timestamp`: current Unix milliseconds
- `X-Test-Billing-Signature`: lowercase hex HMAC-SHA256 of
  `<timestamp>.<raw-json-body>`
- body:

```json
{
  "id": "evt-paid-0002",
  "type": "payment_succeeded",
  "sequence": 2,
  "data": {
    "orderId": "<uuid>",
    "amountMinor": 1200,
    "currency": "USD"
  }
}
```

Types are `payment_succeeded`, `payment_refunded`, `payment_disputed` and
`order_revoked`. The timestamp must be within five minutes. Provider/event ID is
deduplicated with its payload hash. Event sequence must increase. Amount and currency
must match the order snapshot. The order transition and entitlement grant/revocation
commit in one transaction. A provider success redirect is not accepted as payment
evidence. Response: `{received,duplicate,order:{id,state,providerSequence}}`; it
contains no learner identity or payment details.

## Submission contract

Generate a fresh random key for each intentional attempt (8–128 ASCII
letters/digits/underscore/hyphen; UUID is suitable). Save key and answers before
sending. Retry identical content/key after transport failure; use a new key for a
deliberate retry after wrong answers. JSON answer order does not matter. Keys are
scoped to an enrollment.

```json
{
  "questId": "device-diagnostics",
  "answers": { "power-check": "a", "record-symptoms": "b" }
}
```

Receipt: attempt (server ID, questId, answered, scorePct, mastered, recordedAt),
grade (scorePct, mastered, feedback with questionId/correct/explanation),
completionPct and availableQuestIds. Replay returns the stored receipt and 201 even
after progress advances; fetch progress separately for the latest state. There are
no coins or reward payouts. Scores, timestamps, roles and owner IDs are server-owned.

## Errors

Envelope: {error:machine_code}; unexpected 500 also includes requestId.

- 400: malformed JSON, invalid fields/answers/structure/path IDs or mismatched
  password confirmation/deletion phrase.
- 401: missing/malformed/expired/revoked session, invalid credentials, stale webhook
  timestamp or invalid webhook signature.
- 403: wrong/missing origin, closed registration, forbidden publication, missing paid
  pack entitlement, invalid current password or self-deletion of a publisher account.
- 404: missing resource or another learner's enrollment.
- 409: account unavailable, published version exists, idempotency_conflict or
  quest_locked_or_mastered, already_entitled, stale/conflicting billing event or
  amount/currency mismatch. Retry old content/key for replay; do not invent new keys
  after a transport failure.
- 413: body above 1 MiB; 415: mutation without JSON; 429: auth rate/concurrency limit.

No email verification, account recovery, MFA, publication edit/delete, latest-version
alias, enrollment migration, privileged progress reset, browser checkout, real payment
provider, refund tooling or school connector exists yet. The test webhook is a local
contract fixture, not production billing.
