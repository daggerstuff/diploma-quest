"""Source consistency gate. Not a replacement for Gradle compilation or device tests."""
from dataclasses import dataclass
from pathlib import Path
import re
import struct

_DECL_BOUNDARY_RE = re.compile(
    r'^(?:@[A-Za-z_]\w*(?:\([^)]*\))?\s+)*'
    r'(?:(?:private|internal|protected|public|override|open|abstract|final|'
    r'inline|noinline|crossinline|suspend|operator|infix|tailrec|external|'
    r'expect|actual|const|lateinit|companion|data|sealed|enum|inner|value|annotation)\s+)*'
    r'(?:fun|val|var|class|interface|object|typealias|init|constructor)\b'
)
_FUN_KEYWORD_RE = re.compile(r'\bfun\s+')
_IDENT_RE = re.compile(r'\b([A-Za-z_]\w*)')
_TEST_RE = re.compile(
    r'@Test(?:\([^)]*\))?\s+(?:(?:private|internal|public|open|suspend|final|override)\s+)*fun\s+(\w+)\s*\('
)
# `get` and `set` are soft keywords: valid identifiers outside a property accessor, so they are
# calls here and `_is_accessor` decides whether one is an accessor declaration instead.
_KOTLIN_KEYWORDS = frozenset({
    'if', 'else', 'for', 'while', 'when', 'try', 'catch', 'finally', 'do',
    'return', 'throw', 'class', 'object', 'interface', 'fun', 'val', 'var',
    'init', 'constructor',
})
_DECL_PREFIX_KEYWORDS = frozenset({'fun', 'class', 'interface', 'object', 'enum', 'annotation'})

# Type parameters, bound positional types, bound named (name, type) pairs, trailing-lambda type,
# vararg presence: the identity of the parameters a call was bound to.
SignatureKey = tuple[str, tuple[str, ...], tuple[tuple[str, str], ...], str, bool]
# The same identity without the vararg flag, for comparing fixed-arity and vararg candidates.
Specificity = tuple[str, tuple[str, ...], tuple[tuple[str, str], ...], str]


@dataclass(frozen=True)
class ParamSpec:
    name: str
    type_name: str
    has_default: bool = False
    is_vararg: bool = False

    @property
    def is_required(self) -> bool:
        return not self.has_default and not self.is_vararg


@dataclass(frozen=True)
class Arg:
    """One call argument, kept in source order so binding can follow Kotlin's rules."""

    name: str = ''
    spread: bool = False


@dataclass(frozen=True)
class CallSite:
    name: str
    args: tuple[Arg, ...] = ()
    has_trailing_lambda: bool = False
    type_arg_count: int | None = None
    # The expression before the dot of a qualified call; '' when the call is unqualified.
    receiver: str = ''


