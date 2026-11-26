"""Kotlin call graph for the widget-coverage gate, built from a real parse tree.

The checker used to scan source with regexes, and every review round found another construct a
regex misreads: argument order, property accessors, supertype lists, stored lambdas, generic
bounds. This module parses with tree-sitter, so syntax comes from the grammar instead of a
pattern. Overload selection is still name-based: a call that cannot be narrowed to one
candidate is not evidence of coverage, which keeps the gate conservative.

`tree-sitter` and `tree-sitter-kotlin` are the only dependencies; the module fails to import
without them rather than falling back to a weaker check.
"""

from dataclasses import dataclass
from typing import Any

import tree_sitter as ts
import tree_sitter_kotlin as tsk

LANGUAGE = ts.Language(tsk.language())

# Type parameters, bound positional types, bound named (name, type) pairs, trailing-lambda type,
# vararg presence: the identity of the parameters a call was bound to.
SignatureKey = tuple[str, tuple[str, ...], tuple[tuple[str, str], ...], str, bool]
Specificity = tuple[str, tuple[str, ...], tuple[tuple[str, str], ...], str]

TYPE_NODES = {'user_type', 'nullable_type', 'function_type'}
NAME_NODES = {'identifier', 'simple_identifier'}
# Kotlin scope functions that always invoke the lambda they are given.
INVOKING_SCOPE_FUNCTIONS = frozenset({'run', 'with', 'apply', 'also', 'let', 'use', 'repeat', 'forEach'})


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
    name: str = ''
    spread: bool = False


@dataclass(frozen=True)
class CallSite:
    name: str
    args: tuple[Arg, ...] = ()
    has_trailing_lambda: bool = False
    type_arg_count: int | None = None
    receiver: str = ''
    # Byte offset of the call, so a name can be resolved against the scopes around it.
    position: int = 0


@dataclass(frozen=True, eq=False)
class FunctionDecl:
    params: tuple[ParamSpec, ...]
    body: Any
    source: str
    is_test: bool = False
    type_params: str = ''
    type_param_count: int = 0

    @property
    def min_args(self) -> int:
        return sum(1 for param in self.params if param.is_required)

    def bind(self, call: CallSite) -> tuple[SignatureKey, int] | None:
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
                    return None
                positional_allowed = positional_allowed and idx == next_pos
                next_pos = idx + 1
                bound.add(idx)
                target = self.params[idx]
                named_pairs.append(
                    (arg.name, f'vararg:{target.type_name}' if target.is_vararg else target.type_name)
                )
                continue
            if not positional_allowed:
                return None
            if arg.spread:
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
            # Only a function type (or a SAM interface a lambda converts to) can take a lambda;
            # a plain `String` cannot, so that overload must not make a call look ambiguous.
            if (
                last_param.type_name
                and '->' not in last_param.type_name
                and not _is_sam(last_param.type_name)
            ):
                return None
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
        key: SignatureKey = (
            self.type_params,
            tuple(pos_types),
            tuple(sorted(named_pairs)),
            lambda_type,
            any(param.is_vararg for param in self.params),
        )
        return key, omitted_defaults


def _parse(source: str):
    return ts.Parser(LANGUAGE).parse(source.encode()).root_node


def _text(node: Any, data: bytes) -> str:
    return data[node.start_byte : node.end_byte].decode('utf-8', 'replace')


def _walk(node: Any, wanted: set[str]):
    stack = [node]
    while stack:
        current = stack.pop()
        if current.type in wanted:
            yield current
        stack.extend(reversed(current.children))


def _first_child(node: Any, *types: str) -> Any:
    return next((child for child in node.children if child.type in types), None)


def _type_node(node: Any) -> Any:
    return next((child for child in node.children if child.type in TYPE_NODES), None)


def _parameters(node: Any, data: bytes) -> tuple[ParamSpec, ...]:
    container = _first_child(node, 'function_value_parameters')
    if container is None:
        return ()
    children = list(container.children)
    params: list[ParamSpec] = []
    vararg = False
    for index, child in enumerate(children):
        if child.type == 'parameter_modifiers':
            vararg = any(
                _text(modifier, data).strip() == 'vararg'
                for modifier in _walk(child, {'parameter_modifier'})
            )
            continue
        if child.type != 'parameter':
            continue
        name_node = _first_child(child, *NAME_NODES)
        type_node = _type_node(child)
        following = children[index + 1] if index + 1 < len(children) else None
        params.append(
            ParamSpec(
                name=_text(name_node, data).strip() if name_node else '',
                type_name=_text(type_node, data).strip() if type_node else '',
                has_default=following is not None and following.type == '=',
                is_vararg=vararg,
            )
        )
        vararg = False
    return tuple(params)


