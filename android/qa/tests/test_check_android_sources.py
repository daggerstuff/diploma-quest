"""Regression tests for the Kotlin call graph the widget gate uses."""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import kotlin_call_graph


def _rendered(source: str) -> bool:
    return kotlin_call_graph.renders_widget(source)


def test_accepts_expression_bodied_forwarding_helper() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            drawWidget(context)
        }

        private fun drawWidget(context: Context): Frame = drawFrame(context)

        private fun drawFrame(context: Context): Frame {
            QuestCountdownWidget.render(context)
            return Frame()
        }
    }
    """
    assert _rendered(source)


def test_accepts_expression_bodied_test() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() = drawFrame(context)

        private fun drawFrame(context: Context) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert _rendered(source)


def test_accepts_trailing_lambda_and_default_parameter_overload() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            everyView(root) { drawWidget(context) }
        }

        private fun everyView(root: View, check: (View) -> Unit) {
            check(root)
        }

        private fun drawWidget(context: Context, calm: Boolean = false): Frame {
            QuestCountdownWidget.render(context)
            return Frame()
        }
    }
    """
    assert _rendered(source)


def test_rejects_unused_rendering_overload_with_more_required_args() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun previewOnly() {
            drawWidget(context)
        }

        private fun drawWidget(context: Context, mode: String): Frame {
            QuestCountdownWidget.render(context)
            return Frame()
        }

        private fun drawWidget(context: Context): Frame {
            return Frame()
        }
    }
    """
    assert not _rendered(source)


def test_rejects_unused_ambiguous_overload_of_same_arity() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun previewOnly() {
            drawWidget(arg)
        }

        private fun drawWidget(context: Context): Frame {
            QuestCountdownWidget.render(context)
            return Frame()
        }

        private fun drawWidget(label: String): Frame {
            return Frame()
        }
    }
    """
    assert not _rendered(source)


def test_rejects_unused_property_lambda_after_expression_helper() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun previewOnly() {
            val x = helper()
        }

        private fun helper(): Int = 42

        private val unusedRenderer = {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert not _rendered(source)


def test_rejects_non_rendering_expression_before_unrelated_rendering_function() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun previewOnly() = helper(context)

        private fun helper(context: Context): Int = 0

        private fun unused() {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert not _rendered(source)


def test_ignores_string_and_comment_mentions_of_render() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun previewOnly() {
            // QuestCountdownWidget.render(context)
            val note = "QuestCountdownWidget.render(context)"
        }
    }
    """
    assert not _rendered(source)


def test_accepts_named_call_when_competing_overload_lacks_required_param() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            drawWidget(context = context, compact = true)
        }

        private fun drawWidget(context: Context, compact: Boolean): Frame {
            QuestCountdownWidget.render(context)
            return Frame()
        }

        private fun drawWidget(context: Context, label: String, compact: Boolean = false): Frame {
            return Frame()
        }
    }
    """
    assert _rendered(source)


def test_accepts_named_call_to_optional_param_when_competing_overload_requires_another() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            helper(optional = 1)
        }

        private fun helper(optional: Int) {
            QuestCountdownWidget.render(context)
        }

        private fun helper(optional: Int = 0, required: Int) {
        }
    }
    """
    assert _rendered(source)


def test_prefers_overload_requiring_fewer_defaults_when_bound_types_match() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            drawWidget(context)
        }

        private fun drawWidget(context: Context): Frame {
            QuestCountdownWidget.render(context)
            return Frame()
        }

        private fun drawWidget(context: Context, preview: Boolean = false): Frame {
            return Frame()
        }
    }
    """
    assert _rendered(source)


