# Staging instance (prerequisite for DIP-250)

`docs/SECURITY_ASSESSMENT.md` says a tester needs an isolated instance before the
engagement. This is that instance: a second VM in the same project, the same compose
stack, no CI runners, and its own volume and backup target. Nothing here is running
yet; the steps are what an operator executes once.

## Why a separate VM and not a namespace on production

A tester will send hostile requests. Production holds the only learner record and runs
the deploy and Android runners; a compromised or wedged staging stack on that host
would take both with it. `PILOT_READINESS.md` already says a commercial pilot must not
reuse the production host for the same reason.

## Provision

```bash
# 1. The VM: small, its own boot disk, no nested virtualization needed.
gcloud compute instances create dq-staging \
  --project one-moon-505501-u3 --zone us-central1-a \
  --machine-type e2-small --boot-disk-size 40GB \
  --image-family ubuntu-2404-lts-amd64 --image-project ubuntu-os-cloud \
  --tags http-server,https-server

# 2. Docker only. Do NOT run deployment/gcp/provision-host.sh here: it provisions the
#    Android runner and ends by opening /dev/kvm and asserting the KVM API, which this
#    VM does not have (that is why the repo's own README records no /dev/kvm on its E2
#    host). Under `set -euo pipefail` that assertion aborts the script.
gcloud compute ssh dq-staging --project one-moon-505501-u3 --zone us-central1-a --command '
  sudo apt-get update -qq && sudo apt-get install -y -qq docker.io docker-compose-v2 &&
  sudo systemctl enable --now docker
'

# 3. The checkout, at the commit under test, in the layout compose expects.
gcloud compute ssh dq-staging --project one-moon-505501-u3 --zone us-central1-a --command '
  sudo mkdir -p /opt/dq/app /opt/dq/secrets /opt/dq/state &&
  sudo git clone https://github.com/daggerstuff/diploma-quest /opt/dq/app/repo &&
  sudo git -C /opt/dq/app/repo checkout <sha>
'

# 4. The environment file (0600). DQ_DOMAIN is a name you control (a temporary
#    <ip>.sslip.io works), DQ_SECURE_COOKIE=1, DQ_TRUST_PROXY=1, a generated
#    DQ_PROXY_SECRET and DQ_SETUP_TOKEN, and NO study key so the route answers 503
#    instead of spending money.
```

**The first start is not `dq-ops.py deploy`.** `do_deploy()` runs the pre-deploy backup
before Compose, and `dq-backup.sh` snapshots `/data/quest.sqlite` through
`docker exec deployment-api-1`, which does not exist on a fresh VM - so the first deploy
would abort with a backup failure. Bootstrap once by hand, then let the helper take over:

```bash
gcloud compute ssh dq-staging --project one-moon-505501-u3 --zone us-central1-a --command '
  cd /opt/dq/app/repo/deployment &&
  sudo docker compose --env-file /opt/dq/secrets/deployment.env up -d &&
  curl -fsS http://127.0.0.1:3000/api/bootstrap >/dev/null && echo stack-up
'
```

From then on the API container exists, so `dq-ops.py deploy <sha>` works normally - and
installing the helper (`install-operator-helper` through a deploy, or by hand from
`/opt/dq/app/repo/deployment/gcp/`) is what makes `status`, `health` and `rollback`
available. Seed it with synthetic rows only.

## Isolation checklist (all must be true before a tester connects)

- [ ] No GitHub Actions runner on the VM (`systemctl list-units 'actions.runner*'` is empty).
- [ ] Its own `quest-data` volume, and its own backup target or none at all.
- [ ] `DQ_SETUP_TOKEN` set, so setup cannot be claimed from the internet.
- [ ] Two synthetic accounts (one master, one player) with rotated passwords, and one
      synthetic evidence file; no real learner data, no real schedule text.
- [ ] `STUDY_API_KEY` empty, or a provider key with a hard spend cap.
- [ ] Cloudflare rate-limit and Bot Fight Mode rules apply to the staging hostname too,
      or the tester's bursts will be refused by the edge before they reach the API.
- [ ] A backup taken immediately before the test, so a destructive finding is cheap to undo.

## After the test

```bash
gcloud compute instances delete dq-staging --project one-moon-505501-u3 --zone us-central1-a
```

Delete the disk with the instance; the synthetic data has no other copy. If the
engagement needs a retest, provision again from these steps rather than keeping a
hostile-tested box alive between rounds.
