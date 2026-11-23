import pathlib

m = pathlib.Path("/home/user/repo/android/app/src/main/java/com/diplomaquest/nativeapp/QuestViewModel.kt")
s = m.read_text()
s = s.replace(
    "                val previousMessage = companionMessage\n                val previousMood = companionMood\n",
    "",
    1,
)
if "val previousMessage = companionMessage\n        val previousMood = companionMood\n        val generation" not in s:
    s = s.replace(
        "        val generation = sessionGeneration\n",
        "        val previousMessage = companionMessage\n"
        "        val previousMood = companionMood\n"
        "        val generation = sessionGeneration\n",
        1,
    )
m.write_text(s)
print("previousMessage sites:", s.count("previousMessage"), "previousMood:", s.count("previousMood"))

sv = pathlib.Path("/home/user/repo/server/server.mjs")
t = sv.read_text()
old = "  const mood=isDebrief&&latestFocus?'celebrate':determineEllieMood(answer);"
new = "  const mood=isDebrief?(latestFocus?'celebrate':'guide'):determineEllieMood(answer);"
if old not in t:
    raise SystemExit("mood anchor missing")
sv.write_text(t.replace(old, new, 1))
print("server mood patched")
