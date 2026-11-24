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
/usr/bin/env -i HOME="$HOME" PATH=/usr/local/bin:/usr/bin:/bin \
  dotenvx run --strict -f .env -- \
  node -e 'if (!process.env.AMD_API_KEY) process.exit(1)'   # injects .env; exits 1 when it cannot supply the name
dotenvx get -f .env AMD_API_KEY                          # one decrypted value; exit 1 when the name is absent and nothing else answers for it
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
unset. `dotenvx get --all` does not answer it either: it names no variable, so a file that
decrypts without `AMD_API_KEY` still exits 0 (measured: that file printed
`{"OTHER_KEY":"1"}` and status 0), and it merges the caller's environment — the JSON it
printed for the repository file carried `HOME` and `PATH`, which that file does not define —
so it can exit 0 on values the shell already had. It is a decryption probe and nothing more.

Clear the shell before reading an exit code, and use the absolute binary: this box's
`~/.local/bin/env` is a profile snippet that shadows coreutils `env`, so `env -u NAME …`
returns 0 without running its command at all. `-i` starts from an empty environment and
covers both cases:

```bash
/usr/bin/env -i HOME="$HOME" PATH=/usr/local/bin:/usr/bin:/bin \
  dotenvx get -f .env --all --no-native --no-1password --no-bitwarden >/dev/null
```

Measured on `jerry`: exit 0 with `.env` and `.env.keys` in place, exit 1 with
`DECRYPTION_FAILED` on a copy of `.env` with no key file beside it. That answer covers
decryption only — `--all` requires no particular name, so it stays 0 for a file that
decrypts without `AMD_API_KEY`. The `-e` probe is the one that proves a name: in the same
empty environment it exits 1 for a name the file does not hold (measured both ways).

`-f .env` matters for the same reason `-i` does, from the other side: it makes the command
name the file it reads. Run without it from a directory that has no `.env`, the probe above
exits 1 with `MISSING_ENV_FILE` (measured from `$HOME` on `jerry`), and setting
`DOTENV_FILE` does not change that; with `-f` pointing at a file elsewhere it reads exactly
that file — `env -i … dotenvx get -f /tmp/other.env AMD_API_KEY` printed the value that file
held and exited 0. Keep both switches on every check whose exit code or value you intend to
believe: `-i` keeps the calling shell out, `-f` says which file is in.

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
| `daphne` | `~/.env` | no repo checkout, so the home file is the store — it holds the 9Router gateway key as `NINE_ROUTER_API_KEY`. `~/.deepagents/.env` stays plaintext because that tool reads it directly |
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
prints the home files with no `.env` at all, which is why both levels are checked. Neither
listing depends on which directory it starts from, because no pattern is root-anchored: of
the 119 lines in `exclude_patterns.txt`, `grep -c '^/' ~/.config/rclone/exclude_patterns.txt`
prints 0, so every rule matches a leaf name or a depth-free relative path and both roots
apply it the same way. A pattern that started with `/` would make the two roots mean
different things, so that count is the check to run whenever a pattern is added.

A restore puts the ciphertext back next to the key the host still holds, or re-encrypts a
fresh plaintext `.env`; either way no key material travels.

A backup outlives the key it was made with: a host that re-encrypted after the copy keeps
a `.env.keys` the old ciphertext does not match. After restoring, prove the pair before
trusting it — against the restored file, named explicitly, because from `$HOME` the check
resolves `~/.env` and a host that keeps its file in the checkout fails on the wrong one:

```bash
# jerry and hermes: the repo's pair
/usr/bin/env -i HOME="$HOME" PATH=/usr/local/bin:/usr/bin:/bin \
  dotenvx run --strict -f "$HOME/diploma-quest/.env" -- \
  node -e 'if (!process.env.AMD_API_KEY) process.exit(1)'

# daphne: the gateway key, in the file at home
ssh daphne '/usr/bin/env -i HOME="$HOME" PATH=/usr/local/bin:/usr/bin:/bin \
  dotenvx run --strict -f "$HOME/.env" -- \
  node -e "if (!process.env.NINE_ROUTER_API_KEY) process.exit(1)"'
```

The name in the `-e` check has to be one the restored file holds, or a healthy pair fails.
`hermes` and `jerry` carry the repo's file and check `AMD_API_KEY`. `daphne`'s file supplies
`NINE_ROUTER_API_KEY` beside its own `DOTENV_PUBLIC_KEY`, and naming the path is what reads
those names back under `env -i`: `$HOME/.env` is daphne's file, so the same command on `jerry`
or `hermes` has to name `$HOME/diploma-quest/.env` and prints `AMD_API_KEY` instead.

```bash
# daphne: the gateway key, in the file at home
/usr/bin/env -i HOME="$HOME" PATH=/usr/local/bin:/usr/bin:/bin \
  dotenvx run -f "$HOME/.env" -- \
  node -e 'console.log(Object.keys(process.env).sort().join(","))'
```

The empty
environment is what makes that exit code mean the local pair: nothing is inherited to answer
for another key, and `--strict` refuses a file that cannot supply the name. A value the
shell already exports is enough to pass it otherwise — measured with an empty `-f` target,
exit 0 while `AMD_API_KEY` was exported and exit 1 under `env -i`. Measured on `jerry`: exit
0 against `~/diploma-quest/.env`; the same command from `$HOME` without `-f` exits 1 with
`MISSING_ENV_FILE`; and a copy of `.env` with no `.env.keys` beside it exits 1 with
`DECRYPTION_FAILED` and prints no value. When it fails, write the plaintext from the source of
truth and run `dotenvx encrypt` again rather than hunting for a key that no longer exists.

The one deliberate exception is `daphne`: its backup script copies `~/.deepagents/.env`
and `~/.deepagents/.env.keys` to Drive explicitly, because that third-party tool reads
its file directly and needs both halves to survive a restore. Every other key stays off
Drive.