# Deployment

Production runs on Google Cloud. The authoritative host, provisioning and
operations documentation is [`gcp/README.md`](gcp/README.md); this file covers
the application-facing pieces that are host independent.

## Production shape

```
browser / Android / iOS client
        |  HTTPS (Let's Encrypt certificate on the host)
        v
quest.pixelthis.app  --A-->  35.223.196.227 (diploma-quest-vm, DNS only)
        |
        v
   Caddy :80/:443 (ACME HTTP-01, headers, compression, 8 MiB body cap)
        |
        +--> api :3000  (node:24-bookworm-slim@sha256:dc26ae92…, /data = deployment_quest-data volume)
        |         |
        |         +-- clamnet --> clamav :3310 (clamav/clamav:stable@sha256:46eb6eaa…, clamav-db volume)
        |
        +--> (no lock site block: lock.pixelthis.app is a Cloudflare Worker custom domain)
```

- `compose.yaml` runs three services: `api`, `caddy` and the `clamav` evidence-scanning
  sidecar. Every image is pinned by digest (Dependabot bumps the pins weekly); the
  application code is bind-mounted read-only. `clamnet` is a private bridge shared
  by `api` and `clamav` only (Caddy stays on the default bridge), and an upload is
  refused when clamd cannot answer, so a broken scanner never becomes an unscanned upload.
- `Caddyfile` terminates TLS itself and renews through Let's Encrypt HTTP-01,
  which needs inbound TCP 80/443 (the `http-server`/`https-server` tags are set
  and the default VPC firewall allows both). It has one site block, for `DQ_DOMAIN`;
  `lock.pixelthis.app` is a Cloudflare Workers custom domain, not a vhost here.
- `DQ_SECURE_COOKIE=1` makes the session cookie `Secure`.
- `DQ_PROXY_SECRET` is a shared value Caddy stamps on every proxied request
  (`X-DQ-Proxy-Secret`) and the API requires before it honours
  `X-Forwarded-For`. Without it the API warns once at boot and trusts the header
  from any peer, so another container on the network could forge a client
  address and win a fresh rate-limit budget. Set it in the deployment
  environment file, alongside `DQ_DOMAIN`, then recreate both readers together
  with `docker compose up -d` (a plain `restart` keeps the old value in the
  running containers): if only one side picks up a new value, every request
  looks like it came from Caddy and all clients share one budget. `dq-ops.py
  deploy` refuses to land a release until that line holds a non-empty value.
- Production data (SQLite database plus evidence uploads) lives in the named
  Docker volume `deployment_quest-data`, never in the git checkout.

## Deployment styles

All server deployments share one contract: `compose.yaml` (api + clamav + caddy),
`Caddyfile`, the environment keys documented in `deployment/.env.example`, and
`gcp/provision-host.sh` (Ubuntu 26.04 LTS, Node 24, JDK 25, Gradle 9.9.4, Android
SDK platform 37.1 / build-tools 37.0.0 / API 35 x86_64 image).

| Style | Host | Shared contract | What differs |
| --- | --- | --- | --- |
| Production | `diploma-quest-vm` (`n2-standard-4`, Ubuntu 26.04 LTS, nested virtualization) | `provision-host.sh`, `install-ops.sh`, compose stack, `.env.example` keys, Caddyfile | Deploy/Android runners, `dq-ops.py`/`dq-backup.sh` units, off-host backups and public-health probes live here |
| Staging | `dq-staging` (`n2-standard-2`, `ubuntu-2604-lts-amd64`, no service account) | Same `provision-host.sh`, compose stack and `.env.example` keys | Run-only: no operator helper, deploy path/trusted git store, runner registration or backup target; own `deployment_quest-data` volume (`STAGING.md`) |
| Another host | Any Ubuntu 26.04 x86_64 VM | Same `/opt/dq` layout, provision/install scripts, compose stack and Caddyfile | Runner names via `RUNNER_NAME`; `DQ_DOMAIN` gates the name; without GCP metadata the deploy proves the Cloudflare edge path via `cf-ray` |
| Local development | Workstation | Node 24 server and web client | No Docker, Caddy or clamav; `cd server && npm start`; never expose remotely |

