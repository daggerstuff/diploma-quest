"""Regression tests for the widget coverage rule in the source gate."""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from check_android_sources import renders_widget

SUITE = (
    Path(__file__).resolve().parents[2]
    / "app/src/androidTest/java/com/diplomaquest/nativeapp/CountdownWidgetTest.kt"
).read_text()


def test_the_shipped_suite_renders_the_widget() -> None:
    assert renders_widget(SUITE)


def test_a_dropped_render_call_is_rejected() -> None:
    assert not renders_widget(SUITE.replace("QuestCountdownWidget.render(context)", "FrameLayout(context)"))


def test_a_comment_mention_is_not_a_call() -> None:
    assert not renders_widget("// QuestCountdownWidget.render(context)\nval frame = 1\n")


def test_a_string_mention_is_not_a_call() -> None:
    assert not renders_widget('val note = "QuestCountdownWidget.render(context)"\n')


def test_a_call_on_another_receiver_is_not_the_widget() -> None:
    assert not renders_widget("val root = Preview.render(context)\n")


def test_a_call_spanning_lines_is_recognised() -> None:
    assert renders_widget("val root = QuestCountdownWidget.render(\n    context,\n)\n")


def test_an_empty_source_renders_nothing() -> None:
    assert not renders_widget("")


def test_a_line_break_before_the_member_access_dot_is_recognised() -> None:
    assert renders_widget("val root = QuestCountdownWidget\n    .render(context)\n")
