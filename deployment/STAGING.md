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
# 1. The VM: same family as production, small, its own boot disk.
gcloud compute instances create dq-staging \
  --project one-moon-505501-u3 --zone us-central1-a \
  --machine-type e2-small --boot-disk-size 40GB \
  --image-family ubuntu-2404-lts-amd64 --image-project ubuntu-os-cloud \
  --tags http-server,https-server

# 2. Base host: the same script production uses, which installs Docker and the
#    operator helper's prerequisites.
gcloud compute ssh dq-staging --project one-moon-505501-u3 --zone us-central1-a \
  --command 'sudo bash -s' < deployment/gcp/provision-host.sh

# 3. Checkout and environment.
#    DQ_DOMAIN=staging.pixelthis.app (a DNS record you control, or a temporary
#    sslip.io name), DQ_SECURE_COOKIE=1, DQ_TRUST_PROXY=1,
#    DQ_PROXY_SECRET=<generated>, DQ_SETUP_TOKEN=<generated>.
#    No STUDY_API_KEY: the study route then answers 503 instead of spending money.
```

Then deploy the commit under test with the same allowlisted path production uses
(`dq-ops.py deploy <sha>`), and seed it with synthetic rows only.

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
