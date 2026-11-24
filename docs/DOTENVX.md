# Secrets — dotenvx in the repo and on the agent hosts

dotenvx is how a Diploma Quest process learns a secret from a file. The repo `.env` is
encrypted in place, its private key sits next to it as `.env.keys`, and both stay out of
git. Production is deliberately untouched: `docker compose --env-file` cannot decrypt and
does not need to, so `/opt/dq/secrets/deployment.env` stays plaintext and root-only.

## What lives where

| Path | State | Read by |
|------|-------|---------|
| `.env` (repo root) | encrypted, `0600`, git-ignored | every local run and tooling script |
| `.env.keys` | `DOTENV_PRIVATE_KEY`, `0600`, git-ignored | this host only — never committed, never shared between hosts |
| `deployment/.env.example` | plaintext template, committed | a new deployment fills this in |
| `/opt/dq/secrets/deployment.env` | plaintext, root-only | production compose via `dq-ops.py` |

`.gitignore` covers both files through `**/.env` and `**/.env.*`, so a stray
`git add -A` cannot pick up the key material.

## Everyday commands

```bash
npm --prefix server run dev:env                          # API with the repo env injected
npm --prefix server run env:check                        # can this host decrypt? (exit code only)
dotenvx run -- node scripts/create-linear-tickets.mjs    # inject, then run any script
dotenvx get LINEAR_TEAM_KEY                              # one decrypted value
dotenvx set LINEAR_TEAM_KEY DIP                          # writes ciphertext, not plaintext
dotenvx del OLD_KEY                                      # removes a stale entry
```

`node --env-file=.env` no longer works — it would load the ciphertext as if it were
values. Use `dotenvx run --` (or `-f path/to/.env` for a file outside the cwd).

## Rules

- **Never commit `.env` or `.env.keys`.** The encryption protects a leaked file, not a
  leaked repository; the private key is the only thing that matters and it stays local.
- **`dotenvx decrypt` is for debugging only.** Re-encrypt with `dotenvx encrypt` in the
  same sitting, or the plaintext is left on disk.
- **Hosts do not share keys.** A new host runs `dotenvx keypair` (or simply
  `dotenvx encrypt` on its own file) and keeps its own `.env.keys`. Copying a keypair is
  only for restoring the same file to a replacement box, over a trusted channel.
- **Losing `.env.keys` loses the secrets.** `dotenvx keypair` re-issues a pair, it cannot
  recover one. Keep a copy in the password manager — the nightly rclone backup also
  carries it (see [Backups](#backups)).
- **Don't encrypt a file another tool reads directly.** `python-dotenv`, `node
  --env-file` and `docker compose --env-file` all expect plaintext; only encrypt files
  whose reader is `dotenvx run`.

## The three agent hosts

All four boxes run the same CLI, installed globally with `npm install -g @dotenvx/dotenvx`,
which needs `sudo` when npm's prefix is root-owned. Version 2.38.2 everywhere.

| Host | Env file | Notes |
|------|----------|-------|
| this box | `~/diploma-quest/.env` | encrypted in place; `server` scripts wrap it |
| `daphne` | `~/.env` | no repo checkout, so the home file is the store — it holds the 9Router gateway key. `~/.deepagents/.env` stays plaintext because that tool reads it directly |
| `hermes` | `~/diploma-quest/.env` | installed with `--prefix /usr/local`; npm's nvm prefix is off the non-interactive SSH `PATH` and would strand the binary on a node upgrade |
| `jerry` | `~/diploma-quest/.env` | installed with `--prefix /usr/local` for the same reason |

Checking a host end to end:

```bash
ssh hermes 'cd ~/diploma-quest && dotenvx get --all >/dev/null && echo ok'
```

## Backups

`~/.config/rclone/exclude_patterns.txt` on every host lists 105–117 build/cache/history
patterns and deliberately contains no `.env` rule, so the twice-daily
`home-backup.timer` mirror carries `.env` **and** `.env.keys` to
`gdrive:pixelated-backups/<host>/` along with the rest of `$HOME`. Restoring a host means
copying both files back from that folder and nothing else.

That makes the Google Drive account a holder of every private key. It is the same trust
level as the password-manager copy, and the reason the Drive folder must never be shared
or made public. `daphne`'s `~/.deepagents/.env` is plaintext (a third-party tool reads it
directly) and therefore lands on Drive in plaintext too.