def _is_test(node: Any, data: bytes) -> bool:
    modifiers = _first_child(node, 'modifiers')
    if modifiers is None:
        return False
    return any(
        _text(annotation, data).lstrip('@').startswith('Test')
        for annotation in _walk(modifiers, {'annotation'})
    )


def _canonical_bounds(node: Any, data: bytes) -> tuple[str, int]:
    order: list[str] = []
    bounds: dict[str, list[str]] = {}

    def remember(name: str, bound: Any) -> None:
        if not name:
            return
        if name not in bounds:
            order.append(name)
            bounds[name] = []
        if bound is not None:
            bounds[name].append(' '.join(_text(bound, data).split()))

    inline = _first_child(node, 'type_parameters')
    if inline is not None:
        for parameter in inline.children:
            if parameter.type != 'type_parameter':
                continue
            name_node = _first_child(parameter, *NAME_NODES)
            remember(_text(name_node, data).strip() if name_node else '', _type_node(parameter))
    # A `where` clause belongs to this declaration only; a local function inside the body may
    # have its own constraints, and they must not leak into this signature.
    for container in node.children:
        if 'type_constraint' not in container.type:
            continue
        for constraint in _walk(container, {'type_constraint'}):
            name_node = _first_child(constraint, *NAME_NODES)
            remember(_text(name_node, data).strip() if name_node else '', _type_node(constraint))

    canonical = '|'.join(
        f'{name} : {", ".join(sorted(bounds[name]))}' if bounds[name] else name for name in order
    )
    return canonical, len(order)


def _body(node: Any) -> Any:
    for child in reversed(node.children):
        if child.type in {'modifiers', 'identifier', 'simple_identifier', 'function_value_parameters', 'type_parameters'}:
            continue
        if child.type in TYPE_NODES:
            continue
        return child
    return None


def declared_functions(source: str) -> dict[str, list[FunctionDecl]]:
    data = source.encode()
    functions: dict[str, list[FunctionDecl]] = {}
    for node in _walk(_parse(source), {'function_declaration'}):
        name_node = _first_child(node, *NAME_NODES)
        if name_node is None:
            continue
        type_params, type_param_count = _canonical_bounds(node, data)
        decl = FunctionDecl(
            params=_parameters(node, data),
            body=_body(node),
            source=source,
            is_test=_is_test(node, data),
            type_params=type_params,
            type_param_count=type_param_count,
        )
        functions.setdefault(_text(name_node, data).strip(), []).append(decl)
    return functions


def test_names(source: str) -> list[str]:
    data = source.encode()
    names: list[str] = []
    for node in _walk(_parse(source), {'function_declaration'}):
        if not _is_test(node, data):
            continue
        name_node = _first_child(node, *NAME_NODES)
        if name_node is not None:
            names.append(_text(name_node, data).strip())
    return names


def _declared_name(prop: Any) -> Any:
    variable = _first_child(prop, 'variable_declaration')
    if variable is not None:
        return _first_child(variable, *NAME_NODES)
    return _first_child(prop, *NAME_NODES)


def _bindings(body: Any, data: bytes) -> list[tuple[str, Any]]:
    found: list[tuple[str, Any]] = []
    for prop in _walk(body, {'property_declaration'}):
        name_node = _declared_name(prop)
        lambda_node = _first_child(prop, 'lambda_literal')
        if name_node is not None and lambda_node is not None:
            found.append((_text(name_node, data).strip(), lambda_node))
    for assignment in _walk(body, {'assignment'}):
        left = _first_child(assignment, *NAME_NODES)
        right = _first_child(assignment, 'lambda_literal')
        if left is not None and right is not None:
            found.append((_text(left, data).strip(), right))
    found.sort(key=lambda item: item[1].start_byte)
    return found


def _enclosing(bindings: list[tuple[str, Any]], index: int) -> list[int]:
    """The other bindings whose lambda contains this one."""
    _, node = bindings[index]
    return [
        other
        for other, (_, candidate) in enumerate(bindings)
        if other != index
        and candidate.start_byte <= node.start_byte
        and node.end_byte <= candidate.end_byte
    ]