`lock.pixelthis.app` is the same Cloudflare Workers custom domain (`quest-to-the-cap`) in
every style; it is not part of the VM stack. See [Lock surface](#lock-surface-lockpixelthisapp).

## First run

A fresh deployment is reachable through Caddy before it is initialized, so
`POST /api/setup` is gated. Set `DQ_SETUP_TOKEN` in the deployment environment
file (the same file Compose reads; start from `deployment/.env.example` for the full
key list); the setup form then asks for it, and a request without it is refused with 403. Without a token the route only answers
from loopback, so open an SSH tunnel to `127.0.0.1:3000` instead of using the
public origin. Either way the master is created once; a second call returns 409.

## Public Android installer

`https://quest.pixelthis.app/apk/diploma-quest-latest.apk` is written by
`.github/workflows/android-publish.yml` after it verifies the signed-release
manifest (commit, run id, APK SHA-256) and the pinned certificate in
`android-signing-identity.json`. It first verifies that the versioned APK is
served by the public origin, then replaces the latest installer atomically and
re-downloads that URL to compare hashes. This prevents a runner on a retired
host from replacing its local installer while the public domain serves another host.

APKs in `server/public/apk/` are **not** tracked in git. A deploy must
never revert the public installer to a committed copy, and the legacy root
`refresh_apk` helper that published debug builds is gone for good.

The signed release also stages its candidate on the runner host at
`/var/lib/diploma-quest/release-candidates/<commit>/<run id>/` (APK plus
manifest), and the publisher reads that staged copy first: the uploaded artifact
is the fallback, used only when no staged directory exists for the run. Both
runners live on the production host, so publication does not depend on Actions
artifact storage, which is a shared 500 MB allowance that can be exhausted
independently of this repository. The publisher applies every check to the
staged copy that it applies to an uploaded artifact: the run must be the latest
successful signed release on `master`, its exact commit must have a successful
dedicated emulator run, the manifest's commit, run id and APK SHA-256 must match
the bytes it was given, and `apksigner verify --print-certs` must report the
pinned certificate for those bytes. The signature check is the one that matters
for a staged copy: the manifest only states which certificate signed the APK,
and a directory the build user can write would otherwise let a job on that
account pair its own APK with a rewritten manifest.

The emulator runner has one slot. A `master` push that starts the emulator smoke and the
signed release holds it for about half an hour, and the checks of every open pull request queue
behind it: `integration`, `web-check` and `ui-smoke` sitting `QUEUED` for ten or twenty minutes
means the slot is busy, not that a workflow is broken. Let the queue drain; re-running or
bypassing required checks does not move a job to the front.

One-time host setup (repeat after moving the runners to a new host):

```bash
sudo install -d -m 0755 -o dq-android -g dq-android /var/lib/diploma-quest/release-candidates
sudo install -d -m 0755 -o dq-android -g dq-android /var/lib/diploma-quest/ci-diagnostics
```

The release job (user `dq-android`) writes there; the publisher (user
`dq-runner`) only needs read access, which the 0755 mode gives it. The release
job keeps the five newest candidates. The emulator and platform-acceptance jobs
stage their instrumentation report sets under `ci-diagnostics/<run id>/` (14-day
prune) while artifact storage is quota-capped, and the report-diagnostics reader
inspects the newest trusted staged snapshot before falling back to artifacts.
Staged snapshots are runner-writable, so they are diagnostic hints only — the
reader labels them as not artifact-verified, and any gating decision still needs
the Actions log or an uploaded artifact.

The upgrade-test baseline is pinned separately in `upgrade-baseline.json` and
kept at `/opt/dq/state/upgrade-baselines/<version_code>.apk`, outside the
publisher's two-version retention directory. See `SIGNING_AND_RECOVERY.md` for
the off-host copy and the upgrade drill.

## Public iOS sideload build

`https://quest.pixelthis.app/altstore.json` is the AltStore-format source that
SideStore, AltStore Classic and TrollStore read, and `https://quest.pixelthis.app/ios`
is the install guide. The source advertises a build only while
`server/public/ipa/release.json` and the archive it names agree on version,
build, commit, byte size and SHA-256; otherwise it lists no app and the guide
hides the download. Both routes come from the checkout, so a deploy publishes
them without any file in place.

Unsigned IPAs in `server/public/ipa/` are **not** tracked in git, and the
directory does not exist in a fresh clone, so the deploy helper creates it and
hands it to `dq-runner` before Compose starts the api (a mountpoint Docker
created itself would be `root:root` and unwritable). Publish with
`install -m 644 … /opt/dq/app/repo/server/public/ipa/` as `dq-runner` after the
first deploy of the helper, then confirm `/api/ios-release` lists the build.
`deployment/compose.yaml` mounts the directory read-only into the api, so a new
build needs no restart. Runbook: `docs/IOS_SIDELOAD.md`.

## Lock surface (`lock.pixelthis.app`)

`lock.pixelthis.app` is **not served by this VM or the API**. The hostname is a Cloudflare
Workers custom domain for the `quest-to-the-cap` project (the submodule in this repo), which
serves the static graduation-countdown landing page and wallpaper export. Its DNS record is
proxied at Cloudflare, so `Caddyfile` has no site block for it and `dq-ops deploy` does not
probe or pin it (helper version 5 removed the lock hostname from the deploy gate).

- The live countdown payload and wallpaper still live on the quest host: `GET
  https://quest.pixelthis.app/api/countdown` is public and server-owned (America/New_York);
  `GET /api/countdown.png` renders the same target server-side (`?w=`/`?h=`, 360–2160 ×
  360–3840). The installable lock PWA at `https://quest.pixelthis.app/lock/`, the Android
  `QuestCountdownWidget`, the iOS widget and the iOS Live Activity read that payload and keep
  their own local tick from the target instant.
- `compose.yaml` passes the countdown policy to the api: `DQ_COUNTDOWN_TITLE`,
  `DQ_COUNTDOWN_TARGET` (a zone-less value is wall-clock time in `DQ_COUNTDOWN_TIME_ZONE`)
  and `DQ_COUNTDOWN_TIME_ZONE`. A changed value reaches the container only when Compose
  recreates it, so apply a new target with `docker compose up -d api` from the same
  directory and environment file as the deploy - `docker compose restart api` keeps the
  old environment. No client release is involved.
- `DQ_LOCK_DOMAIN` remains in the api environment and `.env.example` only as the advertised
  wallpaper link host and the name the public-health workflow asks `dq-ops.py lock_host` for;
  Caddy does not bind it. Changing it in `deployment.env` requires recreating the api container
  (`docker compose up -d api`) so `/api/bootstrap` advertises the new link.
- The Worker page is deployed from the `quest-to-the-cap` repository (its own workflow), not
  from this VM. Commit there and update the submodule pointer here when the lock page changes.
  `dq-public-health` probes the Worker hostname unpinned (landing page and `/assets/...`) and
  probes `/api/countdown` and `/api/countdown.png` on the quest host.

Manual verification (the Worker host is never pinned to this VM; the countdown API and PNG are
on the quest host):

```bash
curl -s https://lock.pixelthis.app/ | grep -q 'Quest to the Cap'          # Worker landing page
curl -s -o /dev/null -w '%{http_code}\n' https://lock.pixelthis.app/assets/ellie-welcome.webp
curl -s https://quest.pixelthis.app/api/countdown | python3 -m json.tool | head
curl -s https://quest.pixelthis.app/api/countdown.png | head -c 8 | xxd  # PNG signature
```

`curl -I` sends `HEAD`, which falls through the API's 404 handler; use `GET` as above.

## Signing

`android-signing-identity.json` pins the production certificate
`2954553998aac4ffcb4a97a4836bf3e1f70c2337cbd4a3504e68b3617a6e3685`. Reuse the
existing `DQ_RELEASE_*` repository secrets; never generate a replacement
production key as routine setup. See `SIGNING_AND_RECOVERY.md`.

## Historical

`android-runner/` is the retired Azure (azd/Bicep) emulator-runner project. It
documents why the Azure Basv2 production VM could not expose nested
virtualization. It is not used by any current workflow.
