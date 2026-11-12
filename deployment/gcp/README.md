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
Storage and egress for the backup bucket are billed separately and are small
(archives are a few kilobytes today).

## Host layout

```
/opt/dq/
  app/repo/              deployment checkout (dq-runner), deploy-owned
  bin/dq-ops.py          allowlisted operations (root-owned, sudo-granted)
  bin/dq-backup.sh       consistent off-host backup
  bin/verify-backup.py   isolated restore verifier
  backups/               root-only local archives, 7 retained
  secrets/               dq-runner-only: cf-api-token, gh-artifact-token,
                         dq-deploy.key, deploy_known_hosts, deployment.env
  state/                 deployed.json, deploy_history.json, backup_state.json
/opt/dq/actions-runner/     deploy runner (diploma-quest-vps-01)
/opt/dq-android-runner/     android runner (dq-android-01)
/opt/android-sdk/           cmdline-tools 23.0, platform 37, build-tools 37.0.0
/opt/java/temurin-25/       JDK 25.0.5 LTS
/opt/gradle/gradle-9.9.1/   Gradle 9.9.1
```

The production data volume is the Docker named volume `deployment_quest-data`
(`/data` inside the api container) holding `quest.sqlite` and `evidence/`.

## Services

| Unit | Role |
| --- | --- |
| `docker.service` | container runtime |
| `deployment-api-1` / `deployment-caddy-1` | compose stack from `deployment/compose.yaml` |
| `actions.runner.daggerstuff-diploma-quest.diploma-quest-vps-01.service` | deploy runner, label `diploma-quest-deploy` |
| `actions.runner.daggerstuff-diploma-quest.dq-android-01.service` | emulator runner, label `diploma-quest-android` |
| `dq-backup.timer` | daily 03:15 UTC off-host backup |

Caddy serves 80/443 for `DQ_DOMAIN`, obtains and renews the Let's Encrypt
certificate over HTTP-01, and adds the security headers. The API also listens on
`127.0.0.1:3000` for local health checks. `DQ_SECURE_COOKIE=1` is set so the
session cookie is `Secure`.

The earlier design fronted the origin with a Cloudflare Tunnel. That tunnel
(`diploma-quest-jerry`) is down and its run token cannot be read with the
available API token (`GET /cfd_tunnel/{id}/token` and tunnel creation both time
out), so the edge was moved to a direct certificate on this host. The quest
DNS record is now a DNS-only `A` record pointing at this VM; every other
pixelthis.app record is untouched. `cloudflared-dq.service` is installed but
disabled and can be re-enabled if a tunnel token becomes available.

## Provision from scratch

```bash
gcloud compute instances create diploma-quest-vm \
  --zone=us-central1-a --machine-type=n2-standard-4 \
  --enable-nested-virtualization \
  --image-family=ubuntu-2404-lts-amd64 --image-project=ubuntu-os-cloud \
  --boot-disk-size=100GB --boot-disk-type=pd-balanced \
  --tags=http-server,https-server --provisioning-model=STANDARD

sudo bash deployment/gcp/provision-host.sh
sudo bash deployment/gcp/install-ops.sh
sudo bash deployment/gcp/register-runner.sh "$REGISTRATION_TOKEN" deploy
sudo bash deployment/gcp/register-runner.sh "$REGISTRATION_TOKEN" android
```

## Operations

```bash
# service recovery after a host or daemon interruption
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