def test_stays_conservative_when_defaulted_overload_has_different_bound_type() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun previewOnly() {
            drawWidget(arg)
        }

        private fun drawWidget(context: Context): Frame {
            QuestCountdownWidget.render(context)
            return Frame()
        }

        private fun drawWidget(label: String, preview: Boolean = false): Frame {
            return Frame()
        }
    }
    """
    assert not _rendered(source)


def test_preserves_triple_quoted_string_arguments() -> None:
    sole_arg = '''
    class CountdownWidgetTest {
        @Test fun previewOnly() {
            helper("""text""")
        }

        private fun helper() {
            QuestCountdownWidget.render(context)
        }

        private fun helper(payload: String) {
        }
    }
    '''
    assert not _rendered(sole_arg)

    middle_arg = '''
    class CountdownWidgetTest {
        @Test fun renders() {
            helper(context, """{}""", true)
        }

        private fun helper(context: Context, payload: String, flag: Boolean) {
            QuestCountdownWidget.render(context)
        }
    }
    '''
    assert _rendered(middle_arg)


def test_splits_arguments_containing_comparisons_without_breaking_generics() -> None:
    comparison_source = """
    class CountdownWidgetTest {
        @Test fun previewOnly() {
            helper(1 < 2, 0)
        }

        private fun helper(flag: Boolean) {
            QuestCountdownWidget.render(context)
        }

        private fun helper(flag: Boolean, mode: Int) {
        }
    }
    """
    assert not _rendered(comparison_source)

    generic_source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            helper(emptyMap<String, Int>(), 0)
        }

        private fun helper(items: Map<String, Int>, mode: Int) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert _rendered(generic_source)


def test_accepts_parenthesis_free_trailing_lambda_calls() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            withWidget {
                assertFits(frame)
            }
        }

        private fun withWidget(block: () -> Unit) {
            QuestCountdownWidget.render(context)
            block()
        }

        private fun assertFits(frame: Frame) {
        }
    }
    """
    assert _rendered(source)


def test_rejects_unused_operator_after_expression_bodied_helper() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun previewOnly() {
            val x = helper()
        }

        private fun helper(): Int = 42

        operator fun invoke() {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert not _rendered(source)


# --- PR #90 review regressions -------------------------------------------------------------


def test_binds_a_positional_argument_after_an_in_order_named_one() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            drawWidget(context = context, 0)
        }

        private fun drawWidget(context: Context, mode: Int) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert _rendered(source)


def test_rejects_a_positional_argument_after_an_out_of_order_named_one() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun previewOnly() {
            drawWidget(mode = 0, context)
        }

        private fun drawWidget(context: Context, mode: Int) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    # Kotlin cannot place a positional argument after a named one that is out of its position.
    assert not _rendered(source)


def test_a_spread_argument_requires_a_vararg_parameter() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            helper(*values)
        }

        private fun helper(value: Int) {
        }

        private fun helper(vararg values: Int) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert _rendered(source)


def test_recognizes_a_call_with_explicit_type_arguments() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            helper<String>("x")
        }

        private fun <T> helper(value: T) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert _rendered(source)


def test_rejects_explicit_type_arguments_that_do_not_match_the_declaration() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun previewOnly() {
            helper<String, Int>("x")
        }

        private fun <T> helper(value: T) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert not _rendered(source)


def test_accepts_a_space_before_a_type_argument_list() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            helper(emptyMap <String, Int>(), 0)
        }

        private fun helper(items: Map<String, Int>, mode: Int) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert _rendered(source)


def test_accepts_a_generic_type_check_before_a_boolean_operator() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            helper(payload is Map<*, *> && enabled, 0)
        }

        private fun helper(ok: Boolean, mode: Int) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert _rendered(source)


def test_does_not_rank_generic_overloads_with_different_bounds_together() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun previewOnly() {
            drawWidget("preview")
        }

        private fun <T : CharSequence> drawWidget(value: T, preview: Boolean = false) {
        }

        private fun <T : Number> drawWidget(value: T) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    # A String cannot satisfy the Number bound, so the rendering overload is not applicable.
    assert not _rendered(source)


def test_treats_a_helper_named_get_as_a_call() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            get(context)
        }

        private fun get(context: Context) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert _rendered(source)


def test_does_not_read_an_object_expression_as_a_call() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun previewOnly() {
            val preview = object : Preview {}
        }

        private fun Preview(block: () -> Unit) {
            QuestCountdownWidget.render(context)
            block()
        }
    }
    """
    assert not _rendered(source)


def test_does_not_count_a_call_inside_a_stored_lambda() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun previewOnly() {
            val later = { withWidget {} }
        }

        private fun withWidget(block: () -> Unit) {
            QuestCountdownWidget.render(context)
            block()
        }
    }
    """
    assert not _rendered(source)


