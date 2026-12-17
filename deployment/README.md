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

## First run

A fresh deployment is reachable through Caddy before it is initialized, so
`POST /api/setup` is gated. Set `DQ_SETUP_TOKEN` in the deployment environment
file (the same file Compose reads); the setup form then asks for it, and a
request without it is refused with 403. Without a token the route only answers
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

`lock.pixelthis.app` is served by the same api container as the quest itself, so the countdown
page, the wallpaper PNG and every native surface read one target date instead of a date baked
into a downloaded image.

- `Caddyfile` adds a second site block on `{$DQ_LOCK_DOMAIN:lock.pixelthis.app}` that redirects
  the bare host to `/lock/` and proxies everything else to `api:3000`. Point the host's DNS at the
  same VM as `DQ_DOMAIN`; Caddy issues its certificate over HTTP-01 with no extra configuration.
- First deploy of this block, cut over the old artifact. `lock.pixelthis.app` used to be served by
  the Cloudflare Worker `quest-to-the-cap` (the wallpaper-export page that is not in this repo),
  attached as a **Worker custom domain**. That attachment is what makes the hostname's DNS record
  read-only in the Cloudflare API (`AAAA 100::`, `meta.read_only: true`), so the record cannot be
  repointed while it exists. Remove the custom domain first — Workers → `quest-to-the-cap` →
  Settings → Domains & Routes → remove `lock.pixelthis.app`, or
  `DELETE /client/v4/accounts/<account>/workers/domains/<domain-id>` — then create the A record
  `lock` → the VM's address with the Cloudflare proxy **off** (DNS only). A proxied record keeps
  serving the stale page from the edge and blocks Caddy's HTTP-01 challenge, which is how the
  frozen "save a PNG" page stayed live in the first place. The Worker script itself can stay; once
  the custom domain is gone it is unreachable.
- `compose.yaml` passes `DQ_LOCK_DOMAIN` to Caddy and the countdown policy to the api:
  `DQ_COUNTDOWN_TITLE`, `DQ_COUNTDOWN_TARGET` (a zone-less value is wall-clock time) and
  `DQ_COUNTDOWN_TIME_ZONE`. A changed value reaches the container only when Compose
  recreates it, so apply a new target with `docker compose up -d api` from the same
  directory and environment file as the deploy - `docker compose restart api` keeps the
  old environment. No client release is involved.
- `GET /api/countdown` is the public payload every surface reads; `GET /api/countdown.png`
  renders it server-side (`?w=`/`?h=`, 360–2160 × 360–3840) for the daily Shortcuts automation
  documented on the page. Both are anonymous: the countdown carries no learner data.
- A still image is a snapshot, so the PNG is only ever a *refresh source*. The moving number
  lives in `/lock/` (PWA), the Android `QuestCountdownWidget` and the iOS Live Activity/widget.

`dq-ops deploy` proves these routes itself: on the lock host it requires `GET /` to land on
/lock/, `/lock/` to answer `text/html`, `/api/countdown` to answer `application/json` and
`/api/countdown.png` a PNG. The countdown routes are checked whenever the deployed commit
carries `server/countdown.mjs`, so a rollback to an older release keeps its baseline routes.
Those requests pin the hostname to loopback on purpose, which proves Caddy and the certificate
for the name but says nothing about DNS, so the deploy then gates the record itself, in one of
two modes per hostname. A direct name must resolve to the VM's own external address and to
nothing else: one extra `A` answer, or any `AAAA` answer, fails the release because this VM
publishes no IPv6. A name that still answers with Cloudflare's edge can never be proved by
comparing addresses, so while `cloudflared-dq.service` runs it is accepted only when the same
routes the pinned probe just passed are requested again without `--resolve`, over real DNS and
the edge, and answer with the same status, content type and landed URL. A proxied name whose
tunnel is stopped, and a record that is missing, fail there instead; a proxied name pointing at
another origin is not distinguished by that probe, which is why the tunnel has to be the one
this host runs.
Every one of them passes the loopback checks while no client reaches the host.

Verify by hand the same way, leaving the root request unpinned so it exercises the public DNS path
and pinning the rest to loopback. The unpinned request only proves the family it connected on - a
correct A record hides a stale AAAA one - so both families are asked for separately:

```bash
curl -s -o /dev/null -D - https://lock.pixelthis.app/   # unpinned: the redirect real clients get
curl -sL -o /dev/null -D - --resolve lock.pixelthis.app:443:127.0.0.1 https://lock.pixelthis.app/lock/
curl -s --resolve lock.pixelthis.app:443:127.0.0.1 https://lock.pixelthis.app/api/countdown
curl -s --resolve lock.pixelthis.app:443:127.0.0.1 https://lock.pixelthis.app/api/countdown.png | head -c 8 | xxd
dig +short lock.pixelthis.app A      # must answer the VM's address, not a Cloudflare edge IP
dig +short lock.pixelthis.app AAAA   # must answer nothing: this VM publishes no IPv6
```

Ask the resolver directly with `dig`, never `getent`: the libc lookup honours NSS and
`AI_ADDRCONFIG`, so a host with no IPv6 route is told "no AAAA" whatever the zone holds, and a
stale AAAA record is exactly the answer that sends a client elsewhere. An IPv4-mapped answer
(`::ffff:1.2.3.4`) is still an AAAA record and still fails the deploy, and a resolver that does
not answer at all fails it too instead of reading as an empty record. `dig` ships in
`bind9-dnsutils`, which `provision-host.sh` installs.
Expect a `3xx` with `location: /lock/` from that first, unpinned root request - a `200` there means a
Cloudflare edge record is still serving something else - then `200` and `text/html`, then
`target`/`days`/`label`, then the PNG signature. The route
answers `GET`, and `curl -I` sends `HEAD`, which falls through to the 404 handler. Without the
pin these commands test the DNS record as well, and a proxied record answers from Cloudflare's
edge with the stale Worker page instead of this VM.

## Signing

`android-signing-identity.json` pins the production certificate
`2954553998aac4ffcb4a97a4836bf3e1f70c2337cbd4a3504e68b3617a6e3685`. Reuse the
existing `DQ_RELEASE_*` repository secrets; never generate a replacement
production key as routine setup. See `SIGNING_AND_RECOVERY.md`.

## Historical

`android-runner/` is the retired Azure (azd/Bicep) emulator-runner project. It
documents why the Azure Basv2 production VM could not expose nested
virtualization. It is not used by any current workflow.
