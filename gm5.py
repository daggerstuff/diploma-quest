import pathlib

t = pathlib.Path("/home/user/repo/server/tests/companion-debrief.test.mjs")
src = t.read_text()

old_stub = "  const provider = await stubProvider('Chat answer');"
new_stub = "  // An empty completion forces the local fallback, which is what the mood assertions cover.\n  const provider = await stubProvider('');"
if old_stub not in src:
    raise SystemExit("stub anchor missing")
src = src.replace(old_stub, new_stub, 1)

old_empty = "  assert.equal((await req('POST', 'companion', {action: 'debrief'}, 'player')).status, 200);\n  const emptyPrompt = lastPrompt();"
new_empty = (
    "  const empty = await req('POST', 'companion', {action: 'debrief'}, 'player');\n"
    "  assert.equal(empty.status, 200);\n"
    "  assert.notEqual(empty.body.mood, 'celebrate', 'a debrief with no session behind it is not congratulated');\n"
    "  const emptyPrompt = lastPrompt();"
)
if old_empty not in src:
    raise SystemExit("empty anchor missing")
src = src.replace(old_empty, new_empty, 1)

old_stale = "  assert.equal((await req('POST', 'companion', {action: 'debrief'}, 'player')).status, 200);\n  const stalePrompt = lastPrompt();"
new_stale = (
    "  const stale = await req('POST', 'companion', {action: 'debrief'}, 'player');\n"
    "  assert.equal(stale.status, 200);\n"
    "  assert.notEqual(stale.body.mood, 'celebrate', 'yesterday\\'s session is not celebrated today');\n"
    "  const stalePrompt = lastPrompt();"
)
if old_stale not in src:
    raise SystemExit("stale anchor missing")
src = src.replace(old_stale, new_stale, 1)

old_today = "  assert.equal((await req('POST', 'companion', {action: 'debrief'}, 'player')).status, 200);\n  const todayPrompt = lastPrompt();"
new_today = (
    "  const fresh = await req('POST', 'companion', {action: 'debrief'}, 'player');\n"
    "  assert.equal(fresh.status, 200);\n"
    "  assert.equal(fresh.body.mood, 'celebrate', 'today\\'s session is celebrated by the fallback too');\n"
    "  const todayPrompt = lastPrompt();"
)
if old_today not in src:
    raise SystemExit("today anchor missing")
src = src.replace(old_today, new_today, 1)

t.write_text(src)
print("patched companion-debrief.test.mjs")