@dataclass(frozen=True)
class FunctionDecl:
    params: tuple[ParamSpec, ...]
    body: str
    is_test: bool = False
    # The declared bounds in one canonical form (inline `<T : X>` and `where T : X` become the
    # same text), so two `<T>` overloads with different bounds are never treated as the same
    # signature while equivalent spellings still are.
    type_params: str = ''
    type_param_count: int = 0

    @property
    def min_args(self) -> int:
        return sum(1 for param in self.params if param.is_required)

    @property
    def max_args(self) -> int | None:
        if any(param.is_vararg for param in self.params):
            return None
        return len(self.params)

    @property
    def param_names(self) -> tuple[str, ...]:
        return tuple(param.name for param in self.params)

    def bind(self, call: CallSite) -> tuple[SignatureKey, int] | None:
        """Bind arguments in source order, returning the signature key and omitted-default count."""
        bound: set[int] = set()
        pos_types: list[str] = []
        named_pairs: list[tuple[str, str]] = []
        name_to_idx = {param.name: idx for idx, param in enumerate(self.params) if param.name}
        vararg_idx = next((idx for idx, param in enumerate(self.params) if param.is_vararg), None)
        next_pos = 0
        positional_allowed = True
        for arg in call.args:
            if arg.name:
                idx = name_to_idx.get(arg.name)
                if idx is None or idx in bound:
                    return None
                if arg.spread and not self.params[idx].is_vararg:
                    # `name = *array` can only spread into a vararg parameter.
                    return None
                # Kotlin accepts a positional argument after a named one only when every named
                # argument so far sat at its declared position; one that skipped parameters ends
                # positional arguments for the rest of the call, and a later in-order name does
                # not reopen them.
                positional_allowed = positional_allowed and idx == next_pos
                next_pos = idx + 1
                bound.add(idx)
                named_pairs.append((arg.name, self.params[idx].type_name))
                continue
            if not positional_allowed:
                return None
            if arg.spread:
                # A spread argument can only feed a vararg parameter, and anything positional
                # after it lands in that same vararg rather than the parameter after it. Kotlin
                # never lets a positional argument skip a parameter, defaulted or not, so the
                # vararg is only reachable once every parameter before it is bound.
                if vararg_idx is None or any(idx not in bound for idx in range(vararg_idx)):
                    return None
                bound.add(vararg_idx)
                pos_types.append(f'vararg:{self.params[vararg_idx].type_name}')
                next_pos = vararg_idx
                continue
            idx = next_pos
            while idx < len(self.params) and idx in bound and idx != vararg_idx:
                idx += 1
            if idx >= len(self.params):
                return None
            param = self.params[idx]
            bound.add(idx)
            if param.is_vararg:
                pos_types.append(f'vararg:{param.type_name}')
                next_pos = idx
            else:
                pos_types.append(param.type_name)
                next_pos = idx + 1

        if call.has_trailing_lambda:
            if not self.params:
                return None
            last_idx = len(self.params) - 1
            last_param = self.params[last_idx]
            if last_idx in bound and not last_param.is_vararg:
                return None
            bound.add(last_idx)
            lambda_type = last_param.type_name
        else:
            lambda_type = ''

        if any(param.is_required and idx not in bound for idx, param in enumerate(self.params)):
            return None

        omitted_defaults = sum(
            1 for idx, param in enumerate(self.params) if param.has_default and idx not in bound
        )
        key = (
            self.type_params,
            tuple(pos_types),
            tuple(sorted(named_pairs)),
            lambda_type,
            any(param.is_vararg for param in self.params),
        )
        return key, omitted_defaults


def strip_comments_and_strings(source: str) -> str:
    """Blank out Kotlin comments and string/char contents while preserving newlines and delimiters."""
    out: list[str] = []
    i = 0
    n = len(source)
    while i < n:
        ch = source[i]
        nxt = source[i + 1] if i + 1 < n else ''
        if ch == '/' and nxt == '/':
            end = source.find('\n', i)
            if end < 0:
                out.append(' ' * (n - i))
                break
            out.append(' ' * (end - i))
            i = end
        elif ch == '/' and nxt == '*':
            depth = 1
            out.extend((' ', ' '))
            i += 2
            while i < n and depth > 0:
                if source[i : i + 2] == '/*':
                    depth += 1
                    out.extend((' ', ' '))
                    i += 2
                elif source[i : i + 2] == '*/':
                    depth -= 1
                    out.extend((' ', ' '))
                    i += 2
                else:
                    out.append('\n' if source[i] == '\n' else ' ')
                    i += 1
        elif source[i : i + 3] == '"""':
            out.append('"""')
            i += 3
            while i < n and source[i : i + 3] != '"""':
                out.append('\n' if source[i] == '\n' else ' ')
                i += 1
            if i < n:
                out.append('"""')
                i += 3
        elif ch == '"':
            out.append('"')
            i += 1
            while i < n and source[i] != '"':
                if source[i] == '\\' and i + 1 < n:
                    out.append('\n' if source[i + 1] == '\n' else '  ')
                    i += 2
                else:
                    out.append('\n' if source[i] == '\n' else ' ')
                    i += 1
            if i < n:
                out.append('"')
                i += 1
        elif ch == "'":
            out.append("'")
            i += 1
            while i < n and source[i] != "'":
                if source[i] == '\\' and i + 1 < n:
                    out.append('  ')
                    i += 2
                else:
                    out.append(' ')
                    i += 1
            if i < n:
                out.append("'")
                i += 1
        else:
            out.append(ch)
            i += 1
    return ''.join(out)


def _matching_delimiter(source: str, opener: int, open_ch: str, close_ch: str) -> int:
    depth = 0
    for index in range(opener, len(source)):
        ch = source[index]
        if ch == open_ch:
            depth += 1
        elif ch == close_ch:
            depth -= 1
            if depth == 0:
                return index
    return -1


