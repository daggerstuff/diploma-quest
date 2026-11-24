# Secrets — dotenvx in the repo and on the agent hosts

dotenvx is how a Diploma Quest process learns a secret from a file. The repo `.env` is
encrypted in place, its private key sits next to it as `.env.keys`, and both stay out of
git. Production is deliberately untouched: `docker compose --env-file` cannot decrypt and
does not need to, so `/opt/dq/secrets/deployment.env` stays plaintext and root-only.

## What lives where

| Path | State | Read by |
|------|-------|---------|
| `.env` (repo root) | encrypted, `0600`, git-ignored | every local run and tooling script |
| `.env.keys` | `DOTENV_PRIVATE_KEY`, `0600`, git-ignored | this host only — never committed, never shared, never backed up |
| `deployment/.env.example` | plaintext template, committed | a new deployment fills this in |
| `/opt/dq/secrets/deployment.env` | plaintext, root-only | production compose via `dq-ops.py` |

`.gitignore` covers both files through `**/.env` and `**/.env.*`, so a stray
`git add -A` cannot pick up the key material.

## Everyday commands

```bash
npm --prefix server run dev:env                          # API with the repo env injected
npm --prefix server run env:check                        # can this host decrypt? (exit code only)
dotenvx run --strict -- node -e 'if (!process.env.LINEAR_API_KEY) process.exit(1)'   # inject, exit 0 when set
dotenvx get LINEAR_API_KEY                               # one decrypted value
dotenvx set LINEAR_API_KEY DIP                           # writes ciphertext, not plaintext
dotenvx del OLD_KEY                                      # removes a stale entry
```

`node --env-file=.env` no longer works — it would load the ciphertext as if it were
values. Use `dotenvx run --` (or `-f path/to/.env` for a file outside the cwd). Both
`server` wrappers pass `--strict`, so a missing `.env.keys` or an undecryptable value
stops the process instead of starting the API on unset variables.

`scripts/check-usci-connection.mjs` is not an environment probe. It prints its report as
JSON and exits 1, or 2 when the credential is rejected, whether or not the env injected —
so its status says nothing about `dotenvx run`. Use the `-e` check above, or
`dotenvx get --all >/dev/null`, to decide whether injection worked. The variable names
here are the ones the hosts actually store; a name the file does not define fails the
`-e` check the same way an unset env does.

## Rules

- **Never commit `.env` or `.env.keys`.** The encryption protects a leaked file, not a
  leaked repository; the private key is the only thing that matters and it stays local.
- **`dotenvx decrypt` is for debugging only.** Re-encrypt with `dotenvx encrypt` in the
  same sitting, or the plaintext is left on disk.
- **Hosts do not share keys.** A new host runs `dotenvx encrypt` on its own plaintext
  file: that is the step that creates the pair and writes `.env.keys` beside it, and the
  run reports the key file it used (`encrypted .env (…) via .env.keys` on 2.38.2). If that
  line names anything else — a `--key` argument or an inherited `DOTENV_PRIVATE_KEY` — no
  `.env.keys` was written, and the host cannot decrypt its own file later. It keeps
  its own `.env.keys`, because `dotenvx keypair` only prints key material that already
  exists — it creates nothing. Copying a keypair is only for restoring the same file to a
  replacement box, over a trusted channel.
- **Losing `.env.keys` loses the secrets.** `dotenvx keypair` re-prints the pair stored
  in that file; it cannot recover a deleted one. Recovery is to write a plaintext `.env`
  from the source of truth and run `dotenvx encrypt` again on the host that needs it —
  the ciphertext on its own is unrecoverable, and the key is deliberately not backed up
  (see [Backups](#backups)).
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

`~/.config/rclone/exclude_patterns.txt` on every host lists 100+ build/cache/history
patterns and excludes key material twice over: a bare `.env.keys` rule — rclone matches a
pattern without `/` against the leaf name at any depth, the home-directory key included —
and `**/.env.keys`. The twice-daily `home-backup.timer` copy therefore carries the
encrypted `.env` to `gdrive:pixelated-backups/<host>/` with the rest of `$HOME` but never
the private key.

Check it with the command the timer actually runs. `--filter-from` is not it: rclone
rejects these patterns as malformed under filter syntax.

```bash
rclone lsf ~ --exclude-from ~/.config/rclone/exclude_patterns.txt --files-only --max-depth 1
```

`.env` is listed and `.env.keys` is not. A restore puts the ciphertext back next to the key
the host still holds, or re-encrypts a fresh plaintext `.env`; either way no key material
travels.

A backup outlives the key it was made with: a host that re-encrypted after the copy keeps
a `.env.keys` the old ciphertext does not match. After restoring, prove the pair before
trusting it — `dotenvx get --all >/dev/null` exits 0 only if the restored file decrypted —
and when it fails, write the plaintext from the source of truth and run `dotenvx encrypt`
again rather than hunting for a key that no longer exists.

The one deliberate exception is `daphne`: its backup script copies `~/.deepagents/.env`
and `~/.deepagents/.env.keys` to Drive explicitly, because that third-party tool reads
its file directly and needs both halves to survive a restore. Every other key stays off
Drive.
