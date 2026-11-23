import pathlib

p = pathlib.Path("/home/user/repo/android/app/src/main/java/com/diplomaquest/nativeapp/QuestViewModel.kt")
src = p.read_text()

old_decl = """                val previousMessage = companionMessage
                val previousMood = companionMood
                companionMessage = \"\""""
new_decl = """                companionMessage = \"\""""
if old_decl not in src:
    raise SystemExit("decl anchor missing")
src = src.replace(old_decl, new_decl, 1)

anchor = "        val generation = sessionGeneration\n"
added = ("        // Held at function scope so the error handler further down still sees them.\n"
         "        val previousMessage = companionMessage\n"
         "        val previousMood = companionMood\n")
if src.count(anchor) != 1:
    raise SystemExit("generation anchor count " + str(src.count(anchor)))
src = src.replace(anchor, added + anchor, 1)

p.write_text(src)
print("hoisted previousMessage/previousMood to function scope")
