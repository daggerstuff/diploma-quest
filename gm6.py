import pathlib

p = pathlib.Path("/home/user/repo/android/app/src/main/java/com/diplomaquest/nativeapp/QuestViewModel.kt")
src = p.read_text()

old_clear = """                companionMessage = ""
                val reply ="""
new_clear = """                val previousMessage = companionMessage
                val previousMood = companionMood
                companionMessage = ""
                val reply ="""
if old_clear not in src:
    raise SystemExit("clear anchor missing")
src = src.replace(old_clear, new_clear, 1)

old_catch = """                companionError = e.message ?: "Ellie is resting right now"
                if (companionMessage.isBlank()) {
                    companionMessage = "Ready to quest together, Tay!"
                }"""
new_catch = """                companionError = e.message ?: "Ellie is resting right now"
                // A rejected question or a stream cut mid-answer must not eat the reply the
                // player was reading, and must not leave the half-painted one behind.
                companionMessage = previousMessage.ifBlank { "Ready to quest together, Tay!" }
                companionMood = previousMood"""
if old_catch not in src:
    raise SystemExit("catch anchor missing")
src = src.replace(old_catch, new_catch, 1)

p.write_text(src)
print("patched QuestViewModel: previous reply survives a failed turn")