def test_does_not_credit_a_qualified_call_it_cannot_resolve() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun previewOnly() {
            Preview().drawWidget(context)
        }

        private fun drawWidget(context: Context) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert not _rendered(source)


def test_credits_a_call_on_this() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            this.drawWidget(context)
        }

        private fun drawWidget(context: Context) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert _rendered(source)


# --- PR #90 second review round -------------------------------------------------------------


def test_a_positional_after_a_spread_stays_in_the_vararg() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            drawWidget(*modes, 0)
        }

        private fun drawWidget(vararg modes: Int) {
            QuestCountdownWidget.render(context)
        }

        private fun drawWidget(vararg modes: Int, mode: Int = 0) {
        }
    }
    """
    assert _rendered(source)


def test_a_later_in_order_name_does_not_reopen_positional_arguments() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun previewOnly() {
            drawWidget(width = 1, height = 2, 3)
        }

        private fun drawWidget(width: Int, height: Int, margin: Int, a: Int = 0, b: Int = 0) {
        }

        private fun drawWidget(f1: Int = 0, width: Int, height: Int, margin: Int) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    # width is declared third in the second overload, so no positional argument may follow it.
    assert not _rendered(source)


def test_counts_a_render_inside_a_stored_lambda_that_is_invoked() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            val capture = { drawWidget(context) }
            capture()
        }

        private fun drawWidget(context: Context) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert _rendered(source)


def test_does_not_credit_a_direct_render_inside_an_uninvoked_callback() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun previewOnly() {
            val later = { QuestCountdownWidget.render(context) }
        }
    }
    """
    assert not _rendered(source)


def test_credits_a_direct_render_inside_an_invoked_callback() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            val later = { QuestCountdownWidget.render(context) }
            later()
        }
    }
    """
    assert _rendered(source)


def test_treats_inline_and_where_bounds_as_the_same_constraint() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            drawWidget("x")
        }

        private fun <T : CharSequence> drawWidget(value: T, preview: Boolean = false) {
        }

        private fun <T> drawWidget(value: T) where T : CharSequence {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert _rendered(source)


def test_counts_type_parameters_not_where_constraints() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            helper<String>("x")
        }

        private fun <T> helper(value: T) where T : CharSequence, T : Comparable<T> {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert _rendered(source)


def test_counts_a_helper_called_as_a_supertype_constructor_argument() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            val preview = object : Preview(drawWidget {}) {}
        }

        private fun drawWidget(block: () -> Unit) {
            QuestCountdownWidget.render(context)
            block()
        }
    }
    """
    assert _rendered(source)


# --- PR #90 third review round --------------------------------------------------------------


def test_reads_a_declaration_with_a_nested_bound() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            helper<Int>(1)
        }

        private fun <T : Comparable<T>> helper(value: T) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert _rendered(source)


def test_rejects_a_spread_that_skips_a_parameter() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun previewOnly() {
            helper(*values)
        }

        private fun helper(mode: Int = 0, vararg values: Int) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    # Kotlin cannot pass a positional argument past a parameter, defaulted or not.
    assert not _rendered(source)


def test_a_named_spread_binds_only_to_a_vararg() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            helper(values = *intArrayOf(1))
        }

        private fun helper(values: IntArray) {
        }

        private fun helper(vararg values: Int) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert _rendered(source)


def test_does_not_read_a_supertype_constructor_as_a_call() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun previewOnly() {
            val preview = object : Preview() {}
        }

        private fun Preview(block: () -> Unit) {
            QuestCountdownWidget.render(context)
            block()
        }
    }
    """
    assert not _rendered(source)


def test_prefers_a_fixed_arity_overload_over_a_vararg_one() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            helper(1)
        }

        private fun helper(value: Int) {
            QuestCountdownWidget.render(context)
        }

        private fun helper(vararg values: Int) {
        }
    }
    """
    assert _rendered(source)


# --- PR #90 fourth review round -------------------------------------------------------------