def _has_generic_prefix(text: str, open_angle: int) -> bool:
    """True when `<` opens a type-argument list rather than a comparison.

    Kotlin allows whitespace before the list (`emptyMap <String, Int>()`), so the token before
    the bracket decides, not the character touching it.
    """
    j = open_angle - 1
    while j >= 0 and text[j] in ' \t\r\n':
        j -= 1
    if j < 0:
        return False
    if text[j] == '>':
        return True
    if not (text[j].isalnum() or text[j] == '_'):
        return False
    start = j
    while start > 0 and (text[start - 1].isalnum() or text[start - 1] == '_'):
        start -= 1
    return text[start].isalpha() or text[start] == '_'


def _matching_generic_end(text: str, open_angle: int) -> int:
    """Return closing '>' index for a Kotlin generic type argument list, or -1 for comparisons."""
    if not _has_generic_prefix(text, open_angle):
        return -1
    angle = 0
    paren = 0
    bracket = 0
    i = open_angle
    n = len(text)
    while i < n:
        ch = text[i]
        if ch == '(':
            paren += 1
        elif ch == ')':
            if paren == 0:
                return -1
            paren -= 1
        elif ch == '[':
            bracket += 1
        elif ch == ']':
            if bracket == 0:
                return -1
            bracket -= 1
        elif paren == 0 and bracket == 0:
            if ch == '<':
                if i + 1 < n and text[i + 1] == '=':
                    return -1
                angle += 1
            elif ch == '>' and (i == open_angle or text[i - 1] != '-'):
                angle -= 1
                if angle == 0:
                    k = i + 1
                    while k < n and text[k].isspace():
                        k += 1
                    if k == n or text[k] in '(),=:?.>{[];&|' or text[k : k + 2] == '->':
                        return i
                    return -1
            elif ch == '-' and i + 1 < n and text[i + 1] == '>':
                i += 2
                continue
            elif not (ch.isalnum() or ch in '_.,:?*@ \t\r\n'):
                return -1
        i += 1
    return -1


def _iter_top_level(text: str):
    """Yield (index, ch) for characters at delimiter depth 0, skipping balanced generic <...>."""
    paren = bracket = brace = 0
    i = 0
    n = len(text)
    while i < n:
        ch = text[i]
        if ch == '<' and paren == bracket == brace == 0:
            generic_end = _matching_generic_end(text, i)
            if generic_end >= 0:
                i = generic_end + 1
                continue
        if paren == bracket == brace == 0:
            yield i, ch
        if ch == '(':
            paren += 1
        elif ch == ')' and paren > 0:
            paren -= 1
        elif ch == '[':
            bracket += 1
        elif ch == ']' and bracket > 0:
            bracket -= 1
        elif ch == '{':
            brace += 1
        elif ch == '}' and brace > 0:
            brace -= 1
        i += 1


def _split_top_level(text: str) -> list[str]:
    if not text.strip():
        return []
    parts: list[str] = []
    start = 0
    for i, ch in _iter_top_level(text):
        if ch == ',':
            parts.append(text[start:i])
            start = i + 1
    parts.append(text[start:])
    return [part for part in parts if part.strip()]


def _parse_parameters(params_text: str) -> tuple[ParamSpec, ...]:
    params: list[ParamSpec] = []
    for raw in _split_top_level(params_text):
        eq_idx = next((i for i, ch in _iter_top_level(raw) if ch == '='), -1)
        has_default = eq_idx >= 0
        decl = raw[:eq_idx] if has_default else raw
        colon_idx = next((i for i, ch in _iter_top_level(decl) if ch == ':'), -1)
        head = decl[:colon_idx].strip() if colon_idx >= 0 else decl.strip()
        type_part = decl[colon_idx + 1 :] if colon_idx >= 0 else ''
        type_name = re.sub(r'\s+', ' ', type_part).strip()
        is_vararg = bool(re.search(r'\bvararg\b', head))
        ident = re.findall(r'\b(\w+)\b', head)
        name = ident[-1] if ident else ''
        params.append(ParamSpec(name=name, type_name=type_name, has_default=has_default, is_vararg=is_vararg))
    return tuple(params)


def _expression_end(source: str, start: int) -> int:
    brace = paren = bracket = 0
    i = start
    n = len(source)
    while i < n:
        ch = source[i]
        if ch == '{':
            brace += 1
        elif ch == '}':
            if brace == 0:
                return i
            brace -= 1
        elif ch == '(':
            paren += 1
        elif ch == ')' and paren > 0:
            paren -= 1
        elif ch == '[':
            bracket += 1
        elif ch == ']' and bracket > 0:
            bracket -= 1
        elif brace == paren == bracket == 0:
            if ch == ';':
                return i
            if ch == '\n':
                rest = source[i + 1 :]
                stripped = rest.lstrip(' \t\r\n')
                if stripped.startswith('}') or _DECL_BOUNDARY_RE.match(stripped):
                    return i
        i += 1
    return n


