#!/usr/bin/env bash
# Syntax-check every Swift source file, then type-check the Foundation-only model layer.
# Full compilation requires Xcode (SwiftUI is Apple-only); this catches syntax errors,
# unbalanced edits and Foundation-layer type breaks anywhere Swift is installed, Linux included.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if ! command -v swiftc >/dev/null 2>&1; then
  echo "swiftc not found on PATH; install a Swift toolchain (swift.org) first." >&2
  exit 2
fi
fail=0
while IFS= read -r file; do
  if ! swiftc -parse "$file" >/dev/null 2>/tmp/dq-swift-parse-err; then
    echo "PARSE FAIL: $file"
    cat /tmp/dq-swift-parse-err
    fail=1
  fi
done < <(find "$root" -name '*.swift' -not -path '*/.*' | sort)
if [ "$fail" -ne 0 ]; then exit 1; fi
echo "syntax OK: all Swift files parse"
swiftc -typecheck "$root/DiplomaQuest/Models/Models.swift" && echo "typecheck OK: Models.swift"
