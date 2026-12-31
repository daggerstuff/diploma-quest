# Staging instance (prerequisite for DIP-250)

`docs/SECURITY_ASSESSMENT.md` says a tester needs an isolated instance before the
engagement. This is that instance.

**Staging is a run-only box.** It has no operator helper, no deploy path, no trusted
git store and no backup destination. That is deliberate: a deploy on staging would
reinstall `dq-backup.sh` from the verified commit (discarding any staging target
configured by hand) and push a synthetic archive into production's bucket or SSH
target, and the deploy path needs a deploy key and a known-hosts file that only
production has. A tester needs the app running, not a release pipeline. Updates during
the engagement are a `git checkout` plus `compose up`.

## Why a separate VM and not production

A tester will send hostile requests. Production holds the only learner record and runs
the deploy and Android runners; a compromised or wedged staging stack on that host would
take both with it.

## Provision

```bash
# 1. A production-shaped host so provision-host.sh's checks pass (it asserts /dev/kvm
#    and creates the dq-runner account), 8 GiB for the 3 GiB the stack allows, and no
#    service account or scopes - a compromised staging app must hold no production
#    identity.
gcloud compute instances create dq-staging \
  --project=one-moon-505501-u3 --zone=us-central1-a \
  --machine-type=n2-standard-2 --enable-nested-virtualization \
  --image-family=ubuntu-2604-lts-amd64 --image-project=ubuntu-os-cloud \
  --boot-disk-size=60GB --boot-disk-type=pd-balanced \
  --no-service-account --no-scopes \
  --tags=http-server,https-server --provisioning-model=STANDARD

# 2. Docker, the dq-runner/dq-android accounts and the KVM rule. This script does NOT
#    create /opt/dq/secrets, /opt/dq/bin or the operator units - those belong to
#    install-ops.sh, which staging deliberately does not run.
gcloud compute ssh dq-staging --project=one-moon-505501-u3 --zone=us-central1-a --command '
  sudo git clone https://github.com/daggerstuff/diploma-quest /opt/dq-src &&
  sudo bash /opt/dq-src/deployment/gcp/provision-host.sh &&
  sudo install -d -m 700 /opt/dq/secrets
'

# 3. The commit under test, in the layout the compose file expects.
gcloud compute ssh dq-staging --project=one-moon-505501-u3 --zone=us-central1-a --command '
  sudo install -d -m 755 /opt/dq/app &&
  sudo git clone https://github.com/daggerstuff/diploma-quest /opt/dq/app/repo &&
  sudo git -C /opt/dq/app/repo checkout <sha>
'

# 4. /opt/dq/secrets/deployment.env, 0600, starting from deployment/.env.example (the
#    same compose env contract as production), with DQ_DOMAIN (a name you control; a
#    throwaway <ip>.sslip.io works), generated DQ_PROXY_SECRET and DQ_SETUP_TOKEN, and
#    NO study key so the route answers 503 instead of spending money. DQ_SECURE_COOKIE
#    and DQ_TRUST_PROXY are fixed to 1 by compose. Leave DQ_LOCK_DOMAIN at its default:
#    lock.pixelthis.app is the Cloudflare Worker, not this VM. No backup variables:
#    staging has no backup target.
```

## Run it

```bash
gcloud compute ssh dq-staging --project=one-moon-505501-u3 --zone=us-central1-a --command '
  cd /opt/dq/app/repo/deployment &&
  sudo docker compose --env-file /opt/dq/secrets/deployment.env up -d &&
  curl -fsS http://127.0.0.1:3000/api/bootstrap >/dev/null && echo stack-up
'
```

To move to a new commit during the engagement, fetch it first, then **force-recreate** the
API: the source is bind-mounted, so Compose sees no configuration change and would leave
the old Node process running - and the tester would be attacking the previous code.

```bash
gcloud compute ssh dq-staging --project=one-moon-505501-u3 --zone=us-central1-a --command '
  sudo git -C /opt/dq/app/repo fetch origin &&
  sudo git -C /opt/dq/app/repo checkout <sha> &&
  cd /opt/dq/app/repo/deployment &&
  sudo docker compose --env-file /opt/dq/secrets/deployment.env up -d --force-recreate api
'
```

Nothing is backed up, because nothing on staging is worth keeping.

## Isolation checklist (all true before a tester connects)

- [ ] No GitHub Actions runner registered (`systemctl list-units 'actions.runner*'` empty).
- [ ] Its own `deployment_quest-data` volume (same compose stack: api + clamav + caddy); no backup target configured anywhere on the host.
- [ ] `DQ_SETUP_TOKEN` set, so setup cannot be claimed from the internet.
- [ ] Two synthetic accounts (one master, one player) with rotated passwords and one
      synthetic evidence file; no real learner data and no real schedule text.
- [ ] `STUDY_API_KEY` empty, or a provider key with a hard spend cap.
- [ ] Edge rules apply to the staging hostname too, or the tester's bursts are refused by
      Cloudflare before they reach the API.

## After the test

```bash
gcloud compute instances delete dq-staging --project one-moon-505501-u3 --zone us-central1-a
```

Delete the disk with the instance; the synthetic data has no other copy. For a retest,
provision again from these steps rather than keeping a hostile-tested box alive.

## Current staging instance (2026-12-31)

`dq-staging` is provisioned in `us-east1-b` (the `us-central1` external-IP quota was
full at 4/4; the global CPU quota was raised to 14 through Cloud Quotas) and runs commit
`d121d54c0e6655e56667a8d24acc762c7b5b0c71`. Its public origin is
`https://dq-staging.pixelthis.app`; the DNS record was created DNS-only for Caddy's
Let's Encrypt certificate and then proxied through Cloudflare so the edge rules apply.
The two synthetic accounts are stored only on the host at
`/opt/dq/secrets/staging-accounts.txt` (0600 root:root); the setup token, proxy secret,
and domain live in `/opt/dq/secrets/deployment.env` with no study key and no backup
target. The isolation checklist above was verified after seeding one synthetic
evidence row.
