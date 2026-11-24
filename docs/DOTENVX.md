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
dotenvx run --strict -- \
  node -e 'if (!process.env.AMD_API_KEY) process.exit(1)'   # inject; exits 1 when the file cannot supply it
dotenvx get AMD_API_KEY                                  # one decrypted value, exit 1 when the name is absent
dotenvx set NEW_KEY <value>                              # adds one entry, writing ciphertext
dotenvx del NEW_KEY                                      # removes a stale entry
```

`node --env-file=.env` no longer works — it would load the ciphertext as if it were
values. Use `dotenvx run --` (or `-f path/to/.env` for a file outside the cwd). Both
`server` wrappers pass `--strict`, so a missing `.env.keys` or an undecryptable value
stops the process instead of starting the API on unset variables. `set` replaces
whatever the file already held under that name, so pass a value you mean to keep — never a
placeholder against a live credential.

`scripts/check-usci-connection.mjs` is not an environment probe. It prints its report as
JSON and exits 1, or 2 when the credential is rejected, whether or not the env injected —
so its status says nothing about `dotenvx run`. The `-e` check above answers it:
`AMD_API_KEY` is a name this file holds, and `--strict` fails the run instead of leaving it
unset. `dotenvx get --all` does not answer it — it merges the calling shell's environment,
so it exits 0 printing whatever the shell already had even when nothing decrypted.

Clear the shell before reading an exit code, and use the absolute binary: this box's
`~/.local/bin/env` is a profile snippet that shadows coreutils `env`, so `env -u NAME …`
returns 0 without running its command at all. `-i` starts from an empty environment and
covers both cases:

```bash
/usr/bin/env -i HOME="$HOME" PATH=/usr/local/bin:/usr/bin:/bin \
  dotenvx get --all --no-native --no-1password --no-bitwarden >/dev/null
```

Measured on `jerry`: exit 0 with `.env` and `.env.keys` in place, exit 1 with
`DECRYPTION_FAILED` on a copy of `.env` with no key file beside it. The same `-i` prefix
belongs on the `-e` check, for the same reason: an exported `AMD_API_KEY` passes it without
the file being read (0 with the file, 1 without it).

## Rules

- **Never commit `.env` or `.env.keys`.** The encryption protects a leaked file, not a
  leaked repository; the private key is the only thing that matters and it stays local.
- **`dotenvx decrypt` is for debugging only.** Re-encrypt with `dotenvx encrypt` in the
  same sitting, or the plaintext is left on disk.
- **Hosts do not share keys.** A new host runs `dotenvx encrypt` on its own plaintext
  file: that is the step that creates the pair and writes `.env.keys` beside it, and the
  run reports the key file it used (`encrypted .env (…) via .env.keys` on 2.38.2). If that
  line names anything else — `--with <public-key>` or an inherited `DOTENV_PRIVATE_KEY` —
  no `.env.keys` was written, and the host cannot decrypt its own file later. `-k/--key` is
  a different switch: it selects which variables to encrypt, leaves the key source alone,
  and still writes the key file. It keeps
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

All three boxes run the same CLI, installed globally with `npm install -g @dotenvx/dotenvx`,
which needs `sudo` when npm's prefix is root-owned. Version 2.38.2 everywhere.

| Host | Env file | Notes |
|------|----------|-------|
| `daphne` | `~/.env` | no repo checkout, so the home file is the store — it holds the 9Router gateway key. `~/.deepagents/.env` stays plaintext because that tool reads it directly |
| `hermes` | `~/diploma-quest/.env` | installed with `--prefix /usr/local`; npm's nvm prefix is off the non-interactive SSH `PATH` and would strand the binary on a node upgrade |
| `jerry` | `~/diploma-quest/.env` | the box this repo is checked out on and the one whose paths this page uses; `--prefix /usr/local` for the same reason, and the `server` scripts wrap the file |

Checking a host end to end:

```bash
ssh hermes 'cd ~/diploma-quest && /usr/bin/env -i HOME="$HOME" \
  PATH=/usr/local/bin:/usr/bin:/bin dotenvx get --all --no-native --no-1password \
  --no-bitwarden >/dev/null && echo ok'
```

## Backups

`~/.config/rclone/exclude_patterns.txt` on every host lists 100+ build/cache/history
patterns and excludes key material twice over: a bare `.env.keys` rule — rclone matches a
pattern without `/` against the leaf name at any depth, the home-directory key included —
and `**/.env.keys`. The twice-daily `home-backup.timer` copy therefore carries the
encrypted `.env` to `gdrive:pixelated-backups/<host>/` with the rest of `$HOME` but never
the private key.

Check it with the command the timer actually runs, at each level a host keeps its file.
`--filter-from` is not it: rclone rejects these patterns as malformed under filter syntax.

```bash
# daphne stores the file at home; a box with a checkout stores it in the repo
rclone lsf ~               --exclude-from ~/.config/rclone/exclude_patterns.txt --files-only --max-depth 1
rclone lsf ~/diploma-quest --exclude-from ~/.config/rclone/exclude_patterns.txt --files-only --max-depth 1
```

Each listing shows the encrypted `.env` where that host keeps it and never `.env.keys`. On
`jerry` the repo listing prints nine entries with `.env` among them and the home listing
prints the home files with no `.env` at all, which is why both levels are checked. A restore
puts the ciphertext back next to the key the host still holds, or re-encrypts a fresh
plaintext `.env`; either way no key material travels.

A backup outlives the key it was made with: a host that re-encrypted after the copy keeps
a `.env.keys` the old ciphertext does not match. After restoring, prove the pair before
trusting it:

```bash
/usr/bin/env -i HOME="$HOME" PATH=/usr/local/bin:/usr/bin:/bin \
  dotenvx get --all --no-native --no-1password --no-bitwarden >/dev/null
```

The empty environment is what makes that exit code mean the local pair: nothing is inherited
to answer for another key, and the provider flags refuse a secret store or a password
manager. Measured on a copy of the file with no `.env.keys` beside it: exit 1 with
`DECRYPTION_FAILED`. When it fails, write the plaintext from the source of truth and
run `dotenvx encrypt` again rather than hunting for a key that no longer exists.

The one deliberate exception is `daphne`: its backup script copies `~/.deepagents/.env`
and `~/.deepagents/.env.keys` to Drive explicitly, because that third-party tool reads
its file directly and needs both halves to survive a restore. Every other key stays off
Drive.
