#!/usr/bin/env python3
"""Fail unless every release label has at least one online self-hosted runner."""

import json
import sys

REQUIRED = {"diploma-quest-deploy", "diploma-quest-android"}


def main():
    if len(sys.argv) > 1:
        with open(sys.argv[1], encoding="utf-8") as handle:
            data = json.load(handle)
    else:
        data = json.load(sys.stdin)

    online = {}
    for runner in data.get("runners", []):
        labels = {label.get("name") for label in runner.get("labels", [])}
        for label in REQUIRED & labels:
            if runner.get("status") == "online":
                online.setdefault(label, []).append(runner.get("name"))

    for label in sorted(REQUIRED):
        names = ", ".join(online.get(label, []))
        print(f"{label}: {names or 'no online runner'}")

    missing = sorted(REQUIRED - online.keys())
    if missing:
        print(f"::error::no online runner for: {', '.join(missing)}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
