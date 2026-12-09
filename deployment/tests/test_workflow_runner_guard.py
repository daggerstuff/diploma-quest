"""Pull-request jobs must never run on the self-hosted runners.

The self-hosted runners (diploma-quest-android, diploma-quest-deploy) live on
the GCP VM that also serves production (DIP-189, DIP-241, DIP-242). A workflow
job that is triggered by pull_request or pull_request_target and resolves to a
self-hosted runner would execute unmerged, untrusted code on the production
host. This guard parses every .github/workflows/*.yml or *.yaml and fails, naming the
workflow, job and runner, if any such job exists.

`runs-on` may be a label list, a single label, or an expression. Expressions
are evaluated with `github.event_name` bound to each PR trigger present on the
workflow before being checked, so the conditional used by android-debug.yml,

    ${{ github.event_name == 'pull_request' && 'ubuntu-latest'
         || fromJSON('["self-hosted","linux","x64","diploma-quest-android"]') }}

passes (hosted for PR events, self-hosted only for master/dispatch), while a
bare self-hosted list or any expression that yields self-hosted under a PR
event is rejected. Expressions the guard cannot fully resolve fail closed.
"""

import json
import re
from collections.abc import Callable
from pathlib import Path

import yaml

REPO = Path(__file__).resolve().parents[2]
WORKFLOWS_DIR = REPO / ".github" / "workflows"
PR_TRIGGERS = {"pull_request", "pull_request_target"}
# The only function a runs-on expression may call; everything else is unprovable.
_ALLOWED_RUNS_ON_FUNCTIONS = {"fromJSON"}
# GitHub routes a job to any runner that carries every requested label, and
# `self-hosted` is not required for a custom label to match. A job that asks only
# for the production runners' custom labels still lands on the VM, so those
# labels count as production runners on their own.
PRODUCTION_RUNNER_LABELS = {
    "self-hosted",
    "diploma-quest-android",
    "diploma-quest-deploy",
    "diploma-quest-lint",
}


class _ExprError(ValueError):
    """A runs-on expression the guard cannot resolve to concrete labels."""


# ---------------------------------------------------------------------------
# Trigger and runner extraction
# ---------------------------------------------------------------------------


def _trigger_names(doc):
    """Return the workflow's trigger event names (`on:` may be dict, list, str,
    or the PyYAML boolean-True key for a bare `on:`)."""
    trigger = doc.get("on")
    if trigger is None:
        trigger = doc.get(True)
    if isinstance(trigger, dict):
        return {name for name in trigger if isinstance(name, str)}
    if isinstance(trigger, list):
        return {name for name in trigger if isinstance(name, str)}
    if isinstance(trigger, str):
        return {trigger}
    return set()


def _runner_entries(job):
    """Return the job's runs-on as a list of raw entries, or None if absent."""
    raw = job.get("runs-on")
    if raw is None:
        return None
    if isinstance(raw, dict):
        # Mapping form: {labels: ...} or {group: ...}. A group cannot be proven
        # GitHub-hosted, so keep it as a sentinel the guard rejects.
        labels = raw.get("labels")
        if labels is None:
            return [f"group:{raw.get('group', '')}"]
        if isinstance(labels, list):
            return [str(item) for item in labels]
        return [str(labels)]
    if isinstance(raw, list):
        return [str(item) for item in raw]
    return [str(raw)]


# ---------------------------------------------------------------------------
# Minimal GitHub Actions expression evaluator (fail closed)
# ---------------------------------------------------------------------------

_TOKEN_RE = re.compile(
    r"""
      (?P<string>'(?:[^']|'')*'|"(?:[^"\\]|\\.)*")
    | (?P<number>-?\d+(?:\.\d+)?)
    | (?P<ident>[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*)
    | (?P<op>==|!=|>=|<=|\|\||&&|[+\-*/%<>=?:!()&|,])
    | (?P<ws>\s+)
    """,
    re.VERBOSE,
)


def _truthy(value):
    if value is None or value is False:
        return False
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return value != 0
    if isinstance(value, str):
        return bool(value)
    if isinstance(value, (list, tuple)):
        return len(value) > 0
    return True