def body_of(source: str, opener: int) -> str:
    """The brace-matched body that starts at the opening brace after `opener`."""
    start = source.find('{', opener)
    if start < 0:
        return ''
    end = _matching_delimiter(source, start, '{', '}')
    return source[start : end + 1] if end >= 0 else ''


def _extract_body(clean: str, close_paren: int) -> str:
    paren = bracket = 0
    i = close_paren + 1
    n = len(clean)
    while i < n:
        ch = clean[i]
        if ch == '(':
            paren += 1
        elif ch == ')' and paren > 0:
            paren -= 1
        elif ch == '[':
            bracket += 1
        elif ch == ']' and bracket > 0:
            bracket -= 1
        elif paren == bracket == 0:
            if ch == '{':
                end = _matching_delimiter(clean, i, '{', '}')
                return clean[i : end + 1] if end >= 0 else ''
            if ch == '}':
                return ''
            if ch == '=':
                prev = clean[i - 1] if i > 0 else ''
                nxt = clean[i + 1] if i + 1 < n else ''
                if prev not in ('=', '!', '<', '>') and nxt not in ('=', '>'):
                    end = _expression_end(clean, i + 1)
                    return clean[i + 1 : end]
            if ch == '\n':
                stripped = clean[i + 1 :].lstrip(' \t\r\n')
                if stripped.startswith('}') or _DECL_BOUNDARY_RE.match(stripped):
                    return ''
        i += 1
    return ''


def _balanced_angle_end(text: str, open_angle: int) -> int:
    """The closing `>` of a declaration's type-parameter list, nesting included."""
    depth = 0
    for index in range(open_angle, len(text)):
        if text[index] == '<':
            depth += 1
        elif text[index] == '>':
            depth -= 1
            if depth == 0:
                return index
    return -1


def _function_headers(clean: str):
    """Yield (name, name end, open paren, inline type-parameter text) for each `fun` declaration.

    The type-parameter list is read with balanced brackets, so a nested bound such as
    `<T : Comparable<T>>` does not end the list at the inner `>`.
    """
    for match in _FUN_KEYWORD_RE.finditer(clean):
        index = match.end()
        inline = ''
        if index < len(clean) and clean[index] == '<':
            end = _balanced_angle_end(clean, index)
            if end < 0:
                continue
            inline = clean[index + 1 : end]
            index = end + 1
        header = re.match(r'\s*(\w+)\s*\(', clean[index:])
        if not header:
            continue
        name = header.group(1)
        name_start = index + header.start(1)
        yield name, name_start + len(name), index + header.end() - 1, inline


def declared_functions(source: str) -> dict[str, list[FunctionDecl]]:
    """name -> every overload declared under that name, keeping signature arity and body."""
    clean = strip_comments_and_strings(source)
    test_positions = {match.end(1) for match in _TEST_RE.finditer(clean)}
    functions: dict[str, list[FunctionDecl]] = {}
    for name, name_end, open_paren, inline in _function_headers(clean):
        close_paren = _matching_delimiter(clean, open_paren, '(', ')')
        if close_paren < 0:
            continue
        params = _parse_parameters(clean[open_paren + 1 : close_paren])
        body = _extract_body(clean, close_paren)
        where = re.search(r'\bwhere\b([^{=]*)', clean[close_paren + 1 :].split('\n', 1)[0])
        decl = FunctionDecl(
            params=params,
            body=body,
            is_test=name_end in test_positions,
            type_params=_canonical_bounds(inline, where.group(1) if where else ''),
            type_param_count=len(_split_top_level(inline)) if inline.strip() else 0,
        )
        functions.setdefault(name, []).append(decl)
    return functions


def test_names(source: str) -> list[str]:
    """Every enabled @Test method, including annotations that carry arguments."""
    clean = strip_comments_and_strings(source)
    return [match.group(1) for match in _TEST_RE.finditer(clean)]


def _statement_prefix(body: str, start: int) -> str:
    """The text of the statement containing `start`, from its first character."""
    line_start = body.rfind('\n', 0, start) + 1
    for opener in '{;':
        found = body.rfind(opener, 0, start)
        if found + 1 > line_start:
            line_start = found + 1
    return body[line_start:start]


