# Staging instance (prerequisite for DIP-250)

`docs/SECURITY_ASSESSMENT.md` says a tester needs an isolated instance before the
engagement. This is that instance. It is deliberately a **copy of the production host
shape**, because the operator tooling assumes that shape: `provision-host.sh` creates the
`dq-runner` account the deploy chowns to, asserts `/dev/kvm`, and installs the units the
helper expects. A "smaller" VM that skips those steps cannot run `dq-ops.py deploy` at
all - the first attempt aborts in `restore_repo_owner()` or in the pre-deploy backup.

Nothing here is running yet. These are the steps an operator executes once, in order.

## Why a separate VM and not production

A tester will send hostile requests. Production holds the only learner record and runs
the deploy and Android runners; a compromised or wedged staging stack on that host would
take both with it. `PILOT_READINESS.md` says the same for a commercial pilot.

## Provision

```bash
# 1. A production-shaped VM: nested virtualization (so provision-host.sh's /dev/kvm
#    check passes), 8 GiB for the 3 GiB the compose stack can take, and NO service
#    account or scopes - a compromised staging app must not inherit production's
#    identity.
gcloud compute instances create dq-staging \
  --project=one-moon-505501-u3 --zone=us-central1-a \
  --machine-type=n2-standard-2 --enable-nested-virtualization \
  --image-family=ubuntu-2404-lts-amd64 --image-project=ubuntu-os-cloud \
  --boot-disk-size=60GB --boot-disk-type=pd-balanced \
  --no-service-account --no-scopes \
  --tags=http-server,https-server --provisioning-model=STANDARD

# 2. The same host playbook production uses: Docker, the dq-runner and dq-android
#    accounts, the directory layout and the KVM rule.
gcloud compute ssh dq-staging --project=one-moon-505501-u3 --zone=us-central1-a --command '
  sudo git clone https://github.com/daggerstuff/diploma-quest /opt/dq-src &&
  sudo bash /opt/dq-src/deployment/gcp/provision-host.sh
'

# 3. The environment file at /opt/dq/secrets/deployment.env, 0600, with:
#    DQ_DOMAIN (a name you control; <ip>.sslip.io works for a throwaway),
#    DQ_SECURE_COOKIE=1, DQ_TRUST_PROXY=1, generated DQ_PROXY_SECRET and
#    DQ_SETUP_TOKEN, and NO study key so the route answers 503 instead of spending.
```

## First start, and why it is not `dq-ops.py deploy`

`do_deploy()` runs the pre-deploy backup **before** Compose, and `dq-backup.sh`
snapshots `/data/quest.sqlite` through `docker exec deployment-api-1` - a container that
does not exist on a fresh VM. So the first start is the compose file itself:

```bash
gcloud compute ssh dq-staging --project=one-moon-505501-u3 --zone=us-central1-a --command '
  sudo mkdir -p /opt/dq/app && sudo git clone https://github.com/daggerstuff/diploma-quest /opt/dq/app/repo &&
  sudo git -C /opt/dq/app/repo checkout <sha> &&
  cd /opt/dq/app/repo/deployment &&
  sudo docker compose --env-file /opt/dq/secrets/deployment.env up -d &&
  curl -fsS http://127.0.0.1:3000/api/bootstrap >/dev/null && echo stack-up
'
```

**Before the first `dq-ops.py deploy`, configure both backup targets** (`/opt/dq/backup-r2.env`
plus the SSH key and target in `dq-backup.sh`). A deploy runs the backup and aborts when
it fails, so a staging host with no backup destination cannot deploy again - which is the
right fail-closed behaviour, and the reason this step comes before the first helper use.

The helper itself is installed by `deploy` (`install_operator_helper()`), not by an
`install-helper` operation; until then, run it from the checkout:
`sudo -n /usr/bin/python3 /opt/dq/app/repo/deployment/gcp/dq-ops.py deploy <sha>`.

## Isolation checklist (all true before a tester connects)

- [ ] No GitHub Actions runner registered (`systemctl list-units 'actions.runner*'` empty).
- [ ] Its own `quest-data` volume; backup targets point at a staging-only path or bucket.
- [ ] `DQ_SETUP_TOKEN` set, so setup cannot be claimed from the internet.
- [ ] Two synthetic accounts (one master, one player) with rotated passwords and one
      synthetic evidence file; no real learner data and no real schedule text.
- [ ] `STUDY_API_KEY` empty, or a provider key with a hard spend cap.
- [ ] Edge rules apply to the staging hostname too, or the tester's bursts are refused by
      Cloudflare before they reach the API.
- [ ] A backup taken immediately before the test, so a destructive finding is cheap to undo.

## After the test

```bash
gcloud compute instances delete dq-staging --project one-moon-505501-u3 --zone us-central1-a
```

Delete the disk with the instance; the synthetic data has no other copy. For a retest,
provision again from these steps rather than keeping a hostile-tested box alive.
