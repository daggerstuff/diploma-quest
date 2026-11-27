package com.diplomaquest.nativeapp

import androidx.compose.ui.test.SemanticsNodeInteractionsProvider
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.printToString

/**
 * The connected runner reports only the failure text: nothing the instrumentation process writes
 * to stdout reaches the run log or the XML report, so a diagnostic survives only inside an
 * exception message. A journey run on 2026-11-25 left its waitText trees in neither place.
 * The tail is kept, where the deepest failing nodes are, bounded to a size the report retains.
 */
internal fun SemanticsNodeInteractionsProvider.treeTail(limit: Int = 6_000): String {
    val tree = runCatching { onRoot(useUnmergedTree = true).printToString() }.getOrNull() ?: return "no tree"
    if (tree.length <= limit) return tree
    return "... ${tree.length - limit} earlier characters omitted\n" + tree.takeLast(limit)
}

internal fun Throwable.hasTree(): Boolean = generateSequence(this) { it.cause }.any { it.message?.contains("\nTREE\n") == true }

/**
 * Wrap [failure] with [detail], capturing [treeTail] only if the cause chain does not already carry
 * a tree snapshot taken closer to the failing assertion.
 */
internal fun SemanticsNodeInteractionsProvider.withTree(
    detail: String,
    failure: Throwable
): AssertionError =
    if (failure.hasTree()) {
        AssertionError(detail, failure)
    } else {
        AssertionError("$detail\nTREE\n${treeTail()}", failure)
    }