def _unquote(raw):
    """Decode an Actions string literal.

    A single-quoted literal is taken literally, as GitHub Actions does: a
    backslash has no special meaning and a quote is written by doubling it
    (''). Keeping backslashes intact is what lets fromJSON receive JSON text
    such as '"self-hoste\\u0064"' and decode it to 'self-hosted'.
    Double-quoted literals honour the usual backslash escapes.
    """
    quote, body = raw[0], raw[1:-1]
    if quote == "'":
        return body.replace("''", "'")
    escapes = {"n": "\n", "t": "\t", "r": "\r", "\\": "\\", "'": "'", '"': '"'}
    out, i = [], 0
    while i < len(body):
        ch = body[i]
        if ch == "\\" and i + 1 < len(body):
            out.append(escapes.get(body[i + 1], body[i + 1]))
            i += 2
        else:
            out.append(ch)
            i += 1
    return "".join(out)


def _contains(haystack, needle):
    # GitHub's string functions ignore case; a case-sensitive match here would
    # approve an expression that really selects the production runner.
    if isinstance(haystack, (list, tuple)):
        return any(str(item).lower() == str(needle).lower() for item in haystack)
    if isinstance(haystack, str):
        return isinstance(needle, str) and needle.lower() in haystack.lower()
    raise _ExprError("contains expects a string or list as first argument")


def _format(template, *args):
    def _sub(match):
        index = int(match.group(1))
        return str(args[index]) if index < len(args) else match.group(0)

    return re.sub(r"\{(\d+)\}", _sub, template)


_FUNCTIONS: dict[str, Callable[..., object]] = {
    "contains": _contains,
    "startsWith": lambda s, p: isinstance(s, str) and isinstance(p, str) and s.lower().startswith(p.lower()),
    "endsWith": lambda s, p: isinstance(s, str) and isinstance(p, str) and s.lower().endswith(p.lower()),
    # join() leaves a string argument as-is; iterating it would split the label.
    "join": lambda lst, sep=",": lst if isinstance(lst, str) else sep.join(str(item) for item in lst),
    "split": lambda s, sep: s.split(sep),
    "toJSON": lambda *a: json.dumps(a[0] if len(a) == 1 else list(a)),
    "toLower": lambda s: s.lower(),
    "toUpper": lambda s: s.upper(),
    "trim": lambda s: s.strip(),
    "format": _format,
}


def _call(name, args):
    if name == "fromJSON":
        if len(args) != 1 or not isinstance(args[0], str):
            raise _ExprError("fromJSON takes exactly one string argument")
        try:
            return json.loads(args[0])
        except json.JSONDecodeError as exc:
            raise _ExprError(f"fromJSON: invalid JSON: {exc}") from None
    func = _FUNCTIONS.get(name)
    if func is None:
        raise _ExprError(f"unsupported function in runs-on expression: {name}")
    return func(*args)


def _lookup(context, ident):
    if ident in context:
        return context[ident]
    raise _ExprError(f"cannot resolve identifier '{ident}' in runs-on expression")


