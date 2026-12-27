"""Cross-client world-map parity check.

Each client renders the curriculum map with its own hardcoded grouping logic:

  - web    (server/public/app.js)                     explicit code lists per world
  - server (server/worlds.mjs)                        explicit code lists per world
  - Android (Worlds.kt)                               prefix/set rules (indexOf)
  - iOS    (Models.swift)                             per-world contains() rules

This script parses all four implementations, assigns every course in
curriculum.json to a world in each client, and fails if any course lands in
a different world (or nowhere) in any client. Run from repo root.
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
failures = []


def web_worlds(text):
    """Parse `const groups=[...]` explicit code lists, preserving order."""
    m = re.search(r'const groups\s*=\s*\[(.*?)\];', text, re.DOTALL)
    if not m:
        failures.append('web: cannot locate groups array')
        return []
    groups = []
    for gm in re.finditer(r"\{name:'([^']+)'[^}]*?codes:\[([^\]]*)\]", m.group(1)):
        codes = re.findall(r"'([^']+)'", gm.group(2))
        groups.append(codes)
    return groups

def server_worlds(text):
    """Parse server/worlds.mjs WORLDS table: explicit code lists per world, in order."""
    m = re.search(r'export const WORLDS\s*=\s*\[(.*?)\n\];', text, re.DOTALL)
    if not m:
        failures.append('server: cannot locate WORLDS array')
        return []
    groups = []
    for gm in re.finditer(r"name:'([^']+)'[^}]*?codes:\[([^\]]*)\]", m.group(1)):
        codes = re.findall(r"'([^']+)'", gm.group(2))
        groups.append(codes)
    return groups

def kotlin_worlds(text):
    """Parse Worlds.kt: set definitions, indexOf when-branches, wildcard fallback."""
    wildcard_match = re.search(r'const val WILDCARD\s*=\s*(\d+)', text)
    if wildcard_match is None:
        raise SystemExit('Worlds.kt: cannot locate WILDCARD constant')
    wildcard = int(wildcard_match.group(1))
    sets = {name: re.findall(r'"([^"]+)"', body)
            for name, body in re.findall(r'private val (\w+)\s*=\s*setOf\(([^)]*)\)', text)}
    # Each branch: conditions joined by ||, then -> index (or WILDCARD).
    when_match = re.search(r'when\s*\{(.*?)\}', text, re.DOTALL)
    if when_match is None:
        raise SystemExit('Worlds.kt: cannot locate world assignment branches')
    when_body = when_match.group(1)
    rules = []  # (list of conditions, world_index)
    for line in when_body.splitlines():
        m = re.match(r'\s*(.*?)->\s*(\w+)', line)
        if not m:
            continue
        cond, target = m.groups()
        idx = wildcard if target == 'WILDCARD' else int(target)
        rules.append((cond, idx))
    def name_of(cond):
        named = re.findall(r'in (\w+)', cond)
        prefixes = re.findall(r'startsWith\("([^"]+)"\)', cond)
        return named, prefixes
    def world_of(cid):
        for cond, idx in rules:
            if 'else' in cond:
                return idx
            named, prefixes = name_of(cond)
            if any(cid in sets[n] for n in named):
                return idx
            if any(cid.startswith(p) for p in prefixes):
                return idx
        return wildcard
    return world_of

def swift_worlds(text):
    """Parse World.all order and contains(_:) switch. Returns index-of-world per course."""
    ids = re.findall(r'\.init\(id:\s*"([^"]+)"', text)
    contains_match = re.search(r'func contains\(_ course: Course\) -> Bool \{(.*?)\n    \}', text, re.DOTALL)
    if contains_match is None:
        raise SystemExit('Models.swift: cannot locate contains(_:) implementation')
    contains = contains_match.group(1)
    cases = re.findall(r'case "(\w+)": return (.+?)\n', contains)
    default_match = re.search(r'default: return (.+)', contains)
    if default_match is None:
        raise SystemExit('Models.swift: cannot locate default world assignment')
    default = default_match.group(1)
    rules = []
    for name, expr in cases:
        idx = ids.index(name)
        conds = expr.split('||')
        parsed = []
        for c in conds:
            c = c.strip()
            m_set = re.search(r'\[([^\]]*)\]\.contains\(course\.id\)', c)
            if m_set:
                parsed.append(('set', re.findall(r'"([^"]+)"', m_set.group(1))))
                continue
            m_pre = re.search(r'course\.id\.hasPrefix\("([^"]+)"\)', c)
            if m_pre:
                parsed.append(('prefix', [m_pre.group(1)]))
                continue
            m_eq = re.search(r'course\.id == "([^"]+)"', c)
            if m_eq:
                parsed.append(('eq', [m_eq.group(1)]))
                continue
            raise SystemExit(f'unparseable condition in Models.swift: {c}')
        rules.append((idx, parsed))
    d = re.search(r'course\.id == "([^"]+)"', default)
    default_ids = [d.group(1)] if d else []
    def world_of(cid):
        for idx, conds in rules:
            for kind, vals in conds:
                if kind == 'set' and cid in vals:
                    return idx
                if kind == 'prefix' and any(cid.startswith(v) for v in vals):
                    return idx
                if kind == 'eq' and cid in vals:
                    return idx
        return ids.index('wildcard') if cid in default_ids else None
    return world_of

def literal_hits(groups, cid, code):
    """Return the indices of every group matching this course's id or code."""
    return [i for i, codes in enumerate(groups) if cid in codes or (code and code in codes)]

def main():
    curriculum = json.loads((ROOT / 'server/curriculum.json').read_text())
    courses = [(c['id'], c.get('code')) for c in curriculum]
    web_groups = web_worlds((ROOT / 'server/public/app.js').read_text())
    server_groups = server_worlds((ROOT / 'server/worlds.mjs').read_text())
    android = kotlin_worlds((ROOT / 'android/app/src/main/java/com/diplomaquest/nativeapp/Worlds.kt').read_text())
    ios = swift_worlds((ROOT / 'ios/DiplomaQuest/Models/Models.swift').read_text())

    for cid, code in courses:
        web_hits = literal_hits(web_groups, cid, code)
        if len(web_hits) != 1:
            failures.append(f'web: {cid} matches {len(web_hits)} worlds {web_hits}')
        server_hits = literal_hits(server_groups, cid, code)
        if len(server_hits) != 1:
            failures.append(f'server: {cid} matches {len(server_hits)} worlds {server_hits}')
        assignments = {'web': web_hits[0] if len(web_hits) == 1 else None,
                       'server': server_hits[0] if len(server_hits) == 1 else None,
                       'android': android(cid),
                       'ios': ios(cid)}
        present = {k: v for k, v in assignments.items() if v is not None}
        if len(present) != 4:
            missing = [k for k, v in assignments.items() if v is None]
            failures.append(f'{cid}: no world in {missing}')
        elif len(set(present.values())) != 1:
            failures.append(f'{cid}: world mismatch {assignments}')

    if failures:
        print('World map inconsistency found:')
        for f in failures:
            print(' -', f)
        return 1
    print(f'World map parity OK across web, server, Android and iOS for {len(courses)} courses')
    return 0

if __name__ == '__main__':
    sys.exit(main())