def _callee(node: Any, data: bytes) -> tuple[Any, str] | None:
    if not node.children:
        return None
    callee = node.children[0]
    if callee.type in NAME_NODES:
        return callee, ''
    if callee.type != 'navigation_expression':
        return None
    names = [child for child in callee.children if child.type in NAME_NODES]
    if not names:
        return None
    head = callee.children[0]
    if head.type == 'this_expression':
        receiver = 'this'
    elif head.type in NAME_NODES:
        receiver = _text(head, data)
    else:
        receiver = '?'
    return names[-1], receiver


def _generic_call_parts(node: Any) -> tuple[Any, str, Any, int] | None:
    """Recover `helper<String>(x)`, which the grammar reports as two comparisons.

    One type argument is ambiguous with `a < b > c`, so tree-sitter-kotlin parses it as nested
    binary expressions; the shape below is that parse and nothing else.
    """
    children = list(node.children)
    if node.type != 'binary_expression' or len(children) != 3:
        return None
    if children[1].type != '>' or children[2].type != 'parenthesized_expression':
        return None
    inner = children[0]
    parts = list(inner.children)
    if inner.type != 'binary_expression' or len(parts) != 3 or parts[1].type != '<':
        return None
    if parts[2].type not in TYPE_NODES | NAME_NODES:
        return None
    callee = parts[0]
    if callee.type in NAME_NODES:
        return callee, '', children[2], 1
    if callee.type == 'navigation_expression' and callee.children[0].type == 'this_expression':
        names = [child for child in callee.children if child.type in NAME_NODES]
        if names:
            return names[-1], 'this', children[2], 1
    return None


def _trailing_lambda_owner(node: Any) -> Any:
    """The inner call of `f(args) { ... }`, which the grammar wraps in an outer call."""
    if not node.children or node.children[0].type != 'call_expression':
        return None
    if _first_child(node, 'annotated_lambda') is None:
        return None
    return node.children[0]


def _argument_lambdas(node: Any) -> list[Any]:
    """Lambdas passed to a call, as a trailing lambda or as an argument value."""
    lambdas = [child for child in node.children if child.type == 'annotated_lambda']
    arguments = _first_child(node, 'value_arguments')
    if arguments is not None:
        for argument in arguments.children:
            if argument.type != 'value_argument':
                continue
            literal = _first_child(argument, 'lambda_literal')
            if literal is not None:
                lambdas.append(literal)
    return lambdas


def _is_sam(type_name: str) -> bool:
    """A lambda converts to `Runnable` or `Function0`, however the type is spelled."""
    return type_name.rsplit('.', 1)[-1] in {'Runnable', 'Function0'}


def _local_scopes(body: Any, data: bytes) -> list[tuple[str, int, int, int | None]]:
    """(name, start, end, arity) for callables a local declaration hides, with its block scope.

    A function-typed value and a local `fun` both shadow a member of the same name, but only
    after the declaration, inside the block that declares it, and a local `fun` only for a call
    whose argument count it accepts.
    """
    scopes: list[tuple[str, int, int, int | None]] = []
    if body is None:
        return scopes
    for node in _walk(body, {'property_declaration', 'function_declaration'}):
        if node.type == 'property_declaration':
            name_node = _declared_name(node)
            variable = _first_child(node, 'variable_declaration')
            declared_type = _type_node(variable) if variable is not None else None
            if name_node is None or declared_type is None or '->' not in _text(declared_type, data):
                continue
            arity: int | None = None
        else:
            name_node = _first_child(node, *NAME_NODES)
            if name_node is None:
                continue
            params = _first_child(node, 'function_value_parameters')
            arity = len([child for child in params.children if child.type == 'parameter']) if params else 0
        scope = node.parent
        while scope is not None and scope.type not in {'block', 'statements', 'lambda_literal'}:
            scope = scope.parent
        if scope is None:
            continue
        scopes.append((_text(name_node, data).strip(), node.end_byte, scope.end_byte, arity))
    return scopes


def _shadowed_at(scopes: list[tuple[str, int, int, int | None]], position: int, argc: int | None) -> set[str]:
    return {
        name
        for name, start, end, arity in scopes
        if start <= position <= end and (arity is None or argc is None or arity == argc)
    }


