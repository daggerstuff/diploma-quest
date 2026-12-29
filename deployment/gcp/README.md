# Diploma Quest on Google Cloud

Production host, deployment runners and the Android emulator runner all live on
one Google Compute Engine VM. This replaces the lost Azure `jerry` VPS, the
Azure `dq-android-01` emulator VM and their self-hosted runners.

## Why not the Hermes host

`herm` (`e2-medium`, 2 vCPU, 4 GiB, 100 GiB, `us-central1-a`) runs the Hermes
service and must not be disturbed. Measured on 2026-11-12:

| Fact | Value |
| --- | --- |
| Machine type | `e2-medium` (2 vCPU / 4 GiB) |
| `/dev/kvm` | absent |
| CPU `vmx`/`svm` flags | none (`grep -cE 'vmx\|svm' /proc/cpuinfo` = 0) |
| `kvm`/`kvm_intel` modules | not loadable; no char device 10:232 |
| Free RAM | ~0 GiB available with Hermes resident |

That combination cannot host production plus a Gradle build plus a
hardware-accelerated Android emulator, and enabling nested virtualization
requires an instance-level setting that only applies at boot. Reconfiguring
`herm` would have meant rebooting the Hermes host, so a separate VM was used
instead. `herm` was left untouched.

## Instance

| Setting | Value |
| --- | --- |
| Name | `diploma-quest-vm` |
| Zone | `us-central1-a` |
| Machine type | `n2-standard-4` (4 vCPU / 16 GiB) |
| Architecture | `x86_64` |
| Provisioning | `STANDARD` (on-demand, not Spot) |
| Nested virtualization | `enableNestedVirtualization: true` |
| Boot disk | 100 GiB `pd-balanced`, `/dev/root` |
| Image | Ubuntu 26.04 LTS |
| External IP | `35.223.196.227` |
| Firewall tags | `http-server`, `https-server` |
| Service account | default compute service account (no extra IAM granted) |

Nested virtualization is exposed because `n2` runs on Intel Ice Lake/Cascade
Lake and Google Cloud supports nested KVM for N1/N2/N2D hosts. Inside the guest
the CPU advertises `vmx`, `/dev/kvm` is `root:kvm 0660`, and KVM API 12 is
verified as the unprivileged `dq-android` runner account.

### Cost

List price for `n2-standard-4` in `us-central1` is $0.1942/hour, about
$141.79/month at 730 hours, plus 100 GiB `pd-balanced` at about $10/month:
**roughly $152/month on demand**. No committed-use discount was purchased.
Backups no longer leave through GCS: `dq-backup.sh` pushes over SFTP to the
daphne host (`/home/vivi/dq-backups`) and to the Cloudflare R2 bucket
`diploma-quest-backups`, which cost nothing extra at this size and keep working
while this project's billing account is disabled. Each copy is read back and
compared to the local SHA-256. Archives are a few kilobytes today.

## Host layout

```
/opt/dq/
  app/repo/              deployment checkout (dq-runner), deploy-owned
  bin/dq-ops.py          allowlisted operations (root-owned, sudo-granted)
  bin/dq-backup.sh       consistent off-host backup
  bin/verify-backup.py   isolated restore verifier
  backup-r2.env          root-only R2 S3 credentials (never written by a deploy)
  backups/               root-only local archives, 7 retained
  secrets/               dq-runner-only: cf-api-token, gh-artifact-token,
                         dq-deploy.key, deploy_known_hosts, deployment.env
  state/                 deployed.json, deploy_history.json, backup_state.json
/opt/dq/actions-runner/     deploy runner (dq-deploy-gcp)
/opt/dq-android-runner/     android runner (dq-android-01)
/opt/android-sdk/           cmdline-tools 23.0, platform 37.1, build-tools 37.0.0, API 35 x86_64 image
/opt/java/temurin-25/       JDK 25.0.5 LTS
/opt/gradle/gradle-9.9.4/   Gradle 9.9.4
```

The production data volume is the Docker named volume `deployment_quest-data`
(`/data` inside the api container) holding `quest.sqlite` and `evidence/`.

## Services

| Unit | Role |
| --- | --- |
| `docker.service` | container runtime |
| `deployment-api-1` / `deployment-caddy-1` | compose stack from `deployment/compose.yaml` |
| `deployment-clamav-1` | evidence scanning sidecar (clamd on 3310, signatures in the `clamav-db` volume); pre-pull the image before the first deploy that adds it |
| `actions.runner.daggerstuff-diploma-quest.dq-deploy-gcp.service` | deploy runner, label `diploma-quest-deploy` |
| `actions.runner.daggerstuff-diploma-quest.dq-android-01.service` | emulator runner, label `diploma-quest-android` |
| `dq-backup.timer` | daily 03:15 UTC off-host backup (SFTP to daphne + R2; see `dq-backup.sh`) |