def test_does_not_credit_a_callback_assigned_after_its_declaration() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun previewOnly() {
            var render: () -> Unit = {}
            render = { drawWidget(context) }
        }

        private fun drawWidget(context: Context) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert not _rendered(source)


def test_does_not_credit_a_callback_replaced_before_it_runs() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun previewOnly() {
            var render = { drawWidget(context) }
            render = {}
            render()
        }

        private fun drawWidget(context: Context) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert not _rendered(source)


def test_does_not_credit_same_named_callbacks_in_different_scopes() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun previewOnly() {
            run { val preview = { drawWidget(context) } }
            run { val preview = {} }
        }

        private fun run(block: () -> Unit) {
            block()
        }

        private fun drawWidget(context: Context) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert not _rendered(source)


def test_does_not_credit_a_local_lambda_when_a_method_of_the_same_name_runs() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun previewOnly() {
            val run = { drawWidget(context) }
            Runnable {}.run()
        }

        private fun drawWidget(context: Context) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert not _rendered(source)


def test_keeps_type_parameter_order_when_comparing_bounds() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun previewOnly() {
            drawWidget<String, Int>("x")
        }

        private fun <U : Number, T : CharSequence> drawWidget(value: T) {
            QuestCountdownWidget.render(context)
        }

        private fun <T : CharSequence, U : Number> drawWidget(value: T, other: U? = null) {
        }
    }
    """
    assert not _rendered(source)


# --- PR #90 fifth review round -------------------------------------------------------------


def test_does_not_credit_a_render_inside_a_property_accessor() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun previewOnly() {
            val preview = object {
                val label: Int get() = drawWidget(context)
            }
        }

        private fun drawWidget(context: Context): Int {
            QuestCountdownWidget.render(context)
            return 0
        }
    }
    """
    assert not _rendered(source)


def test_counts_a_named_lambda_argument_the_helper_invokes() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            seeded(
                context,
                check = { QuestCountdownWidget.render(context) }
            )
        }

        private fun seeded(context: Context, check: () -> Unit) {
            check()
        }
    }
    """
    assert _rendered(source)


def test_an_assignment_inside_an_unexecuted_lambda_does_not_replace_the_callback() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            var draw = { drawWidget(context) }
            val unused = { draw = {} }
            draw()
        }

        private fun drawWidget(context: Context) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert _rendered(source)


def test_counts_a_delegate_factory_argument() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            val preview = object : Preview by makePreview() {}
        }

        private fun makePreview(): Preview {
            QuestCountdownWidget.render(context)
            return Preview()
        }
    }
    """
    assert _rendered(source)


def test_reads_a_where_clause_on_its_own_line() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            helper<String>("x")
        }

        private fun <T> helper(value: T)
            where T : CharSequence {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert _rendered(source)


# --- PR #90 sixth review round -------------------------------------------------------------


def test_a_trailing_callback_selects_the_overload_that_takes_it() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun previewOnly() {
            helper(1) {}
        }

        private fun helper(value: Int) {
            QuestCountdownWidget.render(context)
        }

        private fun helper(value: Int, block: () -> Unit) {
        }
    }
    """
    assert not _rendered(source)


def test_a_trailing_callback_can_be_the_rendering_overload() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            helper(1) {}
        }

        private fun helper(value: Int) {
        }

        private fun helper(value: Int, block: () -> Unit) {
            QuestCountdownWidget.render(context)
            block()
        }
    }
    """
    assert _rendered(source)


def test_an_empty_vararg_does_not_compete_with_a_fixed_parameter() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            drawWidget(context)
        }

        private fun drawWidget(context: Context) {
            QuestCountdownWidget.render(context)
        }

        private fun drawWidget(context: Context, vararg flags: Int) {
        }
    }
    """
    assert _rendered(source)


def test_recovers_a_generic_call_on_this() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            this.helper<String>("x")
        }

        private fun <T> helper(value: T) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert _rendered(source)


def test_an_invoked_setup_callback_can_replace_the_renderer() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun previewOnly() {
            var draw = { drawWidget(context) }
            run { draw = {} }
            draw()
        }

        private fun run(block: () -> Unit) {
            block()
        }

        private fun drawWidget(context: Context) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert not _rendered(source)


def test_a_local_function_bound_does_not_change_the_outer_signature() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            helper<String>("x")
        }

        private fun <T> helper(value: T) {
            fun <U> inner(u: U) where U : Number {
            }
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert _rendered(source)


# --- PR #90 seventh review round -----------------------------------------------------------


def test_a_trailing_lambda_does_not_fit_a_plain_parameter() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            helper(1) {}
        }

        private fun helper(value: Int, block: () -> Unit = {}) {
            QuestCountdownWidget.render(context)
            block()
        }

        private fun helper(value: Int, label: String) {
        }
    }
    """
    assert _rendered(source)