def _raw_calls(body: Any, data: bytes) -> list[tuple[Any, str, str]]:
    if body is None:
        return []
    found: list[tuple[Any, str, str]] = []
    wrapped: set[int] = set()
    for node in _walk(body, {'call_expression', 'binary_expression'}):
        if id(node) in wrapped:
            continue
        inner = _trailing_lambda_owner(node)
        if inner is not None:
            wrapped.add(id(inner))
            callee = _callee(inner, data)
            if callee is not None:
                found.append((node, _text(callee[0], data).strip(), callee[1]))
            continue
        if node.type == 'binary_expression':
            recovered = _generic_call_parts(node)
            if recovered is not None:
                found.append((node, _text(recovered[0], data).strip(), recovered[1]))
            continue
        callee = _callee(node, data)
        if callee is not None:
            found.append((node, _text(callee[0], data).strip(), callee[1]))
    return found


def _lambda_runs(
    functions: dict[str, list[FunctionDecl]] | None,
    call: CallSite,
    shadowed: set[str] | None = None,
    path: frozenset[tuple[str, int, int]] = frozenset(),
) -> bool:
    """True when the callee that Kotlin selects calls the function-typed parameter."""
    if not functions or call.name not in functions:
        # A scope function from the standard library always runs the lambda it is given, unless
        # a local or member of that name shadows it.
        return call.name in INVOKING_SCOPE_FUNCTIONS and not call.receiver and not (shadowed and call.name in shadowed)
    key = (call.name, call.position, len(call.args))
    if key in path:
        # A recursive call proves nothing about the callback it would reach.
        return False
    candidates = _resolve_candidates(functions[call.name], call)
    if not candidates:
        return False
    verdicts: list[bool] = []
    for index in candidates:
        decl = functions[call.name][index]
        direct = {param.name for param in decl.params if '->' in param.type_name}
        sam = {param.name for param in decl.params if _is_sam(param.type_name)}
        if not direct and not sam:
            verdicts.append(False)
            continue
        data = decl.source.encode()
        # A deferred call (`val later = { check.invoke() }`) does not run when the helper is
        # called, so only calls in executed code count.
        dead = _dead_lambdas(decl.body, data, functions, path | {key})
        found = False
        for node, name, receiver in _raw_calls(decl.body, data):
            if any(item.start_byte <= node.start_byte <= item.end_byte for item in dead):
                continue
            # `check(...)` runs the parameter; so do `check.invoke(...)` and `block.run()`,
            # while `check.run { ... }` is the standard extension and runs only the new lambda.
            if not receiver and name in direct:
                found = True
            elif name == 'invoke' and receiver in (direct | sam):
                found = True
            elif name == 'run' and receiver in sam:
                found = True
            if found:
                break
        verdicts.append(found)
    # When more than one overload is still applicable, the lambda runs only if every one of
    # them runs it.
    return all(verdicts)


def _dead_lambdas(
    body: Any,
    data: bytes,
    functions: dict[str, list[FunctionDecl]] | None = None,
    path: frozenset[tuple[str, int, int]] = frozenset(),
) -> list[Any]:
    bindings = _bindings(body, data)
    raw = _raw_calls(body, data)
    # An argument lambda runs only if its callee calls the parameter it binds, which is visible
    # when the callee is declared here; otherwise it is a scope that never executes.
    scopes = _local_scopes(body, data)
    silent_scopes: list[Any] = []
    for node, _, _ in raw:
        site = _call_site(node, data)
        shadowed = _shadowed_at(scopes, site.position, len(site.args)) if site is not None else set()
        if site is None or not _lambda_runs(functions, site, shadowed, path):
            silent_scopes.extend(_argument_lambdas(node))

    def inside_silent(node: Any) -> bool:
        return any(
            scope.start_byte <= node.start_byte and node.end_byte <= scope.end_byte
            for scope in silent_scopes
        )

    depths = {index: len(_enclosing(bindings, index)) for index in range(len(bindings))}
    live: set[int] = set()
    # Shallowest bindings first. A binding inside a lambda that does not run is not a candidate
    # for any call, and a lambda counts as running only once an invocation reaches it.
    for index in sorted(range(len(bindings)), key=lambda item: depths[item]):
        name, lambda_node = bindings[index]
        if inside_silent(lambda_node):
            continue
        if any(other not in live for other in _enclosing(bindings, index)):
            continue
        reached = False
        for node, call_name, receiver in raw:
            if call_name != name or receiver:
                continue
            if lambda_node.start_byte <= node.start_byte <= lambda_node.end_byte:
                continue
            candidates = [
                other
                for other in range(len(bindings))
                if bindings[other][0] == name
                and bindings[other][1].start_byte < node.start_byte
                and not inside_silent(bindings[other][1])
                and all(encloser in live for encloser in _enclosing(bindings, other))
            ]
            if candidates and max(candidates) == index:
                reached = True
                break
        if reached:
            live.add(index)
    dead_nodes = [bindings[index][1] for index in range(len(bindings)) if index not in live]
    dead_nodes.extend(silent_scopes)
    # A property accessor runs only when the property is read or written, which this scanner
    # cannot prove, so its body is never evidence of coverage.
    dead_nodes.extend(_walk(body, {'getter', 'setter'}))
    return dead_nodes