Caddy serves 80/443 for `DQ_DOMAIN`, obtains and renews the Let's Encrypt
certificate over HTTP-01, and adds the security headers. The API also listens on
`127.0.0.1:3000` for local health checks. `DQ_SECURE_COOKIE=1` is set so the
session cookie is `Secure`. The lock hostname `lock.pixelthis.app` is a Cloudflare
Workers custom domain (`quest-to-the-cap`), not a vhost on this VM; `DQ_LOCK_DOMAIN`
is only the wallpaper link advertised by the API and the name `dq-ops.py lock_host`
reports to the public-health workflow.

The quest `A` record points at this VM. It can be DNS-only or proxied (orange cloud): the
deploy gate compares answers to this VM for a direct record, proves the tunnel path when
`cloudflared-dq.service` runs, and proves the edge path with Cloudflare's own `cf-ray`
header when the record is proxied - an address comparison is meaningless there, and only
the edge adds that header. Every other pixelthis.app record is untouched.

A Cloudflare Tunnel alternative exists and is fully provisioned
(`diploma-quest-gcp`, id `427fc0e3-c806-410c-a514-e69267263407`) with its run
token installed at `/etc/cloudflared/token`. `cloudflared-dq.service` is
disabled. It is pre-configured for a loop-free origin: normal traffic goes to
`https://127.0.0.1:443` with `noTLSVerify`, and `/.well-known/acme-challenge/*`
goes to `http://127.0.0.1:80` so HTTP-01 renewal still works through the tunnel.
Do not point the tunnel at `http://127.0.0.1:80` for all traffic: Caddy then
redirects every request back to HTTPS and the tunnel loops.

Adopting the tunnel additionally needs HTTPS enforcement at the edge. That is a
zone-level Cloudflare setting shared with the other pixelthis.app sites, so it
was not changed; without it, cleartext visitors would be served the app
(session cookies stay `Secure`, so they would simply appear signed out). To
adopt it: enable Always Use HTTPS or a hostname-scoped redirect rule, then
`systemctl enable --now cloudflared-dq.service` and point the quest record at
`427fc0e3-c806-410c-a514-e69267263407.cfargotunnel.com` (proxied).

## Provision from scratch

```bash
gcloud compute instances create diploma-quest-vm \
  --zone=us-central1-a --machine-type=n2-standard-4 \
  --enable-nested-virtualization \
  --image-family=ubuntu-2604-lts-amd64 --image-project=ubuntu-os-cloud \
  --boot-disk-size=100GB --boot-disk-type=pd-balanced \
  --tags=http-server,https-server --provisioning-model=STANDARD

sudo bash deployment/gcp/provision-host.sh
sudo bash deployment/gcp/install-ops.sh
sudo bash deployment/gcp/register-runner.sh "$REGISTRATION_TOKEN" deploy
sudo bash deployment/gcp/register-runner.sh "$REGISTRATION_TOKEN" android
```

## Another host

The runner roles are host-independent: the layout under `/opt/dq` is the contract, and the
registration name is not. Use Ubuntu 26.04 LTS (the `ubuntu-2604-lts-amd64` image family on
GCE) and the same `deployment/compose.yaml` / `Caddyfile` /
`deployment/.env.example` contract as production. `register-runner.sh` defaults to
`dq-<role>-gcp` for the original VM; on any other host pass `RUNNER_NAME=dq-deploy-<host>`
(and `DQ_RUNNER_HOME` if the runner should live elsewhere). `dq-ops.py` reads `DQ_DOMAIN`
from the deployment env file, so a host serving a different name gates on that name;
without a GCP metadata server it skips the address comparison and proves the edge path
from Cloudflare's `cf-ray` header. Install the same layout first (`provision-host.sh`,
`install-ops.sh`, the deployment env file, the deploy key), then register the role.

Two off-box targets are configured outside the installer. rclone must be 1.62 or
newer: Ubuntu's 1.60 build returns `501 NotImplemented` on every R2 upload and
only succeeds on rclone's retry. 1.76.0 is installed from the checksum-verified
GitHub release:

```bash
V=v1.76.0; Z=rclone-$V-linux-amd64.zip
curl -fsSL -o /tmp/$Z https://github.com/rclone/rclone/releases/download/$V/$Z
curl -fsSL -o /tmp/SHA256SUMS https://github.com/rclone/rclone/releases/download/$V/SHA256SUMS
(cd /tmp && grep " $Z\$" SHA256SUMS | sha256sum -c -)
python3 -m zipfile -e /tmp/$Z /tmp/rclone-unz
sudo install -m 755 /tmp/rclone-unz/rclone-$V-linux-amd64/rclone /usr/local/bin/rclone
```

The R2 credential is a root-only env file the deploy never writes:

```bash
sudo install -m 600 /dev/null /opt/dq/backup-r2.env
# RCLONE_CONFIG_R2_TYPE=s3
# RCLONE_CONFIG_R2_PROVIDER=Cloudflare
# RCLONE_CONFIG_R2_ACCESS_KEY_ID=<access key id>
# RCLONE_CONFIG_R2_SECRET_ACCESS_KEY=<secret access key>
# RCLONE_CONFIG_R2_ENDPOINT=https://<account id>.r2.cloudflarestorage.com
# RCLONE_CONFIG_R2_REGION=auto
# DQ_R2_BUCKET=diploma-quest-backups
```

