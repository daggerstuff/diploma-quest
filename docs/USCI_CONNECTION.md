# USCI connection investigation

Checked November 16, 2026 UTC. No live academic sync has been established.

## Verified public infrastructure

- The [portal's public JavaScript](https://my.uscareerinstitute.edu/js/app.js)
  calls `/api/v1/` routes using Axios and a CSRF header. It handles HTTP 401 by
  returning the user to login.
- `GET /api/v1/get_num_unread_messages` returns HTTP 401 without authorization.
  This is a known read operation, not an academic-record endpoint.
- The [SIMS sign-in flow](https://sims.uscareerinstitute.edu/auth/cloudole/redirect)
  redirects to `https://my.uscareerinstitute.edu/oauth/authorize` using an
  authorization code flow with a registered SIMS callback.
- `GET /oauth/token` returns HTTP 405 with `Allow: POST`.
- Unauthenticated JSON GET requests to `/oauth/scopes`, `/oauth/clients`, and
  `/oauth/personal-access-tokens` return HTTP 401.
  A deliberately nonexistent `/oauth/` route returns 404, providing a negative
  control against a blanket authentication response for arbitrary paths.
- These route names match [Laravel Passport's JSON API](https://laravel.com/docs/8.x/passport#personal-access-tokens).
  Passport documents personal-token creation from an authenticated application
  session. This is a candidate, not confirmation that USCI enables student token
  creation, exposes academic records through bearer tokens, or grants external
  application registration. A 401 alone does not establish those capabilities.

## Avenues checked

| Avenue | Observed result | What remains necessary |
| --- | --- | --- |
| Student API | Internal API confirmed; known read endpoint returns 401 | Authorized access and observed academic endpoints |
| OAuth application | Authorization-code entry point confirmed | Our own client registration, permissions and renewal behavior |
| Personal access token | Token-management routes require authentication | Verify account permissions and available scopes after authorized login |
| Existing browser session | No attached school browser available in this terminal environment | An existing authorized browser/session |
| Runtime configuration | No USCI/school credential configuration found among environment key names | A school-issued credential configured privately |
| Repository secrets | Only the four Android signing-secret names are present | No school credential was available through this route |
| Connected email | Narrow search found no matching school messages | A real school report/notification source |
| Connected Drive | Search for USCI documents returned no results | A real exported record; this would be a snapshot, not ongoing sync |
| Public developer/community material | No working USCI client, grade export procedure or connector found in searched Reddit, GitHub/grep.app, Postman or vendor material | Verified implementation evidence |
| School reporting | [Partner reporting](https://www.uscareerinstitute.edu/partners) advertised | Confirm a scheduled export/feed for this enrollment |

GitHub repositories named Cloudole were also inspected. For example,
[cloudole_backend](https://github.com/eistonCloudole/cloudole_backend/blob/master/README.md)
documents a Shopify application, not USCI's LMS; these name matches do not
provide a school connector.

No student passwords, session values, academic records or token values are
stored in this document. No school token or client was created.

## Reproducible connection check

Run from the repository root:

```sh
node scripts/check-usci-connection.mjs
```

The command makes only GET requests to the exact school origin, refuses
redirects, discards response bodies and prints status metadata. If an approved
bearer token is already configured privately in `DQ_USCI_TOKEN`, it can check
that credential without printing it. Do not put a token in source control or a
command-line argument. Exit 2 means authorization is required; exit 1 means
academic sync is still unverified. The check never reports a working academic
connection from a login page or successful unrelated endpoint.

## Next technical step

In an authorized school session, inspect the scopes/token options and observe
the requests made by the student's own grade/progress screen. Confirm whether
those requests accept an approved token and whether they leave school records
unchanged. Then implement the academic response mapping and renewal strategy
against the observed contract.

Until that contract is known, preserve the existing pending-evidence import
flow. Neither a successful authorization check nor imported metadata should
automatically award academic credit or rewards.