_TYPED_PROPERTY_RE = re.compile(r'(?:val|var)\s+\w+\s*:[^=]*$')


def _is_accessor(body: str, start: int) -> bool:
    """True when `get`/`set` at `start` is a property accessor, not a call.

    An accessor follows a typed property declaration, on the same line (`val x: Int get() = 1`)
    or on its own line. A local property cannot have a custom accessor, and a declaration with an
    initializer is not waiting for one, so `val seed = 1` followed by `get(seed)` stays a call.
    """
    line_start = body.rfind('\n', 0, start) + 1
    before = body[line_start:start]
    if before.strip():
        return bool(_TYPED_PROPERTY_RE.search(before))
    previous = body[:line_start].rstrip().split('\n')[-1].strip()
    return bool(_TYPED_PROPERTY_RE.match(previous) or re.match(r'(?:get|set)\s*\(', previous))


def _lambda_bindings(body: str) -> list[tuple[str, int, int]]:
    """(name, brace start, brace end) for every lambda assigned to a local name.

    A `var` can be reassigned, so each assignment is its own binding; the one that runs is the
    last assignment before the invocation, not simply any binding with that name.
    """
    bindings: list[tuple[str, int, int]] = []
    for match in re.finditer(r'(?<![=<>!])=(?!=)\s*\{', body):
        brace = body.index('{', match.start())
        end = _matching_delimiter(body, brace, '{', '}')
        if end <= brace:
            continue
        statement = _statement_prefix(body, match.start()).strip()
        declared = re.fullmatch(r'(?:val|var)?\s*(\w+)\s*(?::[^=]*)?', statement)
        if not declared:
            continue
        bindings.append((declared.group(1), brace, end))
    return bindings


def _dead_lambda_ranges(body: str) -> list[tuple[int, int]]:
    """Lambda bodies that do not run where they are written.

    A body runs only if an invocation of that local name reaches it: the invocation must not be
    inside the body itself, must not be a call on some other receiver, and the binding that
    reaches it is the last assignment before the call.
    """
    bindings = _lambda_bindings(body)
    live: set[int] = set()
    for index, (name, start, end) in enumerate(bindings):
        for match in re.finditer(r'\b%s\s*(?:\(|\{)' % re.escape(name), body):
            if start <= match.start() <= end or _receiver_of(body, match.start()):
                continue
            reaching = [
                other
                for other, (bound, other_start, _) in enumerate(bindings)
                if bound == name and other_start < match.start()
            ]
            if reaching:
                live.add(max(reaching))
    return [(start, end) for index, (_, start, end) in enumerate(bindings) if index not in live]


def _live_body(body: str) -> str:
    """The body with uninvoked stored-lambda text blanked out."""
    live = list(body)
    for start, end in _dead_lambda_ranges(body):
        for index in range(start, min(end + 1, len(live))):
            if live[index] != '\n':
                live[index] = ' '
    return ''.join(live)


def _in_supertype_list(statement: str) -> bool:
    """True when the statement's cursor sits at the top level of a supertype list.

    `object : Preview {}` names a supertype, but `object : Preview(drawWidget {})` evaluates a
    constructor argument, so an unbalanced bracket before the name means it is a call.
    """
    match = re.search(r'\b(?:object|class|interface)\b[^=;{}]*:', statement)
    if not match:
        return False
    tail = statement[match.end() :]
    return tail.count('(') == tail.count(')') and tail.count('[') == tail.count(']')


def _call_matches(body: str):
    """Yield (name match, opener index, explicit type-argument count) for every call."""
    position = 0
    n = len(body)
    while True:
        match = _IDENT_RE.search(body, position)
        if not match:
            return
        position = match.end()
        index = match.end()
        while index < n and body[index] in ' \t\r\n':
            index += 1
        type_arg_count = None
        if index < n and body[index] == '<':
            end = _matching_generic_end(body, index)
            if end >= 0:
                type_arg_count = len(_split_top_level(body[index + 1 : end]))
                index = end + 1
                while index < n and body[index] in ' \t\r\n':
                    index += 1
        if index < n and body[index] in '({':
            yield match, index, type_arg_count