class _Parser:
    """Recursive descent over the Actions expression subset: literals,
    dotted identifiers, function calls, `? :`, `&&`, `||`, `!`, comparison
    and the four arithmetic operators, with JS short-circuit semantics."""

    def __init__(self, tokens, context):
        self.tokens = tokens
        self.i = 0
        self.context = context

    def peek(self):
        return self.tokens[self.i] if self.i < len(self.tokens) else ("eof", "")

    def advance(self):
        token = self.peek()
        self.i += 1
        return token

    def expect_op(self, op):
        kind, value = self.advance()
        if kind != "op" or value != op:
            raise _ExprError(f"expected {op!r}, got {value!r}")

    def parse(self):
        value = self.ternary()
        if self.peek()[0] != "eof":
            raise _ExprError(f"trailing token {self.peek()[1]!r} in expression")
        return value

    def ternary(self):
        condition = self.or_expr()
        if self.peek() == ("op", "?"):
            self.advance()
            then = self.ternary()
            self.expect_op(":")
            otherwise = self.ternary()
            return then if _truthy(condition) else otherwise
        return condition

    def or_expr(self):
        left = self.and_expr()
        while self.peek() == ("op", "||"):
            self.advance()
            right = self.and_expr()
            left = left if _truthy(left) else right
        return left

    def and_expr(self):
        left = self.unary()
        while self.peek() == ("op", "&&"):
            self.advance()
            right = self.unary()
            left = right if _truthy(left) else left
        return left

    def unary(self):
        if self.peek() == ("op", "!"):
            self.advance()
            return not _truthy(self.unary())
        return self.comparison()

    def comparison(self):
        left = self.additive()
        kind, value = self.peek()
        if kind == "op" and value in {"==", "!=", ">", "<", ">=", "<="}:
            self.advance()
            right = self.additive()
            # GitHub compares strings without regard to case; a case-sensitive
            # comparison here would approve an expression that really matches.
            def same(a, b):
                # Actions compares arrays and objects by identity, which this
                # evaluator cannot model; refuse rather than guess.
                if isinstance(a, (list, dict)) or isinstance(b, (list, dict)):
                    raise _ExprError("comparison of arrays or objects is not provable")
                if isinstance(a, str) and isinstance(b, str):
                    return a.lower() == b.lower()
                if isinstance(a, bool) or isinstance(b, bool) or isinstance(a, (int, float)) or isinstance(b, (int, float)):
                    # Actions coerces mismatched types to numbers for ==.
                    def number(value):
                        if isinstance(value, bool):
                            return 1.0 if value else 0.0
                        if isinstance(value, (int, float)):
                            return float(value)
                        if value is None:
                            return 0.0
                        if isinstance(value, str):
                            try:
                                return float(value)
                            except ValueError:
                                return None
                        return None

                    left_number, right_number = number(a), number(b)
                    return left_number is not None and right_number is not None and left_number == right_number
                return a == b
            if value == "==":
                return same(left, right)
            if value == "!=":
                return not same(left, right)
            # Relational string comparison follows OrdinalIgnoreCase in Actions,
            # which this evaluator does not model; refuse rather than guess.
            if isinstance(left, str) or isinstance(right, str):
                raise _ExprError("relational comparison of strings is not provable")
            if value == ">":
                return left > right
            if value == "<":
                return left < right
            if value == ">=":
                return left >= right
            return left <= right
        return left

    def additive(self):
        left = self.multiplicative()
        while self.peek()[0] == "op" and self.peek()[1] in {"+", "-"}:
            op = self.advance()[1]
            right = self.multiplicative()
            left = left + right if op == "+" else left - right
        return left

    def multiplicative(self):
        left = self.primary()
        while self.peek()[0] == "op" and self.peek()[1] in {"*", "/", "%"}:
            op = self.advance()[1]
            right = self.primary()
            if op == "*":
                left = left * right
            elif op == "/":
                left = left / right
            else:
                left = left % right
        return left

    def primary(self):
        kind, value = self.advance()
        if kind == "string":
            return _unquote(value)
        if kind == "number":
            return float(value) if "." in value else int(value)
        if kind == "ident":
            if value == "true":
                return True
            if value == "false":
                return False
            if value in {"null", "nil"}:
                return None
            if self.peek() == ("op", "("):
                self.advance()
                args = []
                if self.peek() != ("op", ")"):
                    while True:
                        args.append(self.ternary())
                        if self.peek() == ("op", ","):
                            self.advance()
                        else:
                            break
                self.expect_op(")")
                return _call(value, args)
            return _lookup(self.context, value)
        if kind == "op" and value == "(":
            inner = self.ternary()
            self.expect_op(")")
            return inner
        raise _ExprError(f"unexpected token {value!r} in expression")


def _evaluate_expr(expression, event_name):
    tokens, pos, text = [], 0, expression.strip()
    while pos < len(text):
        match = _TOKEN_RE.match(text, pos)
        if not match:
            raise _ExprError(f"cannot tokenize runs-on expression near {text[pos:pos + 20]!r}")
        pos = match.end()
        kind = match.lastgroup
        if kind is None:
            raise _ExprError(f"cannot classify token near {text[pos:pos + 20]!r}")
        if kind != "ws":
            tokens.append((kind, match.group(kind)))
    try:
        return _Parser(tokens, {"github.event_name": event_name}).parse()
    except TypeError as exc:
        raise _ExprError(f"unsupported operand in runs-on expression: {exc}") from None


# ---------------------------------------------------------------------------
# Guard
# ---------------------------------------------------------------------------


