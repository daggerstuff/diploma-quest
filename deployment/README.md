# Deployment

Production runs on Google Cloud. The authoritative host, provisioning and
operations documentation is [`gcp/README.md`](gcp/README.md); this file covers
the application-facing pieces that are host independent.

## Production shape

```
browser / Android client
        |  HTTPS (Let's Encrypt certificate on the host)
        v
quest.pixelthis.app  --A-->  35.223.196.227 (diploma-quest-vm, DNS only)
        |
        v
   Caddy :80/:443 (ACME HTTP-01, headers, compression, 8 MiB body cap)
        |
        v
   api :3000  (node:24-bookworm-slim, /data = deployment_quest-data volume)
```

- `compose.yaml` runs the api and Caddy. The api image is `node:24-bookworm-slim`;
  the application code is bind-mounted read-only.
- `Caddyfile` terminates TLS itself and renews through Let's Encrypt HTTP-01,
  which needs inbound TCP 80/443 (the `http-server`/`https-server` tags are set
  and the default VPC firewall allows both).
- `DQ_SECURE_COOKIE=1` makes the session cookie `Secure`.
- Production data (SQLite database plus evidence uploads) lives in the named
  Docker volume `deployment_quest-data`, never in the git checkout.

## Public Android installer

`https://quest.pixelthis.app/apk/diploma-quest-latest.apk` is written by
`.github/workflows/android-publish.yml` after it verifies the signed-release
manifest (commit, run id, APK SHA-256) and the pinned certificate in
`android-signing-identity.json`. It first verifies that the versioned APK is
served by the public origin, then replaces the latest installer atomically and
re-downloads that URL to compare hashes. This prevents a runner on a retired
host from replacing its local installer while the public domain serves another host.

APKs in `diploma-quest-v3/public/apk/` are **not** tracked in git. A deploy must
never revert the public installer to a committed copy, and the legacy root
`refresh_apk` helper that published debug builds is gone for good.

The upgrade-test baseline is pinned separately in `upgrade-baseline.json` and
kept at `/opt/dq/state/upgrade-baselines/<version_code>.apk`, outside the
publisher's two-version retention directory. See `SIGNING_AND_RECOVERY.md` for
the off-host copy and the upgrade drill.

## Signing

`android-signing-identity.json` pins the production certificate
`2954553998aac4ffcb4a97a4836bf3e1f70c2337cbd4a3504e68b3617a6e3685`. Reuse the
existing `DQ_RELEASE_*` repository secrets; never generate a replacement
production key as routine setup. See `SIGNING_AND_RECOVERY.md`.

## Historical

`android-runner/` is the retired Azure (azd/Bicep) emulator-runner project. It
documents why the Azure Basv2 production VM could not expose nested
virtualization. It is not used by any current workflow.
