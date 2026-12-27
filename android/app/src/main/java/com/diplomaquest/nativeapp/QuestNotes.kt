package com.diplomaquest.nativeapp

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CardGiftcard
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.EmojiEvents
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.Paid
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.filled.Verified
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.diplomaquest.nativeapp.ui.theme.PixelFontFamily
import com.diplomaquest.nativeapp.ui.theme.QuestColors
import org.json.JSONObject

// The Android half of Quest Notes. Presentation only: the server owns the copy and the
// read/dismiss/clear state, so this panel never decides what a note says or whether it
// still exists — it renders the rows it was handed and reports the player's taps back.
// That is what keeps a clear on the laptop visible here on the next sync.

@Composable
internal fun QuestNotesBell(
    unread: Int,
    expanded: Boolean,
    onClick: () -> Unit
) {
    Box {
        Surface(
            color = if (expanded) QuestColors.Glass else QuestColors.GlassDeep,
            shape = RoundedCornerShape(12.dp),
            border = BorderStroke(1.dp, if (expanded) QuestColors.GlassLineGold else QuestColors.GlassLine),
            modifier =
                Modifier
                    .size(44.dp)
                    .semantics {
                        contentDescription = notificationBellLabel(unread)
                        stateDescription = if (expanded) "Open" else "Closed"
                    }
        ) {
            Box(
                Modifier.fillMaxSize().clickable(onClick = onClick),
                contentAlignment = Alignment.Center
            ) {
                Icon(
                    Icons.Default.Notifications,
                    contentDescription = null,
                    tint = QuestColors.Gold,
                    modifier = Modifier.size(22.dp)
                )
            }
        }
        if (unread > 0) {
            Box(
                Modifier
                    .align(Alignment.TopEnd)
                    .offset(x = 6.dp, y = (-6).dp)
                    .background(QuestColors.Gold, RoundedCornerShape(999.dp))
                    .border(1.dp, QuestColors.InkBg, RoundedCornerShape(999.dp))
                    .padding(horizontal = 4.dp, vertical = 1.dp)
            ) {
                Text(
                    notificationBadgeLabel(unread),
                    fontFamily = PixelFontFamily,
                    fontSize = 8.sp,
                    color = QuestColors.InkDeep
                )
            }
        }
    }
}

@Composable
internal fun QuestNotesPanel(vm: QuestViewModel) {
    val summary = vm.notifications
    val notes = summary.optJSONArray("items").objects()
    Dialog(
        onDismissRequest = vm::closeNotifications,
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Box(
            Modifier
                .fillMaxSize()
                .background(Color(0xB3080614))
                .clickable(
                    interactionSource = remember { MutableInteractionSource() },
                    indication = null,
                    onClick = vm::closeNotifications
                ),
            contentAlignment = Alignment.BottomCenter
        ) {
            Column(
                Modifier
                    .fillMaxWidth()
                    // Bounded so header and footer are measured first and the list only
                    // takes what is left, however short the window.
                    .heightIn(max = 560.dp)
                    .background(
                        Brush.verticalGradient(listOf(QuestColors.Glass, QuestColors.GlassDeep)),
                        RoundedCornerShape(topStart = 20.dp, topEnd = 20.dp)
                    ).border(1.dp, QuestColors.GlassLineGold, RoundedCornerShape(topStart = 20.dp, topEnd = 20.dp))
                    // Swallow taps so closing the panel stays a deliberate outside tap.
                    .clickable(
                        interactionSource = remember { MutableInteractionSource() },
                        indication = null
                    ) {}
            ) {
                Row(
                    Modifier
                        .fillMaxWidth()
                        .background(Color.White.copy(alpha = 0.05f), RoundedCornerShape(topStart = 20.dp, topEnd = 20.dp))
                        .padding(start = 16.dp, end = 4.dp, top = 6.dp, bottom = 6.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        "QUEST NOTES",
                        fontFamily = PixelFontFamily,
                        fontSize = 9.sp,
                        color = QuestColors.Gold,
                        modifier = Modifier.weight(1f)
                    )
                    IconButton(onClick = vm::closeNotifications) {
                        Icon(
                            Icons.Default.Close,
                            contentDescription = "Close quest notes",
                            tint = QuestColors.Muted,
                            modifier = Modifier.size(18.dp)
                        )
                    }
                }
                if (notes.isEmpty()) {
                    Text(
                        "All quiet. Ellie is keeping watch.",
                        color = QuestColors.Muted,
                        fontSize = 13.sp,
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 22.dp)
                    )
                } else {
                    LazyColumn(Modifier.fillMaxWidth().weight(1f, fill = false)) {
                        items(notes, key = { it.optString("id") }) { note ->
                            QuestNoteRow(
                                note = note,
                                onOpen = { vm.openNotification(note) },
                                onDismiss = { vm.dismissNotification(note.optString("id")) }
                            )
                        }
                    }
                }
                Row(
                    Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        if (notes.isEmpty()) "All quiet" else "${notes.size} note${if (notes.size == 1) "" else "s"}",
                        color = QuestColors.Muted,
                        fontSize = 12.sp,
                        modifier = Modifier.weight(1f)
                    )
                    TextButton(onClick = vm::clearNotifications, enabled = notes.isNotEmpty()) {
                        Text("Clear all", fontFamily = PixelFontFamily, fontSize = 9.sp)
                    }
                }
            }
        }
    }
}