def _resolve_runs_on(entries, event_name):
    """Resolve a job's runs-on entries to concrete labels for a given event."""
    labels = []
    for entry in entries:
        if "${{" in entry:
            if not (entry.lstrip().startswith("${{") and entry.rstrip().endswith("}}")):
                raise _ExprError(f"runs-on mixes literal text and expression: {entry!r}")
            expression = entry.strip()[3:-2].strip()
            # Only fromJSON is allowed. Every other function (contains, join, format,
            # ...) has its own coercion rules, and a guard that models one of them
            # wrongly approves the production runner. Anything else is unprovable.
            for call in re.finditer(r"([A-Za-z_][A-Za-z0-9_]*)\s*\(", expression):
                if call.group(1) not in _ALLOWED_RUNS_ON_FUNCTIONS:
                    raise _ExprError(f"unsupported function {call.group(1)}() in runs-on expression")
            value = _evaluate_expr(expression, event_name)
        else:
            value = entry
        if isinstance(value, (list, tuple)):
            labels.extend(str(item) for item in value)
        else:
            labels.append(str(value))
    return labels


def _violations_for_doc(doc, source_name):
    """Return one violation string per PR-triggered job that resolves to a
    self-hosted runner (or whose runs-on expression cannot be proven hosted)."""
    if not isinstance(doc, dict):
        return []
    violations = []
    pr_events = sorted(_trigger_names(doc) & PR_TRIGGERS)
    if not pr_events:
        return violations
    jobs = doc.get("jobs") or {}
    if not isinstance(jobs, dict):
        return violations
    for job_name, job in jobs.items():
        if not isinstance(job, dict):
            continue
        entries = _runner_entries(job)
        if entries is None:
            continue
        for event_name in pr_events:
            if any(entry.startswith("group:") for entry in entries):
                violations.append(
                    f"{source_name}: job '{job_name}' ({event_name}): runner group "
                    f"cannot be proven GitHub-hosted (runs-on: {entries})"
                )
                continue
            try:
                labels = _resolve_runs_on(entries, event_name)
            except _ExprError as exc:
                violations.append(
                    f"{source_name}: job '{job_name}' ({event_name}): cannot prove the "
                    f"runner is GitHub-hosted - {exc} (runs-on: {entries})"
                )
                continue
            # Runner labels match without regard to case, so compare lowered.
            production = {label.lower() for label in PRODUCTION_RUNNER_LABELS}
            offending = sorted({label.lower() for label in labels} & production)
            if offending:
                violations.append(
                    f"{source_name}: job '{job_name}' runs on self-hosted runner "
                    f"'{', '.join(labels)}' when triggered by {event_name} "
                    f"(production label {', '.join(offending)}; runs-on: {entries})"
                )
    return violations


def _workflow_paths(directory=None):
    """Every workflow file GitHub runs: both supported extensions."""
    directory = WORKFLOWS_DIR if directory is None else directory
    return sorted(
        path
        for pattern in ("*.yml", "*.yaml")
        for path in directory.glob(pattern)
    )


def _scan_workflows(directory=None):
    """Return the guard violations across every workflow file in `directory`."""
    violations = []
    for path in _workflow_paths(directory):
        violations.extend(_violations_for_doc(yaml.safe_load(path.read_text()), path.name))
    return violations


# ---------------------------------------------------------------------------
# Tests
# ---------------------------------------------------------------------------


def test_a_bare_production_label_is_rejected_for_pull_requests():
    for label in ("diploma-quest-android", "diploma-quest-deploy", "diploma-quest-lint"):
        doc = {"on": "pull_request", "jobs": {"x": {"runs-on": label}}}
        violations = _violations_for_doc(doc, "synthetic-pr-bare-label.yml")
        assert violations, f"a PR job asking only for {label} must be rejected"
        assert label in violations[0]


def test_a_mapping_runner_selector_is_rejected_for_pull_requests():
    for runs_on in ({"labels": ["self-hosted", "diploma-quest-android"]}, {"labels": "diploma-quest-deploy"}, {"group": "production"}):
        doc = {"on": "pull_request", "jobs": {"x": {"runs-on": runs_on}}}
        violations = _violations_for_doc(doc, "synthetic-pr-mapping.yml")
        assert violations, f"mapping runs-on {runs_on} must be rejected"


def test_mixed_case_runner_labels_are_rejected():
    for label in ("DIPLOMA-QUEST-ANDROID", "Self-Hosted", "diploma-quest-DEPLOY"):
        doc = {"on": "pull_request", "jobs": {"x": {"runs-on": label}}}
        violations = _violations_for_doc(doc, "synthetic-pr-case-label.yml")
        assert violations, f"label {label} must match the production runner"