def test_this_inside_a_receiver_lambda_is_not_the_test_class() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun previewOnly() {
            with(preview) { this.filter<String>({ it.isNotEmpty() }) }
        }

        private fun <T> filter(test: (T) -> Boolean) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert not _rendered(source)


def test_a_local_callable_shadows_a_member_of_the_same_name() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun previewOnly() {
            val helper: (Int, () -> Unit) -> Unit = { _, _ -> }
            helper(1) {}
        }

        private fun helper(value: Int, block: () -> Unit) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert not _rendered(source)


def test_an_argument_lambda_counts_only_when_the_callee_calls_it() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            var draw = { drawWidget(context) }
            run { draw = {} }
            draw()
        }

        private fun run(block: () -> Unit) {
        }

        private fun drawWidget(context: Context) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert _rendered(source)


# --- PR #90 eighth review round ------------------------------------------------------------


def test_a_standard_library_scope_function_runs_its_block() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            run { drawWidget(context) }
        }

        private fun drawWidget(context: Context) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert _rendered(source)


def test_a_scope_function_reassignment_replaces_the_renderer() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun previewOnly() {
            var draw = { drawWidget(context) }
            run { draw = {} }
            draw()
        }

        private fun drawWidget(context: Context) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert not _rendered(source)


def test_an_explicit_invoke_calls_the_callback() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            seeded(context) { drawWidget(context) }
        }

        private fun seeded(context: Context, check: () -> Unit) {
            check.invoke()
        }

        private fun drawWidget(context: Context) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert _rendered(source)


def test_a_local_in_a_nested_block_does_not_shadow_the_member() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            run { val drawWidget: (Context) -> Unit = {} }
            drawWidget(context)
        }

        private fun drawWidget(context: Context) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert _rendered(source)


def test_a_this_qualified_call_is_not_shadowed_by_a_local() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            val drawWidget: () -> Unit = {}
            this.drawWidget(context)
        }

        private fun drawWidget(context: Context) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert _rendered(source)