def _arguments_of(parenthesized: Any, data: bytes) -> Any:
    """The argument list inside a parenthesized expression, parsed as a call's arguments."""
    root = _parse('f' + _text(parenthesized, data))
    call = next(_walk(root, {'call_expression'}), None)
    return _first_child(call, 'value_arguments') if call is not None else None


def _argument(argument: Any, data: bytes) -> Arg:
    """One argument; only an identifier followed by `=` makes it a named argument."""
    children = list(argument.children)
    name = ''
    for index, child in enumerate(children):
        if child.type == '=':
            if index and children[index - 1].type in NAME_NODES:
                name = _text(children[index - 1], data).strip()
            break
    return Arg(name=name, spread=any(child.type == 'spread_expression' for child in children))


def _arguments(arguments: Any, data: bytes) -> tuple[Arg, ...]:
    if arguments is None:
        return ()
    return tuple(
        _argument(argument, data)
        for argument in arguments.children
        if argument.type == 'value_argument'
    )


def _call_site(node: Any, data: bytes) -> CallSite | None:
    type_arg_count = None
    if node.type == 'binary_expression':
        recovered = _generic_call_parts(node)
        if recovered is None:
            return None
        callee_node, receiver, parenthesized, type_arg_count = recovered
        return CallSite(
            name=_text(callee_node, data).strip(),
            args=_arguments(_arguments_of(parenthesized, data), data),
            has_trailing_lambda=False,
            type_arg_count=type_arg_count,
            receiver=receiver,
            position=node.start_byte,
        )
    inner = _trailing_lambda_owner(node)
    if inner is not None:
        inner_callee = _callee(inner, data)
        if inner_callee is None:
            return None
        type_arguments = _first_child(inner, 'type_arguments')
        return CallSite(
            name=_text(inner_callee[0], data).strip(),
            args=_arguments(_first_child(inner, 'value_arguments'), data),
            has_trailing_lambda=True,
            type_arg_count=(
                sum(1 for child in type_arguments.children if child.type == 'type_projection')
                if type_arguments is not None
                else None
            ),
            receiver=inner_callee[1],
            position=node.start_byte,
        )
    callee = _callee(node, data)
    if callee is None:
        return None
    type_arguments = _first_child(node, 'type_arguments')
    return CallSite(
        name=_text(callee[0], data).strip(),
        args=_arguments(_first_child(node, 'value_arguments'), data),
        has_trailing_lambda=_first_child(node, 'annotated_lambda') is not None,
        type_arg_count=(
            sum(1 for child in type_arguments.children if child.type == 'type_projection')
            if type_arguments is not None
            else None
        ),
        receiver=callee[1],
        position=node.start_byte,
    )


