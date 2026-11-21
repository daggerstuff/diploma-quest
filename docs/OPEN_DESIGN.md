# OpenDesign on this repo

OpenDesign (`nexu-io/open-design`) is the design-agent workspace used to mock up
screens in Diploma Quest's own visual language before they are built in the web
or Android clients. It is installed from source on this machine and bound to
this repository.

## What is installed where

| Piece | Location |
|---|---|
| Source checkout | `/home/chad/open-design` (git, `main`) |
| pnpm for the checkout | `/home/chad/.local/share/open-design/bin/pnpm` (corepack pin 10.33.2) |
| Daemon data | `/home/chad/.local/share/open-design/data` (`OD_DATA_DIR`) |
| Daemon + web UI | `http://127.0.0.1:7456` (loopback only, no API token) |
| Service | `open-design.service` (systemd user unit, enabled, linger on) |
| Logs | `/home/chad/.local/share/open-design/daemon.log` |
| Install script (clone, pnpm, daemon build) | `/home/chad/.local/share/open-design/install.sh` |
| CLI | `opendesign` (`/usr/bin/od` is coreutils, so the CLI gets its own name) |

The daemon serves the built Next.js export itself, so one process serves both
the API and the UI. It restarts on failure and starts at login.

## Commands

```sh
systemctl --user status open-design
systemctl --user restart open-design
systemctl --user stop open-design
curl -s http://127.0.0.1:7456/api/health

opendesign project list --json
opendesign design-systems list --json
opendesign mcp install <agent>            # claude | codex | opencode | copilot | cline
```

Updating the install: `cd /home/chad/open-design && git pull` (`git -C` alone never changes the shell's directory, and the `pnpm` commands below must run in the OpenDesign checkout), then
`/home/chad/.local/share/open-design/bin/pnpm install`,
`... pnpm --filter @open-design/daemon build`,
`... pnpm --filter @open-design/web build`, then restart the service.

## This repository's design system

`design/DESIGN.md` is the brand contract and `design/tokens.css` is its compiled
token bindings, both derived from the shipped clients (see the reference map at
the end of `DESIGN.md`). They are the source of truth for design work in this
repo; OpenDesign holds an imported, editable copy as `user:diploma-quest`.

After changing either file, re-import, republish, and rebind:

```sh
opendesign design-systems import-local /home/chad/diploma-quest/design --name "Diploma Quest"
opendesign design-systems list --json        # the new id is user:diploma-quest-N
cp /home/chad/diploma-quest/design/DESIGN.md ~/.local/share/open-design/data/design-systems/<slug>/DESIGN.md
curl -X PATCH http://127.0.0.1:7456/api/design-systems/user:<id> \
  -H 'content-type: application/json' -d '{"status":"published"}'
curl -X PATCH http://127.0.0.1:7456/api/projects/<project-id> \
  -H 'content-type: application/json' -d '{"designSystemId":"user:<id>"}'
```

The importer always creates a new slug and regenerates `DESIGN.md` from scanned
tokens, so copy the authored `design/DESIGN.md` over the generated one before
publishing, and rebind the project afterwards.

The repository is also registered as an OpenDesign project (folder import,
`baseDir` = this checkout, id in `opendesign project list --json`) bound to that
design system, which is what makes "refresh an existing codebase" and the MCP
file tools resolve to these files.

## Agent wiring

`opendesign mcp install` registered the stdio MCP server in the user config of
Claude Code, Codex, opencode, GitHub Copilot CLI and Cline, and `.mcp.json` at
the repo root carries the same entry at project scope for Claude Code. The
server is `/usr/bin/node /home/chad/open-design/apps/daemon/dist/cli.js mcp
--daemon-url http://127.0.0.1:7456` with `OD_DATA_DIR` set, so it survives
daemon restarts and never depends on the `od` name. `.mcp.json` pins this
machine's checkout path; re-run `claude mcp add --scope project` after moving
the install.

Tools it exposes: project listing and metadata, file read/search/list, artifact
creation and writing, project creation, skills and plugin listing, agent listing,
and run start/status/cancel.

## Boundaries

The service binds to loopback only and runs without an API token; do not expose
it on a LAN or public interface without setting `OD_API_TOKEN` and a reverse
proxy. OpenDesign projects under `OD_DATA_DIR` can hold screenshots and
prototype output: keep student records, evidence files, credentials and
personal data out of them, same as anywhere else in this repo.