def test_a_callback_counts_only_from_the_selected_overload() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun previewOnly() {
            helper(1) { QuestCountdownWidget.render(context) }
        }

        private fun helper(value: Int, block: () -> Unit) {
        }

        private fun helper(value: Int, other: String = "", block: () -> Unit = {}) {
            block()
        }
    }
    """
    assert not _rendered(source)


# --- PR #90 ninth review round -------------------------------------------------------------


def test_a_nested_local_hides_the_member_inside_its_block() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun previewOnly() {
            run {
                val drawWidget: (Context) -> Unit = {}
                drawWidget(context)
            }
        }

        private fun drawWidget(context: Context) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert not _rendered(source)


def test_a_deferred_callback_invocation_does_not_count() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun previewOnly() {
            seeded(context) { drawWidget(context) }
        }

        private fun seeded(context: Context, check: () -> Unit) {
            val later = { check.invoke() }
        }

        private fun drawWidget(context: Context) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert not _rendered(source)


def test_a_shadowed_run_does_not_run_its_block() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun previewOnly() {
            val run: (() -> Unit) -> Unit = { }
            run { drawWidget(context) }
        }

        private fun drawWidget(context: Context) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert not _rendered(source)


def test_an_unqualified_call_inside_with_is_not_the_test_class() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun previewOnly() {
            with(preview) { drawWidget(context) }
        }

        private fun drawWidget(context: Context) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert not _rendered(source)


def test_a_runnable_parameter_runs_its_lambda() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            seeded(context) { drawWidget(context) }
        }

        private fun seeded(context: Context, block: Runnable) {
            block.run()
        }

        private fun drawWidget(context: Context) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert _rendered(source)


# --- PR #90 tenth review round -------------------------------------------------------------


def test_a_scope_call_on_a_function_value_does_not_invoke_it() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun previewOnly() {
            seeded(context) { drawWidget(context) }
        }

        private fun seeded(context: Context, check: () -> Unit) {
            check.run { }
        }

        private fun drawWidget(context: Context) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert not _rendered(source)


def test_a_lambda_counts_only_when_every_applicable_overload_runs_it() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun previewOnly() {
            helper(context) { drawWidget(context) }
        }

        private fun helper(context: Context, block: () -> Unit) {
        }

        private fun helper(context: Context, block: Runnable) {
            block.run()
        }

        private fun drawWidget(context: Context) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert not _rendered(source)


def test_a_callback_run_inside_another_helper_still_counts() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            outer(context) { drawWidget(context) }
        }

        private fun outer(context: Context, block: () -> Unit) {
            onMain { block() }
        }

        private fun onMain(block: () -> Unit) {
            block()
        }

        private fun drawWidget(context: Context) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert _rendered(source)


def test_a_local_declared_after_the_call_does_not_hide_the_member() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            drawWidget(context)
            val drawWidget: (Context) -> Unit = {}
        }

        private fun drawWidget(context: Context) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert _rendered(source)


def test_a_local_function_hides_only_a_call_it_accepts() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            fun drawWidget() { }
            drawWidget(context)
        }

        private fun drawWidget(context: Context) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert _rendered(source)


def test_a_declared_with_helper_does_not_introduce_a_receiver() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            with(context) { drawWidget(context) }
        }

        private fun with(context: Context, block: () -> Unit) {
            block()
        }

        private fun drawWidget(context: Context) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert _rendered(source)


def test_a_qualified_runnable_parameter_runs_its_lambda() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            seeded(context) { drawWidget(context) }
        }

        private fun seeded(context: Context, block: java.lang.Runnable) {
            block.run()
        }

        private fun drawWidget(context: Context) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert _rendered(source)


# --- PR #90 eleventh review round ----------------------------------------------------------


def test_a_declared_run_deep_in_a_chain_is_not_the_standard_function() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun previewOnly() {
            level1(context) { drawWidget(context) }
        }

        private fun level1(context: Context, block: () -> Unit) {
            level2 { block() }
        }

        private fun level2(block: () -> Unit) {
            level3 { block() }
        }

        private fun level3(block: () -> Unit) {
            run { block() }
        }

        private fun run(block: () -> Unit) {
        }

        private fun drawWidget(context: Context) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert not _rendered(source)


def test_a_rendering_chain_still_counts_through_three_helpers() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            level1(context) { drawWidget(context) }
        }

        private fun level1(context: Context, block: () -> Unit) {
            level2 { block() }
        }

        private fun level2(block: () -> Unit) {
            level3 { block() }
        }

        private fun level3(block: () -> Unit) {
            block()
        }

        private fun drawWidget(context: Context) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert _rendered(source)


# --- PR #90 twelfth review round -----------------------------------------------------------


def test_a_recursive_helper_that_invokes_in_its_base_case_still_counts() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun renders() {
            walk(2) { drawWidget(context) }
        }

        private fun walk(depth: Int, block: () -> Unit) {
            if (depth == 0) {
                block()
            } else {
                walk(depth - 1) { block() }
            }
        }

        private fun drawWidget(context: Context) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert _rendered(source)


def test_a_recursive_helper_that_never_invokes_does_not_count() -> None:
    source = """
    class CountdownWidgetTest {
        @Test fun previewOnly() {
            walk(2) { drawWidget(context) }
        }

        private fun walk(depth: Int, block: () -> Unit) {
            if (depth == 0) {
                return
            } else {
                walk(depth - 1) { block() }
            }
        }

        private fun drawWidget(context: Context) {
            QuestCountdownWidget.render(context)
        }
    }
    """
    assert not _rendered(source)