def _receiver_of(body: str, start: int) -> str:
    """The expression before a `.` on a qualified call; '' when the call is unqualified."""
    index = start - 1
    while index >= 0 and body[index] in ' \t\r\n':
        index -= 1
    if index >= 0 and body[index] == '?':
        index -= 1
    if index < 0 or body[index] != '.':
        return ''
    index -= 1
    while index >= 0 and body[index] in ' \t\r\n':
        index -= 1
    end = index + 1
    while index >= 0 and (body[index].isalnum() or body[index] in '_]'):
        if body[index] == ']':
            depth = 0
            while index >= 0:
                if body[index] == ']':
                    depth += 1
                elif body[index] == '[':
                    depth -= 1
                    if depth == 0:
                        break
                index -= 1
        index -= 1
    return body[index + 1 : end].strip() or '?'


def _call_sites(body: str) -> list[CallSite]:
    dead = _dead_lambda_ranges(body)
    sites: list[CallSite] = []
    for match, opener_index, type_arg_count in _call_matches(body):
        if any(start < match.start() < end for start, end in dead):
            continue
        name = match.group(1)
        if name in _KOTLIN_KEYWORDS:
            continue
        if name in ('get', 'set') and _is_accessor(body, match.start()):
            continue
        prefix = body[: match.start()].rstrip()
        prev_word = re.search(r'\b(\w+)$', prefix)
        if prev_word and prev_word.group(1) in _DECL_PREFIX_KEYWORDS:
            continue
        receiver = _receiver_of(body, match.start())
        if _in_supertype_list(_statement_prefix(body, match.start())):
            # A supertype's name is not a call, whether it is written `Preview {}` or `Preview()`.
            continue
        if body[opener_index] == '{':
            if _matching_delimiter(body, opener_index, '{', '}') < 0:
                continue
            sites.append(
                CallSite(
                    name=name,
                    type_arg_count=type_arg_count,
                    has_trailing_lambda=True,
                    receiver=receiver,
                )
            )
            continue
        close_paren = _matching_delimiter(body, opener_index, '(', ')')
        if close_paren < 0:
            continue
        args: list[Arg] = []
        for raw in _split_top_level(body[opener_index + 1 : close_paren]):
            named_match = re.match(r'^\s*(\w+)\s*=(?!=)\s*(\*?)', raw)
            if named_match:
                args.append(Arg(name=named_match.group(1), spread=bool(named_match.group(2))))
            else:
                args.append(Arg(spread=raw.lstrip().startswith('*')))
        after = body[close_paren + 1 :].lstrip()
        sites.append(
            CallSite(
                name=name,
                args=tuple(args),
                has_trailing_lambda=after.startswith('{'),
                type_arg_count=type_arg_count,
                receiver=receiver,
            )
        )
    return sites


def _canonical_bounds(inline: str, where: str) -> str:
    """One sorted spelling of a declaration's type bounds.

    `<T : Number>` and `where T : Number` constrain the same type, so both forms normalise to the
    same text and overloads that differ only in spelling still rank together. Constraints are
    joined with `|` rather than `,` so a `where` clause's commas never look like type parameters.
    """
    order: list[str] = []
    bounds: dict[str, list[str]] = {}
    for part in _split_top_level(inline) + _split_top_level(where):
        name, _, bound = part.partition(':')
        name = name.strip()
        if not name:
            continue
        if name not in bounds:
            order.append(name)
            bounds[name] = []
        if bound.strip():
            bounds[name].append(re.sub(r'\s+', ' ', bound).strip())
    # Declaration order is part of the signature: Kotlin binds explicit type arguments in that
    # order, so `<T, U>` and `<U, T>` are not interchangeable. Bounds within one parameter are
    # sorted, because inline and `where` spellings may list them differently.
    return '|'.join(
        '%s : %s' % (name, ', '.join(sorted(bounds[name]))) if bounds[name] else name for name in order
    )


