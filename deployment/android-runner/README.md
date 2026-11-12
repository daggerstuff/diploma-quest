> **RETIRED.** This Azure (azd/Bicep) project is historical and is not used by
> any current workflow. Production, the deploy runner and the Android emulator
> runner now run on Google Cloud; see `deployment/gcp/README.md`. Do not
> provision from this directory.

# Android emulator runner (Azure, historical)

Provision-only azd project for a VM that exposes nested virtualization, so
`/dev/kvm` exists inside the guest and the Android emulator can run with
hardware acceleration.

## Why this exists

The production VM (`jerry`, `Standard_B4as_v2`) cannot run the emulator. Basv2
does not support nested virtualization, so the guest CPU exposes no `svm`/`vmx`,
`kvm_amd` refuses to bind, and no `/dev/kvm` node is ever created. No package,
module or permission change can fix that.

## What the subscription actually allows

Verified against subscription `Azure for Students`:

| Constraint | Value |
| --- | --- |
| Regional cores, Denmark East | 4 / 6 used |
| Low-priority (Spot) cores, Denmark East | 0 / 3 used |
| `standardDASv5Family` / `standardDSv5Family` | 0 / 0 (closed) |
| `standardDSv3Family`, `standardFSv2Family` | 0 / 4 |
| `standardDASv4Family` | 0 / 4, but the series does not support nested virtualization |
| Eligible regions | Denmark East works; West Europe, North Europe, UK South and Germany West Central are refused by region policy; Sweden Central accepts deployments but has no `Dsv3`/`Fsv2` capacity |

Every on-demand nested-virtualization size is therefore blocked: 4-core sizes
exceed the regional core limit, 2-core v5 sizes hit a zero family quota, and the
8 GiB `F2s_v2` is too small for Gradle plus the emulator.

A Spot VM draws on `lowPriorityCores` instead of regional cores, which is why
this project defaults to a Spot `Standard_D2as_v5` (2 vCPU, 8 GiB).

## Cost

There is no free Azure tier that supports nested virtualization: the free
B-series allowance cannot expose it. This runs against the student credit
instead. Spot pricing is heavily discounted but variable, and the VM bills
while it runs, so deallocate it when idle:

```bash
az vm deallocate -g JERRY_GROUP -n dq-android-01
az vm start -g JERRY_GROUP -n dq-android-01
```

Spot instances can be evicted with 30 seconds notice; the VM is configured with
`evictionPolicy: Deallocate`, so a CI run may fail and need a retry.

## Provision

```bash
azd auth login --managed-identity      # this host has only a system-assigned identity
azd env new dq-android
azd env set AZURE_SUBSCRIPTION_ID <subscription-id>
azd env set AZURE_RESOURCE_GROUP JERRY_GROUP
azd env set AZURE_LOCATION denmarkeast
azd env set AZURE_VM_SIZE Standard_D2as_v5
azd env set AZURE_SPOT true
azd env set SSH_SOURCE_PREFIX <operator-ip>/32
azd env set SSH_PUBLIC_KEY "$(cat ~/.ssh/<key>.pub)"
azd provision
```

`infra/main.parameters.json` substitutes those azd environment values. The
`.azure/` directory holds local environment state and is gitignored.

## Operator access

Two keys authenticate as the admin user on `dq-android-01`, both living on the
production VPS rather than in this repository:

| Key | Fingerprint | Purpose |
| --- | --- | --- |
| `~/.ssh/dq-android-runner` | `SHA256:ma42FuPjv+EVii5+b1LyoAKoqDNInMCuvhbx78Mx6RI` | built the host |
| `~/.ssh/dq-android-operator` | `SHA256:B56rtY3kKlUKb5VQx0hiu/kkxOJeijn6VUuSBstSi7w` | separate identity for agents and automation |

The split exists so the build key can be retired without re-provisioning, and so
an automated client never holds the key the host was created with. Both are
passwordless and the admin account has sudo, so treat either as root-equivalent.
Revoke one by deleting its line from `/home/dqadmin/.ssh/authorized_keys`; no
reboot or re-registration is needed.

## Constraints baked into the template

- `securityType` is left unset. Trusted Launch requires a Gen2 image and removes
  nested virtualization; setting `Standard` explicitly requires the
  `Microsoft.Compute/UseStandardSecurityType` feature, which this subscription
  does not have. The Gen1 `server` image defaults to Standard.
- The OS disk is 64 GiB StandardSSD: the SDK, emulator and AVD need roughly
  15 GiB.
- The NSG admits SSH only from the operator prefix and denies everything else
  inbound; the runner needs no inbound access because it dials out to GitHub.

## Host configuration

`infra/provision-host.sh` is the single source of truth for the guest. It is
compiled into the VM as cloud-init `customData`, and it is safe to re-run on a
live host: swap, packages, the runner user, the SDK packages, the profile
script and the pre-created `dq-ci` AVD are all guarded.

`register-runner.sh` finishes the job once per VM, because a registration token
cannot be baked into the template (it expires in an hour and would land in the
deployment history):

```bash
TOKEN=$(gh api -X POST repos/daggerstuff/diploma-quest/actions/runners/registration-token --jq .token)
scp -i ~/.ssh/<key> deployment/android-runner/register-runner.sh <admin>@<ip>:/tmp/
ssh -i ~/.ssh/<key> <admin>@<ip> "sudo bash /tmp/register-runner.sh $TOKEN"
```

It is idempotent as well: it skips download and registration when they already
happened, and it always rewrites `.path` and the systemd environment.

What `provision-host.sh` installs:

- `openjdk-17-jdk-headless`, 2 GiB swap.
- Emulator runtime libraries: `libpulse0 libnss3 libx11-6 libxcomposite1 libxcursor1 libxi6 libxtst6 libglu1-mesa libasound2t64`. Without `libpulse0` the QEMU binary exits immediately and the job only reports that the emulator never booted.
- Android SDK at `/opt/android-sdk` with `platform-tools`, `platforms;android-36`,
  `build-tools;36.0.0`, `build-tools;35.0.0`, `emulator` and
  `system-images;android-35;google_apis;x86_64`. Build-tools 35 is not optional:
  the connected-test task resolves its `aapt` from 35.0.0, and the hosted image
  happens to ship it preinstalled.
- A dedicated `dq-android` user in the `kvm` group, running a self-hosted runner
  labelled `diploma-quest-android`.
- `ANDROID_HOME`/`JAVA_HOME` and the SDK `PATH` are set both in a systemd drop-in
  and in `/opt/dq-android-runner/.path`. The drop-in alone is not enough:
  `runsvc.sh` does `export PATH=$(cat .path)`, so a stale `.path` silently hides
  `avdmanager`, `emulator` and `adb` from every job.
- `kvm` group access only; the device stays `root:kvm 0660`, the runner account
  has no sudo at all, and only the admin account keeps the image default.
