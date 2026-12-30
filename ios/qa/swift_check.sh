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
err_file="$(mktemp)"
trap 'rm -f "$err_file"' EXIT
while IFS= read -r rel; do
  file="$root/$rel"
  if ! swiftc -parse "$file" >/dev/null 2>"$err_file"; then
    echo "PARSE FAIL: $file"
    cat "$err_file"
    fail=1
  fi
done < <(cd "$root" && find . -name '*.swift' -not -path './.*' -not -path '*/.build/*' | sed 's|^\./||' | sort)
if [ "$fail" -ne 0 ]; then exit 1; fi
echo "syntax OK: all Swift files parse"
# The model layer is type-checked with the service file it reads: Countdown.swift caches under
# ServerOrigin's canonical key, so checking either alone would let a rename pass this gate.
# DraftAutosave.swift carries the draft editor's dirty/snapshot rule (DIP-235) and stays
# Foundation-only so it type-checks here and in the tests.
swiftc -typecheck "$root/DiplomaQuest/Models/Models.swift" \
  "$root/DiplomaQuest/Models/ArcadeModels.swift" \
  "$root/DiplomaQuest/Models/ArcadeSynth.swift" \
  "$root/DiplomaQuest/Models/Countdown.swift" \
  "$root/DiplomaQuest/Models/FocusReceipt.swift" \
  "$root/DiplomaQuest/Models/Accessibility.swift" \
  "$root/DiplomaQuest/Models/DraftAutosave.swift" \
  "$root/DiplomaQuest/Models/PrivacyData.swift" \
  "$root/DiplomaQuest/Models/NotificationKinds.swift" \
  "$root/DiplomaQuest/Models/LaunchState.swift" \
  "$root/DiplomaQuest/Services/ServerOrigin.swift" \
  && echo "typecheck OK: model layer"
# The widget target compiles Models.swift too, with only ArcadeModels.swift, Countdown.swift and
# ServerOrigin.swift beside it. A type AppState names from an app-only file breaks that target
# and nothing above catches it, so the shared layer is type-checked on its own here.
swiftc -typecheck "$root/DiplomaQuest/Models/Models.swift" \
  "$root/DiplomaQuest/Models/ArcadeModels.swift" \
  "$root/DiplomaQuest/Models/Countdown.swift" \
  "$root/DiplomaQuest/Services/ServerOrigin.swift" \
  && echo "typecheck OK: widget shared layer"
swiftc -parse "$root/DiplomaQuestTests/CountdownPayloadTests.swift" \
  && echo "parse OK: countdown payload tests"