def test_relational_string_comparison_is_unprovable():
    doc = {
        "on": "pull_request",
        "jobs": {"x": {"runs-on": "${{ 'a' < 'Z' && 'self-hosted' || 'ubuntu-latest' }}"}},
    }
    violations = _violations_for_doc(doc, "synthetic-pr-relational.yml")
    assert violations, "relational string comparison cannot be decided here"


def test_array_equality_is_unprovable():
    doc = {
        "on": "pull_request",
        "jobs": {
            "x": {"runs-on": "${{ fromJSON('[1]') == fromJSON('[1]') && 'ubuntu-latest' || 'self-hosted' }}"}
        },
    }
    violations = _violations_for_doc(doc, "synthetic-pr-array.yml")
    assert violations, "array identity cannot be decided here"


def test_loose_numeric_equality_cannot_hide_self_hosted():
    doc = {
        "on": "pull_request",
        "jobs": {"x": {"runs-on": "${{ '0' == 0 && 'self-hosted' || 'ubuntu-latest' }}"}},
    }
    violations = _violations_for_doc(doc, "synthetic-pr-loose.yml")
    assert violations, "Actions coerces '0' and 0 to the same number"


def test_join_of_a_string_keeps_the_label_whole():
    doc = {"on": "pull_request", "jobs": {"x": {"runs-on": "${{ join('self-hosted') }}"}}}
    violations = _violations_for_doc(doc, "synthetic-pr-join.yml")
    assert violations, "join('self-hosted') is still the self-hosted label"


def test_case_insensitive_string_functions_cannot_hide_self_hosted():
    doc = {
        "on": "pull_request",
        "jobs": {
            "x": {"runs-on": "${{ contains(github.event_name, 'PULL') && 'self-hosted' || 'ubuntu-latest' }}"}
        },
    }
    violations = _violations_for_doc(doc, "synthetic-pr-contains.yml")
    assert violations, "contains() is case-insensitive in Actions"


def test_expression_string_comparison_is_case_insensitive():
    # GitHub compares strings without regard to case, so this expression really
    # selects self-hosted for pull_request events.
    doc = {
        "on": "pull_request",
        "jobs": {"x": {"runs-on": "${{ github.event_name == 'PULL_REQUEST' && 'self-hosted' || 'ubuntu-latest' }}"}},
    }
    violations = _violations_for_doc(doc, "synthetic-pr-case.yml")
    assert violations, "case-insensitive equality must not approve self-hosted"


def test_every_pull_request_job_runs_on_a_github_hosted_runner():
    assert _workflow_paths(), f"no workflows found under {WORKFLOWS_DIR}"
    violations = _scan_workflows()
    assert not violations, (
        "pull-request jobs must never target the self-hosted production runners:\n"
        + "\n".join(violations)
    )


def test_android_debug_pull_request_resolves_to_ubuntu_latest():
    doc = yaml.safe_load((WORKFLOWS_DIR / "android-debug.yml").read_text())
    entries = _runner_entries(doc["jobs"]["debug-apk"])
    assert _resolve_runs_on(entries, "pull_request") == ["ubuntu-latest"]
    # master pushes and maintainer dispatches still build on the GCP android runner
    assert "self-hosted" in _resolve_runs_on(entries, "push")


def test_synthetic_pull_request_job_on_self_hosted_is_rejected():
    doc = {
        "on": {"pull_request": {"branches": ["master"]}, "push": {"branches": ["master"]}},
        "jobs": {
            "debug": {
                "runs-on": ["self-hosted", "linux", "x64", "diploma-quest-android"],
                "steps": [{"run": "echo unmerged code on the production host"}],
            }
        },
    }
    violations = _violations_for_doc(doc, "synthetic-pr-self-hosted.yml")
    assert len(violations) == 1
    assert "synthetic-pr-self-hosted.yml" in violations[0]
    assert "debug" in violations[0]
    assert "diploma-quest-android" in violations[0]


def test_synthetic_pull_request_target_job_on_self_hosted_is_rejected():
    doc = {
        "on": ["pull_request_target"],
        "jobs": {
            "deploy": {
                "runs-on": ["self-hosted", "linux", "x64", "diploma-quest-deploy"],
                "steps": [{"run": "echo unmerged code on the production host"}],
            }
        },
    }
    violations = _violations_for_doc(doc, "synthetic-pr-target-self-hosted.yml")
    assert len(violations) == 1
    assert "deploy" in violations[0]
    assert "diploma-quest-deploy" in violations[0]


