# API reference

Local base: http://127.0.0.1:4317. Bodies and responses are JSON. Mutations require
the configured Origin and Content-Type: application/json. Unknown body fields are
rejected. Retain the session cookie returned by login/registration. No bearer-token
endpoint or permissive CORS exists. Never use the personal game's cookie.

| Method / path | Authentication | Request / response |
| --- | --- | --- |
| GET /health | None | service and status |
| POST /api/auth/register | Registration enabled | {email,password} → 201 {user:{id,email,role}} and cookie |
| POST /api/auth/login | Credentials | {email,password} → 200 {user} and rotated cookie |
| POST /api/auth/logout | Optional cookie | {} → 200 {signedOut:true}; revokes session |
| GET /api/me | Session | {user} |
| GET /api/packs | None | {packs:[metadata]}; all published versions |
| GET /api/packs/:id/:version | None | {pack} with questions/choices, without keys/explanations |
| POST /api/packs | Publisher | Full AdventurePack → 201 {pack:metadata} |
| GET /api/enrollments | Session | {enrollments:[{id,pack_id,pack_version,created_at}]} for actor |
| POST /api/enrollments | Session | {packId,packVersion} → 201 {enrollment}; repeats return same enrollment |
| GET /api/enrollments/:id/progress | Owner | {progress:{packId,packVersion,attempts,completionPct,availableQuestIds}} |
| POST /api/enrollments/:id/attempts | Owner | {questId,answers:{questionId:choiceId}} plus Idempotency-Key → 201 receipt |

Enrollment and attempt IDs are UUIDs. Content IDs are lowercase slugs and versions
have three numeric components. Email is normalized to lowercase after trimming.
created_at is Unix milliseconds; recordedAt is server-generated ISO UTC.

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

- 400: malformed JSON, invalid fields/answers/structure/path IDs.
- 401: missing/malformed/expired/revoked session, invalid credentials.
- 403: wrong/missing origin, closed registration, forbidden publication.
- 404: missing resource or another learner's enrollment.
- 409: account unavailable, published version exists, idempotency_conflict or
  quest_locked_or_mastered. Retry old content/key for replay; do not invent new keys
  after a transport failure.
- 413: body above 1 MiB; 415: mutation without JSON; 429: auth rate/concurrency limit.

No publication edit/delete, latest-version alias, enrollment migration, privileged
progress reset, billing webhook, school connector or paid entitlement exists yet.