def _calls(
    body: Any, data: bytes, functions: dict[str, list[FunctionDecl]] | None = None
) -> list[CallSite]:
    dead = _dead_lambdas(body, data, functions)
    argument_ranges = [
        (literal.start_byte, literal.end_byte)
        for node, _, _ in _raw_calls(body, data)
        for literal in _argument_lambdas(node)
    ]
    # Inside `with(receiver) { ... }` an unqualified call may resolve to the receiver, which
    # this scanner cannot see, so it is not evidence of coverage.
    with_ranges = [
        (literal.start_byte, literal.end_byte)
        for node, name, receiver in _raw_calls(body, data)
        if name == 'with' and not receiver and 'with' not in (functions or {})
        for literal in _argument_lambdas(node)
    ]
    sites: list[CallSite] = []
    for node, _, _ in _raw_calls(body, data):
        if any(item.start_byte <= node.start_byte <= item.end_byte for item in dead):
            continue
        site = _call_site(node, data)
        if site is None:
            continue
        ambiguous = any(start <= node.start_byte <= end for start, end in with_ranges)
        if site.receiver == 'this' and any(
            start <= node.start_byte <= end for start, end in argument_ranges
        ):
            ambiguous = True
        if ambiguous:
            # `this` may be a lambda's receiver, and `with` resolves unqualified calls against
            # its receiver; either way the name alone does not identify the callee.
            site = CallSite(
                name=site.name,
                args=site.args,
                has_trailing_lambda=site.has_trailing_lambda,
                type_arg_count=site.type_arg_count,
                receiver='?',
                position=site.position,
            )
        sites.append(site)
    return sites


def _renders_directly(
    body: Any, data: bytes, functions: dict[str, list[FunctionDecl]] | None = None
) -> bool:
    if body is None:
        return False
    dead = _dead_lambdas(body, data, functions)
    for node in _walk(body, {'call_expression'}):
        if not node.children or node.children[0].type != 'navigation_expression':
            continue
        if ' '.join(_text(node.children[0], data).split()) != 'QuestCountdownWidget.render':
            continue
        if any(item.start_byte <= node.start_byte <= item.end_byte for item in dead):
            continue
        return True
    return False


def _resolve_candidates(overloads: list[FunctionDecl], call: CallSite) -> list[int]:
    matched: list[tuple[int, tuple[SignatureKey, int]]] = []
    for idx, fn in enumerate(overloads):
        if call.type_arg_count is not None and fn.type_param_count != call.type_arg_count:
            continue
        bound = fn.bind(call)
        if bound is not None:
            matched.append((idx, bound))
    if len(matched) <= 1:
        return [idx for idx, _ in matched]

    def specificity(key: SignatureKey) -> Specificity:
        type_params, pos_types, named_pairs, lambda_type, _ = key
        return type_params, tuple(item.replace('vararg:', '') for item in pos_types), named_pairs, lambda_type

    groups: dict[Specificity, list[tuple[int, SignatureKey, int]]] = {}
    for idx, (key, defaults) in matched:
        groups.setdefault(specificity(key), []).append((idx, key, defaults))
    survivors: list[tuple[int, SignatureKey, int]] = []
    for group in groups.values():
        fixed = [item for item in group if not item[1][4]]
        # A fixed parameter is more specific than a vararg, including an empty one. The exception
        # is a vararg bound by name, which may receive the array itself: without types both stay
        # possible, so neither is dropped.
        named_vararg = [
            item for item in group if item[1][4] and any(t.startswith('vararg:') for _, t in item[1][2])
        ]
        if fixed and not named_vararg:
            survivors.extend(fixed)
        else:
            survivors.extend(group)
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
    if name not in functions:
        return False
    overloads = functions[name]
    if overload_index is None:
        roots = [index for index, fn in enumerate(overloads) if fn.is_test]
        if not roots:
            roots = [index for index, fn in enumerate(overloads) if fn.min_args == 0]
        return any(reaches_widget_render(functions, name, index, frozenset()) for index in roots)
    seen = frozenset() if seen is None else seen
    key = (name, overload_index)
    if key in seen:
        return False
    seen = seen | {key}
    decl = overloads[overload_index]
    data = decl.source.encode()
    if _renders_directly(decl.body, data, functions):
        return True
    scopes = _local_scopes(decl.body, data)
    for call in _calls(decl.body, data, functions):
        if call.receiver and call.receiver != 'this':
            continue
        # A local shadows the member only for an unqualified call; `this.` resolves to the member.
        if not call.receiver and call.name in _shadowed_at(scopes, call.position, len(call.args)):
            continue
        if call.name not in functions:
            continue
        candidates = _resolve_candidates(functions[call.name], call)
        if len(candidates) == 1:
            if reaches_widget_render(functions, call.name, candidates[0], seen):
                return True
        elif len(candidates) > 1:
            if all(reaches_widget_render(functions, call.name, idx, seen) for idx in candidates):
                return True
    return False


def renders_widget(source: str) -> bool:
    functions = declared_functions(source)
    return any(reaches_widget_render(functions, name) for name in test_names(source))
