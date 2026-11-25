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
