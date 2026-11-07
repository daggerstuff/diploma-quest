# TLS deployment preparation

This configuration is a deployment **template**. It has not been deployed and requires an owned domain, host, DNS, and operator approval.

1. Copy `.env.example` to `.env`; replace with the real domain.
2. Install Docker and Compose on a host; point DNS to it and allow TCP 80/443.
3. From `deployment/` run `docker compose up -d`.
4. Check TLS and `https://YOUR_HOST/api/bootstrap` before any real student record upload.
5. Set iOS/Android server settings to `https://YOUR_HOST`.

Private data is in the named `quest-data` volume. Set up encrypted off-host backups of both `quest.sqlite` and the evidence directory, verify restores, and restrict access to operators. Do **not** expose the API while relying solely on prototype-grade security. Before external testing, add ingress throttling, recovery flows, consent/privacy documents, log redaction, app monitoring, and operational incident procedures. Caddy TLS alone is not a full security audit.

Do not commit a real `.env`, credentials, signing material, or learner documents. Do not use HTTP on physical mobile devices.


## Production hostname for Diploma Quest

Intended hostname: `quest.pixelthis.app`. This is separate from the zone apex `pixelthis.app`
so existing websites and email routing are unaffected.

Cloudflare DNS record to create (if not already present):

| Type | Name | IPv4 address | Proxy status | TTL |
|---|---|---|---|---|
| A | quest | 9.205.154.128 | DNS only (initial TLS validation) | Auto |

Verify `quest.pixelthis.app` resolves to the VPS before deployment. Ensure
inbound TCP 80 and 443 are reachable. Set the VPS environment file
`/opt/dq/secrets/deployment.env` to include `DQ_DOMAIN=quest.pixelthis.app`
without overwriting any unrelated variables.

Deploy only an approved full master commit SHA via the existing `dq-deploy.yml`
workflow. Confirm `https://quest.pixelthis.app/api/bootstrap` responds with
JSON over a valid certificate; the deployment is not production-ready until
this check passes. Once Caddy works directly, Cloudflare proxy mode can be
evaluated separately with SSL/TLS encryption mode Full (strict).