The token behind those values is scoped to `diploma-quest-backups` with Object
Read & Write. That permission is S3-only in Cloudflare (the REST API refuses it),
and the bucket-level probe a scoped key cannot make is why `dq-backup.sh` passes
`--s3-no-check-bucket`; the read-back comparison is the real check.

`dq-backup.sh` fails closed when rclone or that file is missing, so a host
without them cannot report a backup that did not reach both targets.

A deploy installs `dq-ops.py` and `dq-backup.sh` together from the verified
release commit, stages and validates both before replacing either, and
re-executes so the new helper runs in the same deploy. Bump `HELPER_VERSION`
when either file changes: a release below the installed version never lowers
the host.

Runner registrations belong to one host. Do not copy `.runner`,
`.runner_migrated`, `.credentials` or `.credentials_rsaparams` from a retired
host. The installer rejects a copied registration whose name differs from the
expected `dq-<role>-gcp` identity; it does not replace another host's registration.
The deploy runner was re-registered as `dq-deploy-gcp` on November 18 after the
copied Azure identity caused session conflicts and sent publication jobs to
`jerry`. The retired registration and its local service are disabled and the
unit is masked (`sudo systemctl mask actions.runner.<owner>-<repo>.<old-name>.service`):
a disabled unit still starts on request, and recovery only starts enabled units.

To avoid putting a registration token in the outer command's arguments, the
installer also accepts it on stdin:

```bash
gh api --method POST repos/daggerstuff/diploma-quest/actions/runners/registration-token --jq .token \
  | sudo -n bash deployment/gcp/register-runner.sh '' deploy
```

## Operations

```bash
# start missing services and verify the Quest stack after an interruption
sudo -n /usr/bin/python3 /opt/dq/bin/dq-ops.py recover

# start the VM when it is stopped (must run outside the guest)
gcloud compute instances start diploma-quest-vm --zone=us-central1-a

# deploy an approved full commit SHA, then reload the stack
sudo -n /usr/bin/python3 /opt/dq/bin/dq-ops.py deploy <40-hex-sha>
sudo -n /usr/bin/python3 /opt/dq/bin/dq-ops.py restart

# isolated restore drill against one production archive
sudo -n /usr/bin/python3 /opt/dq/bin/dq-ops.py restore_check \
  /opt/dq/backups/dq-data-YYYYMMDDTHHMMSSZ.tar.gz
```

### Password reset (DIP-171)

When a learner's password is compromised and the learner cannot rotate it
themselves (locked out of every device), reset it from the host. It rehashes
the user's password in the same scrypt format the API checks and deletes every
session row for that user, so every signed-in device - including the
compromised one - is signed out immediately; no restart is needed. It works
while the API is running or stopped (the volume is written directly, in the
API's own scrypt format).

```bash
# interactive: two prompts for the new password (never echoed, never in argv)
sudo -n /usr/bin/python3 /opt/dq/bin/dq-ops.py password-reset <username>

# or pass the new password as the third argument (visible in this shell's
# history and in `ps` while it runs - prefer the prompt form)
sudo -n /usr/bin/python3 /opt/dq/bin/dq-ops.py password-reset <username> '<new-password>'
```

The new password must satisfy the same rules as registration (at least 12
characters, at most 256 bytes). The command prints a one-line JSON summary
(username, role, `sessions_revoked`) and never prints the password or the hash.

**Audit.** Every reset appends a record to `/opt/dq/state/password_resets.json`
(newest first: timestamp, username, role, sessions revoked, helper version).
To audit: `sudo cat /opt/dq/state/password_resets.json`. Cross-check the entry's
`at` against when you ran the command and confirm the account logged back in
with the new password (the learner confirms out-of-band; the API logs no
credential events). Backups include that state directory, so the ledger
survives a restore.

The deploy runner is granted exactly one passwordless command:
`/usr/bin/python3 /opt/dq/bin/dq-ops.py *`. The Android runner has no sudo at
all and only `kvm` group access.

## Resource isolation

- The Android runner builds in `/home/dq-android` with its own Gradle cache and
  its own AVD; it never reads `/opt/dq/secrets`, `/opt/dq/backups` or the
  production volume.
- Container logs are capped at 10 MiB x 3 files; api is limited to 1.5 CPU /
  768 MiB and Caddy to 0.5 CPU / 256 MiB.
- Emulator cleanup runs in an `always()` step (`adb emu kill`, pid kill,
  `pkill -f qemu-system-x86_64`) so a failed suite cannot leave QEMU resident.
- Neither runner executes untrusted pull-request code: the deploy and emulator
  workflows run only on `push` to `master` or an approved `workflow_dispatch`.

## Azure retirement

`deployment/android-runner/` (azd/Bicep) is historical. It documents the Azure
constraints that forced the earlier design and is no longer used. Nothing in it
runs. The Azure VM, its disks and the Azure runner were never deleted from this
repository's side; they remain as recoverable resources in the Azure
subscription.