def _resolve_candidates(overloads: list[FunctionDecl], call: CallSite) -> list[int]:
    matched: list[tuple[int, tuple[SignatureKey, int]]] = []
    for idx, fn in enumerate(overloads):
        # Explicit type arguments must match the declaration's type-parameter count.
        if call.type_arg_count is not None and fn.type_param_count != call.type_arg_count:
            continue
        bound = fn.bind(call)
        if bound is not None:
            matched.append((idx, bound))
    if len(matched) <= 1:
        return [idx for idx, _ in matched]

    def specificity(key: SignatureKey) -> Specificity:
        type_params, pos_types, named_pairs, lambda_type, _ = key
        # `vararg:Int` and `Int` bind the same argument type; only the arity shape differs.
        return type_params, tuple(item.replace('vararg:', '') for item in pos_types), named_pairs, lambda_type

    groups: dict[Specificity, list[tuple[int, SignatureKey, int]]] = {}
    for idx, (key, defaults) in matched:
        groups.setdefault(specificity(key), []).append((idx, key, defaults))
    # A fixed-arity candidate is more specific than a vararg one binding the same types.
    survivors: list[tuple[int, SignatureKey, int]] = []
    for group in groups.values():
        fixed = [item for item in group if not item[1][4]]
        survivors.extend(fixed or group)
    # Kotlin prefers the overload requiring the fewest omitted defaults, but only between
    # candidates whose bound parameters agree. The key carries the declared type parameters, so
    # two generic overloads with different bounds are never ranked against each other.
    min_defaults_by_key: dict[SignatureKey, int] = {}
    for _, key, defaults in survivors:
        if key not in min_defaults_by_key or defaults < min_defaults_by_key[key]:
            min_defaults_by_key[key] = defaults
    return [idx for idx, key, defaults in survivors if defaults == min_defaults_by_key[key]]


def reaches_widget_render(
    functions: dict[str, list[FunctionDecl]],
    name: str,
    overload_index: int | None = None,
    seen: frozenset[tuple[str, int]] | None = None,
) -> bool:
    """True when `name` renders the widget, following only overloads callable at each call site."""
    if name not in functions:
        return False
    overloads = functions[name]
    if overload_index is None:
        roots = [i for i, fn in enumerate(overloads) if fn.is_test]
        if not roots:
            roots = [i for i, fn in enumerate(overloads) if fn.min_args == 0]
        return any(reaches_widget_render(functions, name, idx, frozenset()) for idx in roots)
    seen = frozenset() if seen is None else seen
    key = (name, overload_index)
    if key in seen:
        return False
    seen = seen | {key}
    body = overloads[overload_index].body
    if 'QuestCountdownWidget.render' in _live_body(body):
        return True
    for call in _call_sites(body):
        if call.receiver and call.receiver != 'this':
            # A qualified call can only reach a function on that receiver, and this scanner does
            # not resolve receivers; counting it could credit a method the test never calls.
            continue
        if call.name not in functions:
            continue
        candidates = _resolve_candidates(functions[call.name], call)
        if len(candidates) == 1:
            if reaches_widget_render(functions, call.name, candidates[0], seen):
                return True
        elif len(candidates) > 1:
            # Ambiguous calls never prove coverage on the strength of a single unverified overload.
            if all(reaches_widget_render(functions, call.name, idx, seen) for idx in candidates):
                return True
    return False


