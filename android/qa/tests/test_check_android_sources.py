"""Regression tests for android/qa/check_android_sources.py."""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import check_android_sources


def _rendered(source: str) -> bool:
    functions = check_android_sources.declared_functions(source)
    return any(
        check_android_sources.reaches_widget_render(functions, name)
        for name in check_android_sources.test_names(source)
    )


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