@Composable
private fun QuestNoteRow(
    note: JSONObject,
    onOpen: () -> Unit,
    onDismiss: () -> Unit
) {
    val tone = notificationToneColor(note.optString("tone"))
    Row(
        Modifier
            .fillMaxWidth()
            .drawBehind { drawRect(color = tone, size = Size(6.dp.toPx(), size.height)) }
            .clickable(onClick = onOpen)
            .padding(start = 14.dp, end = 4.dp, top = 8.dp, bottom = 8.dp),
        verticalAlignment = Alignment.Top,
        horizontalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Icon(
            notificationMark(note.optString("kind")),
            contentDescription = null,
            tint = tone,
            modifier = Modifier.padding(top = 2.dp).size(20.dp)
        )
        Column(Modifier.weight(1f)) {
            Text(
                note.optString("title"),
                fontFamily = PixelFontFamily,
                fontSize = 8.sp,
                lineHeight = 14.sp,
                color = QuestColors.Gold,
                fontWeight = FontWeight.Normal
            )
            Spacer(Modifier.height(4.dp))
            Text(note.optString("body"), color = QuestColors.Cream, fontSize = 13.sp, lineHeight = 18.sp)
            Spacer(Modifier.height(4.dp))
            Text(
                buildString {
                    append(notificationAge(note.optString("created")))
                    if (!note.optBoolean("read")) append(" · new")
                },
                color = QuestColors.Muted,
                fontSize = 11.sp
            )
        }
        IconButton(onClick = onDismiss, modifier = Modifier.size(44.dp)) {
            Icon(
                Icons.Default.Close,
                contentDescription = "Dismiss ${note.optString("title")}",
                tint = QuestColors.Muted,
                modifier = Modifier.size(15.dp)
            )
        }
    }
}

/** Tone is semantic on the server, so the colour is chosen here rather than sent as one. */
internal fun notificationToneColor(tone: String): Color =
    when (tone) {
        "good" -> QuestColors.Mint
        "warn" -> QuestColors.Gold
        "celebrate" -> QuestColors.BrightPurple
        else -> QuestColors.Sky
    }

/** One mark per kind, mirroring the hand-drawn set the web panel uses. */
internal fun notificationMark(kind: String): ImageVector =
    when (kind) {
        "week-funded" -> Icons.Default.Paid
        "weekly-goal-partial" -> Icons.Default.Paid
        "evidence-accepted", "schedule-verified" -> Icons.Default.Verified
        "evidence-rejected", "schedule-flagged" -> Icons.Default.Warning
        "reward-redeemed" -> Icons.Default.CardGiftcard
        "reward-fulfilled", "milestone-reached" -> Icons.Default.EmojiEvents
        "birthday-claimed", "birthday-wish" -> Icons.Default.Favorite
        else -> Icons.Default.Star
    }