def main() -> None:
    root = Path(__file__).resolve().parents[1]
    java = root / 'app/src/main/java/com/diplomaquest/nativeapp'
    ui = '\n'.join((java / name).read_text() for name in ('MainActivity.kt', 'PlayerScreens.kt', 'MasterScreen.kt', 'AuthAndConfigScreens.kt', 'StudyProgressCards.kt'))
    vm = (java / 'QuestViewModel.kt').read_text()
    api = (java / 'QuestApi.kt').read_text()
    manifest = (root / 'app/src/main/AndroidManifest.xml').read_text()
    theme = (java / 'ui/theme/Theme.kt').read_text()
    gradle = (root / 'app/build.gradle.kts').read_text()
    widget = (java / 'QuestCountdownWidget.kt').read_text()
    widget_provider = (root / 'app/src/main/res/xml/quest_countdown_widget_info.xml').read_text()
    widget_test = root / 'app/src/androidTest/java/com/diplomaquest/nativeapp/CountdownWidgetTest.kt'
    widget_test_source = widget_test.read_text() if widget_test.is_file() else ''

    # A widget only exists on a launcher, so the instrumented suite is the only place it is ever laid
    # out. The gate follows the call graph from each enabled @Test to QuestCountdownWidget.render
    # instead of naming a helper, so renaming one keeps the suite covered and dropping either link
    # fails the check.
    widget_functions = declared_functions(widget_test_source)
    widget_rendered = any(reaches_widget_render(widget_functions, name) for name in test_names(widget_test_source))
    checks = {
        'No direct writes to private ViewModel toast setter': 'vm.toast =' not in ui,
        'CSV preview receives public notification method': 'vm.setNotice(' in ui and 'fun setNotice(' in vm,
        'CSV I/O happens on IO dispatcher': 'fun importCsv(' in vm and 'withContext(Dispatchers.IO)' in vm,
        'CSV import limited to 120 KB': 'output.size() > 120_000' in vm,
        'Focus session uses elapsed realtime': 'SystemClock.elapsedRealtime()' in vm,
        'Focus completion is timer-driven, not a manual claim button': 'FocusTimerCard(' in ui and 'finishFocus' not in vm and 'focusState' in vm,
        'TLS-only remote server': 'url.protocol == "https"' in api,
        'No cleartext': 'android:usesCleartextTraffic="false"' in manifest,
        'App does not allow Android backup': 'android:allowBackup="false"' in manifest,
        'Easter egg retained': 'I love you, Tailer' in ui,
        'Root Android debug workflow exists': (root.parent / '.github/workflows/android-debug.yml').exists(),
        'Bundled curriculum matches web source of truth': (root / 'app/src/main/assets/curriculum.json').read_bytes() == (root.parent / 'server/curriculum.json').read_bytes(),
        'Canonical Ellie WebP resource exists': (root / 'app/src/main/res/drawable-nodpi/ellie_master.webp').is_file(),
        'Android uses canonical Ellie mascot composable': bool(re.search(r'painterResource\(\s*when \(mood\)', theme)) and 'EllieMascot(' in theme,
        'Gift landing uses canonical Ellie art': 'EllieMascot(' in (java / 'GiftLanding.kt').read_text(),
        'Retired Ellie vector is not referenced': 'R.drawable.ellie_hero' not in ui and 'R.drawable.ellie_hero' not in (java / 'GiftLanding.kt').read_text(),
        'Launcher icon declared in manifest': 'android:icon="@mipmap/ic_launcher"' in manifest and 'android:roundIcon="@mipmap/ic_launcher_round"' in manifest,
        'Adaptive launcher icon exists': (root / 'app/src/main/res/mipmap-anydpi/ic_launcher.xml').is_file() and (root / 'app/src/main/res/mipmap-anydpi/ic_launcher_round.xml').is_file(),
        'Launcher foreground and monochrome exist': (root / 'app/src/main/res/drawable-nodpi/ic_launcher_foreground.png').is_file() and (root / 'app/src/main/res/drawable-nodpi/ic_launcher_monochrome.png').is_file(),
        'Launcher background colour declared': '<color name="ic_launcher_background">#FFC259</color>' in (root / 'app/src/main/res/values/ic_launcher_background.xml').read_text(),
        'Countdown widget is registered for AppWidget updates': '.QuestCountdownWidget' in manifest and 'android.appwidget.action.APPWIDGET_UPDATE' in manifest,
        'Countdown widget declares its provider metadata': 'android.appwidget.provider' in manifest and (root / 'app/src/main/res/xml/quest_countdown_widget_info.xml').is_file(),
        'Countdown widget refreshes itself instead of the 30-minute minimum': 'android:updatePeriodMillis="0"' in widget_provider and 'setAndAllowWhileIdle' in widget,
        'Countdown widget is available on the lock screen': 'keyguard' in widget_provider and 'initialKeyguardLayout' in widget_provider,
        'Countdown widget reads the server-owned target': 'api/countdown' in widget and 'Instant.parse' in widget,
        'Countdown widget is rendered by the instrumented suite': widget_rendered,
        'Study helper asks the server, never a client SDK': 'study/chat' in vm and 'study/quiz' in vm and 'study/notes' in vm and 'firebase' not in gradle.lower() and 'generativelanguage' not in (ui + vm).lower(),
    }
    for name, ok in checks.items():
        print(f'{"PASS" if ok else "FAIL"} {name}')
    if not all(checks.values()):
        raise SystemExit(1)

    # RIFF length validation catches a truncated WebP before Gradle produces an APK.
    web = root.parent / 'server/public/art'
    seen = set()
    for state in ('master', 'welcome', 'guide', 'thinking', 'celebrate', 'encourage'):
        resource = root / f'app/src/main/res/drawable-nodpi/ellie_{state}.webp'
        data = resource.read_bytes()
        assert data[:4] == b'RIFF' and data[8:12] == b'WEBP', resource
        assert struct.unpack('<I', data[4:8])[0] + 8 == len(data), f'Truncated image: {resource}'
        assert data == (web / f'ellie-{state}.webp').read_bytes(), f'Client artwork mismatch: {state}'
        assert data not in seen, f'Duplicate pose: {state}'
        seen.add(data)
    print('PASS Six complete WebP files, distinct poses, identical web/Android bytes')


if __name__ == '__main__':
    main()