def test_synthetic_expression_resolving_to_self_hosted_for_pr_is_rejected():
    doc = {
        "on": ["pull_request"],
        "jobs": {
            "build": {
                "runs-on": "${{ 'self-hosted' }}",
                "steps": [{"run": "echo hi"}],
            }
        },
    }
    violations = _violations_for_doc(doc, "synthetic-pr-expr-self-hosted.yml")
    assert len(violations) == 1
    assert "build" in violations[0]
    assert "self-hosted" in violations[0]


def test_synthetic_conditional_expression_hosting_pr_passes():
    doc = {
        "on": {
            "pull_request": None,
            "push": {"branches": ["master"]},
            "workflow_dispatch": None,
        },
        "jobs": {
            "debug": {
                "runs-on": (
                    r"""${{ github.event_name == 'pull_request' && 'ubuntu-latest'"""
                    r""" || fromJSON('["self-hosted","linux","x64","diploma-quest-android"]') }}"""
                ),
                "steps": [{"run": "echo hi"}],
            }
        },
    }
    assert _violations_for_doc(doc, "synthetic-conditional-hosted.yml") == []


def test_synthetic_unresolvable_expression_fails_closed():
    doc = {
        "on": ["pull_request"],
        "jobs": {
            "build": {
                "runs-on": "${{ vars.SOME_RUNNER }}",
                "steps": [{"run": "echo hi"}],
            }
        },
    }
    violations = _violations_for_doc(doc, "synthetic-pr-unresolvable.yml")
    assert len(violations) == 1
    assert "build" in violations[0]


def test_mixed_case_runner_label_list_is_rejected():
    doc = {
        "on": "pull_request",
        "jobs": {"x": {"runs-on": ["SELF-HOSTED", "Linux", "X64", "Diploma-Quest-Android"]}},
    }
    violations = _violations_for_doc(doc, "synthetic-mixed-case-labels.yml")
    assert violations, "case-insensitive label match must reject mixed-case selectors"
    assert "diploma-quest-android" in violations[0]


def test_case_insensitive_startswith_and_endswith():
    assert _FUNCTIONS["startsWith"]("PULL_REQUEST", "pull") is True
    assert _FUNCTIONS["endsWith"]("PULL_REQUEST", "request") is True
    assert _contains("PULL_REQUEST", "pull") is True
    assert _contains(["SELF-HOSTED"], "self-hosted") is True
    assert _contains(["ubuntu-latest"], "self-hosted") is False


def test_single_quoted_literal_preserves_backslashes_for_from_json():
    # Actions takes a single-quoted literal literally: the backslash is not an
    # escape, so fromJSON receives the JSON text and decodes \u0064 to 'd'.
    doc = {
        "on": "pull_request",
        "jobs": {"x": {"runs-on": r"""${{ fromJSON('"self-hoste\u0064"') }}"""}},
    }
    violations = _violations_for_doc(doc, "synthetic-pr-json-unicode.yml")
    assert violations, "a single-quoted JSON escape must still resolve to self-hosted"
    assert "self-hosted" in violations[0]


def test_single_quoted_actions_literal_is_taken_literally():
    assert _unquote(r"'a\bc'") == r"a\bc"
    assert _unquote("'it''s'") == "it's"


def test_yaml_workflow_extension_is_scanned(tmp_path):
    (tmp_path / "example.yaml").write_text(
        "on: pull_request\n"
        "jobs:\n"
        "  x:\n"
        "    runs-on: [self-hosted, diploma-quest-android]\n"
    )
    violations = _scan_workflows(tmp_path)
    assert len(violations) == 1
    assert "example.yaml" in violations[0]
    assert "diploma-quest-android" in violations[0]


def test_backend_scope_filter_matches_yaml_workflow_changes():
    backend = yaml.safe_load((WORKFLOWS_DIR / "backend.yml").read_text())
    step = next(
        item
        for item in backend["jobs"]["integration"]["steps"]
        if item.get("name") == "Detect relevant changes"
    )
    match = re.search(r"grep -zEq '([^']+)'", step["run"])
    assert match, "backend scope filter no longer uses grep -zEq"
    pattern = match.group(1)
    assert re.search(pattern, ".github/workflows/example.yaml"), (
        "a PR that only changes a .yaml workflow must still run the operations suite"
    )
    assert re.search(pattern, ".github/workflows/example.yml")
