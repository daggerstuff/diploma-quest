package com.diplomaquest.nativeapp

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Coffee
import androidx.compose.material.icons.filled.LocalFireDepartment
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Timer
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.diplomaquest.nativeapp.ui.theme.BodyFontFamily
import com.diplomaquest.nativeapp.ui.theme.DisplayFontFamily
import com.diplomaquest.nativeapp.ui.theme.EllieMascot
import com.diplomaquest.nativeapp.ui.theme.PixelFontFamily
import com.diplomaquest.nativeapp.ui.theme.QuestCard
import com.diplomaquest.nativeapp.ui.theme.QuestColors
import org.json.JSONObject
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

@Composable
fun StudyStreakCard(
    streak: JSONObject,
    modifier: Modifier = Modifier
) {
    val current = streak.optInt("current", 0).toLong()
    val best = streak.optInt("best", 0).toLong()
    val studiedToday = streak.optBoolean("studiedToday", false)
    val atRisk = streak.optBoolean("streakAtRisk", false)
    val accent =
        when {
            studiedToday -> QuestColors.Mint
            atRisk -> QuestColors.Gold
            else -> QuestColors.Muted
        }
    val status =
        when {
            studiedToday -> "STUDIED TODAY"
            atRisk -> "KEEP IT ALIVE"
            else -> "START TODAY"
        }
    val cycleDayCount =
        when {
            current <= 0L -> 0
            current % 7L == 0L -> 7
            else -> (current % 7L).toInt()
        }
    val accessibility =
        buildString {
            append("$current day study streak. Best streak $best days. ")
            append(
                if (studiedToday) {
                    "Completed for today."
                } else if (atRisk) {
                    "Study today to extend your streak."
                } else {
                    "Complete a study activity to start a new streak."
                }
            )
        }
    QuestCard(modifier = modifier.semantics { stateDescription = accessibility }) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Box(
                    Modifier.size(42.dp).background(QuestColors.InkBg, RoundedCornerShape(12.dp)).border(1.dp, accent.copy(alpha = 0.65f), RoundedCornerShape(12.dp)),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(Icons.Default.LocalFireDepartment, contentDescription = null, tint = accent, modifier = Modifier.size(24.dp))
                }
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text("$current Day Streak", fontFamily = DisplayFontFamily, fontWeight = FontWeight.Bold, fontSize = 18.sp, color = if (current > 0) QuestColors.Gold else QuestColors.LockFg)
                    Text("Best: $best day${if (best == 1L) "" else "s"}", color = QuestColors.LockMuted, fontSize = 12.sp)
                }
            }
            Box(
                Modifier.background(QuestColors.InkBg.copy(alpha = 0.7f), RoundedCornerShape(999.dp)).border(1.dp, accent.copy(alpha = 0.6f), RoundedCornerShape(999.dp)).padding(horizontal = 10.dp, vertical = 4.dp)
            ) {
                Text(status, fontFamily = PixelFontFamily, fontSize = 7.sp, color = accent)
            }
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
            for (day in 1..7) {
                val filled = day <= cycleDayCount
                Box(
                    Modifier
                        .weight(1f)
                        .height(18.dp)
                        .background(if (filled) accent else QuestColors.InkBg.copy(alpha = 0.6f), RoundedCornerShape(999.dp))
                        .border(1.dp, if (filled) accent else QuestColors.GlassLine, RoundedCornerShape(999.dp)),
                    contentAlignment = Alignment.Center
                ) {
                    Text(if (day == 7) "★" else "$day", fontFamily = PixelFontFamily, fontSize = 8.sp, color = if (filled) QuestColors.InkBg else QuestColors.LockMuted)
                }
            }
        }
        Text(
            when {
                studiedToday -> "Today's study habit is logged. Come back tomorrow to grow the streak."
                atRisk -> "Study today to keep your $current day streak alive."
                else -> "Study on consecutive days for up to +50 bonus XP and weekly coin chests."
            },
            color = if (atRisk) QuestColors.Gold else QuestColors.Muted,
            fontSize = 12.sp,
            fontWeight = if (atRisk) FontWeight.SemiBold else FontWeight.Normal
        )
    }
}

@Composable
fun CharacterXpBar(
    characterState: CharacterLevelState,
    latestActivity: JSONObject?,
    modifier: Modifier = Modifier,
    pendingSessionXp: Long? = null,
) {
    val latestSessionXp = latestActivity?.optInt("xp", 0)?.toLong() ?: 0L
    val segments = CharacterProgression.computeBarSegments(characterState, latestSessionXp)
    val animatedBase by animateFloatAsState(segments.baseFraction, animationSpec = spring(stiffness = Spring.StiffnessMediumLow), label = "xp-base-fill")
    val animatedTotal by animateFloatAsState(segments.totalFraction, animationSpec = spring(stiffness = Spring.StiffnessMediumLow), label = "xp-total-fill")
    val sessionLabel =
        when (latestActivity?.optString("kind").orEmpty()) {
            "focus" -> "Study session"
            "module" -> "Module practice"
            "weekly" -> "Mystery vault"
            "course" -> "Course credit"
            else -> "Study progress"
        }
    val accessibility =
        buildString {
            append("Level ${characterState.level} ${characterState.rankTitle}. ")
            append("${characterState.xpIntoLevel} of ${characterState.xpRequiredForNextLevel} XP toward level ${characterState.level + 1}.")
        }
    Column(modifier = modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Box(
                    Modifier.background(QuestColors.Gold, RoundedCornerShape(999.dp)).padding(horizontal = 10.dp, vertical = 4.dp)
                ) {
                    Text("LV ${characterState.level}", fontFamily = PixelFontFamily, fontSize = 8.sp, color = QuestColors.InkBg)
                }
                Text(characterState.rankTitle.uppercase(), fontFamily = PixelFontFamily, fontSize = 9.sp, color = QuestColors.CreamTitle)
            }
            if (latestSessionXp > 0L) {
                Box(
                    Modifier.background(QuestColors.InkBg.copy(alpha = 0.7f), RoundedCornerShape(999.dp)).border(1.dp, QuestColors.Mint.copy(alpha = 0.6f), RoundedCornerShape(999.dp)).padding(horizontal = 9.dp, vertical = 4.dp)
                ) {
                    Text("+$latestSessionXp XP", fontFamily = PixelFontFamily, fontSize = 8.sp, color = QuestColors.Mint)
                }
            } else if (pendingSessionXp != null) {
                Box(
                    Modifier.background(QuestColors.InkBg.copy(alpha = 0.7f), RoundedCornerShape(999.dp)).border(1.dp, QuestColors.BrightPurple.copy(alpha = 0.6f), RoundedCornerShape(999.dp)).padding(horizontal = 9.dp, vertical = 4.dp)
                ) {
                    Text("+$pendingSessionXp XP NEXT", fontFamily = PixelFontFamily, fontSize = 8.sp, color = QuestColors.BrightPurple)
                }
            }
        }
        Box(
            Modifier
                .fillMaxWidth()
                .height(22.dp)
                .clip(RoundedCornerShape(999.dp))
                .background(QuestColors.InkBg.copy(alpha = 0.65f))
                .border(1.dp, QuestColors.GlassLine, RoundedCornerShape(999.dp))
                .semantics { stateDescription = accessibility },
            contentAlignment = Alignment.Center
        ) {
            Canvas(Modifier.fillMaxSize()) {
                val barWidth = size.width
                val barHeight = size.height
                val baseWidth = (barWidth * animatedBase).coerceIn(0f, barWidth)
                val totalWidth = (barWidth * animatedTotal).coerceIn(baseWidth, barWidth)
                if (baseWidth > 0f) {
                    drawRect(
                        QuestColors.Gold,
                        androidx.compose.ui.geometry.Offset.Zero,
                        androidx.compose.ui.geometry
                            .Size(baseWidth, barHeight)
                    )
                }
                if (totalWidth > baseWidth) {
                    drawRect(
                        QuestColors.Mint,
                        androidx.compose.ui.geometry
                            .Offset(baseWidth, 0f),
                        androidx.compose.ui.geometry
                            .Size(totalWidth - baseWidth, barHeight)
                    )
                }
                if (totalWidth > 0f) {
                    drawRect(
                        androidx.compose.ui.graphics.Color.White
                            .copy(alpha = 0.22f),
                        androidx.compose.ui.geometry.Offset.Zero,
                        androidx.compose.ui.geometry
                            .Size(totalWidth, barHeight * 0.22f)
                    )
                }
                for (i in 1 until 10) {
                    val x = barWidth * (i / 10f)
                    drawLine(
                        QuestColors.InkBg.copy(alpha = 0.65f),
                        androidx.compose.ui.geometry
                            .Offset(x, 0f),
                        androidx.compose.ui.geometry
                            .Offset(x, barHeight),
                        strokeWidth = 2.dp.toPx()
                    )
                }
            }
            Text(
                "${characterState.xpIntoLevel} / ${characterState.xpRequiredForNextLevel} XP",
                fontFamily = PixelFontFamily,
                fontSize = 9.sp,
                color = QuestColors.Cream,
                modifier =
                    Modifier
                        .background(QuestColors.InkBg.copy(alpha = 0.82f), RoundedCornerShape(999.dp))
                        .padding(horizontal = 8.dp, vertical = 1.dp)
            )
        }
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
            Text(
                when {
                    latestSessionXp > 0L -> "Last: $sessionLabel (+$latestSessionXp XP)"
                    pendingSessionXp != null -> "Session active (+$pendingSessionXp XP base on finish)"
                    else -> "Complete a study session to earn XP"
                },
                color = if (latestSessionXp > 0L) QuestColors.Mint else QuestColors.Muted,
                fontSize = 12.sp,
                fontWeight = if (latestSessionXp > 0L) FontWeight.SemiBold else FontWeight.Normal,
                modifier = Modifier.weight(1f)
            )
            Text("${characterState.xpRemainingToNextLevel} XP to LV ${characterState.level + 1}", color = QuestColors.Muted, fontSize = 12.sp)
        }
    }
}

@Composable
fun LevelUpDialog(
    outcome: StudySessionOutcome,
    streak: JSONObject?,
    onDismiss: () -> Unit
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = QuestColors.RoomMid,
        shape = RoundedCornerShape(22.dp),
        title = {
            Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.fillMaxWidth()) {
                EllieMascot("celebrate", Modifier.size(96.dp), "Ellie celebrating your new level")
                Spacer(Modifier.height(8.dp))
                Text(if (outcome.didRankUp) "RANK & LEVEL MILESTONE" else "LEVEL UP MILESTONE", fontFamily = PixelFontFamily, fontSize = 9.sp, color = QuestColors.Mint)
            }
        },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Box(Modifier.background(QuestColors.InkBg, RoundedCornerShape(999.dp)).border(1.dp, QuestColors.GlassLine, RoundedCornerShape(999.dp)).padding(horizontal = 12.dp, vertical = 6.dp)) {
                        Text("LV ${outcome.previousState.level}", fontFamily = PixelFontFamily, fontSize = 10.sp, color = QuestColors.LockMuted)
                    }
                    Text("→", fontFamily = DisplayFontFamily, fontSize = 16.sp, color = QuestColors.Gold)
                    Box(Modifier.background(QuestColors.Gold, RoundedCornerShape(999.dp)).padding(horizontal = 14.dp, vertical = 7.dp)) {
                        Text("LV ${outcome.updatedState.level}", fontFamily = PixelFontFamily, fontSize = 12.sp, color = QuestColors.InkBg)
                    }
                }
                Text(outcome.updatedState.rankTitle, fontFamily = DisplayFontFamily, fontSize = 22.sp, fontWeight = FontWeight.Bold, color = QuestColors.CreamTitle)
                if (outcome.didRankUp) {
                    Box(Modifier.background(QuestColors.InkBg, RoundedCornerShape(999.dp)).border(1.dp, QuestColors.Mint.copy(alpha = 0.65f), RoundedCornerShape(999.dp)).padding(horizontal = 10.dp, vertical = 5.dp)) {
                        Text("NEW RANK UNLOCKED", fontFamily = PixelFontFamily, fontSize = 8.sp, color = QuestColors.Mint)
                    }
                }
                Text("+${outcome.xpGained} XP earned · ${outcome.updatedState.totalXp} total XP", color = QuestColors.Mint, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                if (outcome.coinsGained > 0L) Text("+${outcome.coinsGained} coins saved", color = QuestColors.Gold, fontSize = 12.sp)
                streak?.takeIf { it.optInt("current", 0) > 0 }?.let {
                    Text("Daily streak: ${it.optInt("current")} day${if (it.optInt("current") == 1) "" else "s"}", color = QuestColors.Gold, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                }
                Text("${outcome.updatedState.xpIntoLevel}/${outcome.updatedState.xpRequiredForNextLevel} XP toward Level ${outcome.updatedState.level + 1}", color = QuestColors.Muted, fontSize = 12.sp)
            }
        },
        confirmButton = {
            TextButton(onClick = onDismiss) { Text("Keep questing!", color = QuestColors.Gold, fontWeight = FontWeight.Bold) }
        }
    )
}

// The session-complete beat, matching the web popup: Ellie celebrates with the server's
// payout numbers. The pose pops in once unless the system animator scale is off, in which
// case it renders settled - the same reduced-motion switch the arcade uses.
@Composable
fun FocusCelebrationDialog(
    celebration: FocusCelebration,
    onDismiss: () -> Unit
) {
    val context = LocalContext.current
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    var foreground by remember { mutableStateOf(lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) }
    DisposableEffect(lifecycle) {
        val observer = LifecycleEventObserver { _, _ -> foreground = lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED) }
        lifecycle.addObserver(observer)
        onDispose { lifecycle.removeObserver(observer) }
    }
    val reduceMotion =
        remember(foreground) {
            android.provider.Settings.Global.getFloat(
                context.contentResolver,
                android.provider.Settings.Global.ANIMATOR_DURATION_SCALE,
                1f
            ) == 0f
        }
    val pop = remember { Animatable(if (reduceMotion) 1f else 0f) }
    LaunchedEffect(reduceMotion) {
        if (reduceMotion) {
            pop.snapTo(1f)
        } else if (pop.value < 1f) {
            pop.animateTo(1f, spring(dampingRatio = Spring.DampingRatioMediumBouncy, stiffness = Spring.StiffnessLow))
        }
    }
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = QuestColors.RoomMid,
        shape = RoundedCornerShape(22.dp),
        title = {
            Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.fillMaxWidth()) {
                EllieMascot(
                    "celebrate",
                    Modifier
                        .size(96.dp)
                        .graphicsLayer {
                            alpha = pop.value.coerceIn(0f, 1f)
                            val scale = 0.88f + 0.12f * pop.value
                            scaleX = scale
                            scaleY = scale
                        },
                    "Ellie celebrates your finished session",
                    motionEnabled = !reduceMotion
                )
                Spacer(Modifier.height(8.dp))
                Text("TIMED SESSION COMPLETE!", fontFamily = PixelFontFamily, fontSize = 9.sp, color = QuestColors.Mint)
            }
        },
        text = {
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                modifier = Modifier.fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                celebration.parts.forEach { part ->
                    Text(
                        part,
                        color = QuestColors.Gold,
                        fontFamily = DisplayFontFamily,
                        fontSize = 18.sp,
                        fontWeight = FontWeight.Bold,
                        textAlign = TextAlign.Center
                    )
                }
            }
        },
        confirmButton = {
            TextButton(onClick = onDismiss) { Text("Continue adventure", color = QuestColors.Gold, fontWeight = FontWeight.Bold) }
        }
    )
}

@Composable
fun FocusTimerCard(
    state: FocusTimerState,
    courses: List<JSONObject>,
    focusSessionsLogged: Int,
    working: Boolean,
    onSelectPreset: (FocusPreset) -> Unit,
    onSelectCourse: (String) -> Unit,
    onStartFocus: () -> Unit,
    onPause: () -> Unit,
    onResume: () -> Unit,
    onReset: () -> Unit,
    onSkipBreak: () -> Unit,
    modifier: Modifier = Modifier
) {
    var courseDropdownOpen by remember { mutableStateOf(false) }
    val animatedSweep by animateFloatAsState(state.progressFraction, animationSpec = spring(stiffness = Spring.StiffnessLow), label = "focus-dial")
    val phaseBadge =
        when (state.phase) {
            FocusPhase.IDLE -> "READY"
            FocusPhase.FOCUS_RUNNING -> "FOCUSING"
            FocusPhase.FOCUS_PAUSED -> "PAUSED"
            FocusPhase.SAVING -> "SAVING"
            FocusPhase.BREAK_RUNNING -> "SHORT BREAK"
            FocusPhase.BREAK_PAUSED -> "BREAK PAUSED"
        }
    val dialColor =
        when {
            state.isBreakActive -> QuestColors.Mint
            state.phase == FocusPhase.SAVING -> QuestColors.Sky
            state.isFocusActive -> QuestColors.Gold
            else -> QuestColors.BrightPurple
        }
    val selectedCourseLabel =
        courses
            .firstOrNull { it.string("id") == state.selectedCourseId }
            ?.let { "${it.string("id")} · ${it.string("name")}" }
            ?: "General study session"

    QuestCard(modifier = modifier.testTag("focus_timer_card")) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Icon(if (state.isBreakActive) Icons.Default.Coffee else Icons.Default.Timer, contentDescription = null, tint = QuestColors.Gold, modifier = Modifier.size(18.dp))
                Text("FOCUS TIMER", fontFamily = PixelFontFamily, color = QuestColors.Gold, fontSize = 10.sp)
            }
            Box(Modifier.background(QuestColors.InkBg.copy(alpha = 0.7f), RoundedCornerShape(999.dp)).border(1.dp, dialColor.copy(alpha = 0.65f), RoundedCornerShape(999.dp)).padding(horizontal = 10.dp, vertical = 4.dp)) {
                Text(phaseBadge, fontFamily = PixelFontFamily, fontSize = 7.sp, color = dialColor)
            }
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FocusPreset.entries.forEach { preset ->
                FilterChip(
                    selected = state.preset == preset,
                    enabled = state.phase == FocusPhase.IDLE,
                    onClick = { onSelectPreset(preset) },
                    label = { Text(preset.label, fontSize = 12.sp) },
                    modifier = Modifier.weight(1f).testTag("focus_preset_${preset.minutes}")
                )
            }
        }
        if (state.phase == FocusPhase.IDLE) {
            Box {
                OutlinedButton(onClick = { courseDropdownOpen = true }, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("focus_course_selector")) {
                    Text("Course tag: $selectedCourseLabel", maxLines = 1)
                }
                DropdownMenu(expanded = courseDropdownOpen, onDismissRequest = { courseDropdownOpen = false }) {
                    DropdownMenuItem(text = { Text("General study session") }, onClick = {
                        onSelectCourse("")
                        courseDropdownOpen = false
                    })
                    courses.forEach { course ->
                        DropdownMenuItem(
                            text = { Text("${course.string("id")} · ${course.string("name")}") },
                            onClick = {
                                onSelectCourse(course.string("id"))
                                courseDropdownOpen = false
                            }
                        )
                    }
                }
            }
        } else if (state.selectedCourseId.isNotEmpty()) {
            Text("Studying: $selectedCourseLabel", color = QuestColors.Mint, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
        }
        Box(Modifier.fillMaxWidth().padding(vertical = 4.dp), contentAlignment = Alignment.Center) {
            Box(
                Modifier.size(182.dp).semantics { stateDescription = "$phaseBadge ${state.formattedRemaining} remaining" },
                contentAlignment = Alignment.Center
            ) {
                Canvas(Modifier.fillMaxSize()) {
                    val strokePx = 11.dp.toPx()
                    val inset = strokePx / 2f + 6.dp.toPx()
                    val arcSize = Size(size.width - inset * 2f, size.height - inset * 2f)
                    val topLeft = Offset(inset, inset)
                    val center = Offset(size.width / 2f, size.height / 2f)
                    val radius = arcSize.width / 2f
                    drawArc(QuestColors.InkDeep, -90f, 360f, false, topLeft, arcSize, style = Stroke(width = strokePx))
                    for (i in 0 until 12) {
                        val angle = ((i * 30f - 90f) * PI / 180.0).toFloat()
                        val inner = radius - strokePx * 0.85f
                        val outer = radius + strokePx * 0.25f
                        drawLine(
                            QuestColors.GoldDeep.copy(alpha = 0.6f),
                            Offset(center.x + cos(angle) * inner, center.y + sin(angle) * inner),
                            Offset(center.x + cos(angle) * outer, center.y + sin(angle) * outer),
                            strokeWidth = 2.dp.toPx()
                        )
                    }
                    if (animatedSweep > 0.002f) {
                        drawArc(dialColor, -90f, 360f * animatedSweep, false, topLeft, arcSize, style = Stroke(width = strokePx, cap = StrokeCap.Butt))
                    }
                }
                Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(state.formattedRemaining, fontFamily = DisplayFontFamily, fontWeight = FontWeight.ExtraBold, fontSize = 28.sp, color = QuestColors.LockFg, modifier = Modifier.testTag("focus_countdown_text"))
                    Text(
                        if (state.isBreakActive) "5m recharge break" else "+${state.preset.xpReward} XP · up to ${state.preset.coinReward} coins",
                        color = dialColor,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                    if (state.isFocusActive) Text("Studied ${state.formattedElapsedStudy}", color = QuestColors.LockMuted, fontSize = 11.sp)
                }
            }
        }
        when (state.phase) {
            FocusPhase.IDLE -> {
                Button(
                    enabled = !working,
                    onClick = onStartFocus,
                    shape = RoundedCornerShape(999.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = QuestColors.Gold, contentColor = QuestColors.InkBg),
                    modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("start_focus_button")
                ) {
                    Icon(Icons.Default.PlayArrow, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("Start ${state.preset.minutes}m focus", fontFamily = BodyFontFamily, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                }
            }

            FocusPhase.FOCUS_RUNNING, FocusPhase.BREAK_RUNNING -> {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(onClick = onPause, modifier = Modifier.weight(1f).heightIn(min = 48.dp).testTag("pause_focus_button")) {
                        Icon(Icons.Default.Pause, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Pause")
                    }
                    OutlinedButton(onClick = if (state.isBreakActive) onSkipBreak else onReset, modifier = Modifier.weight(1f).heightIn(min = 48.dp).testTag("cancel_focus_button")) {
                        Icon(Icons.Default.Refresh, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(6.dp))
                        Text(if (state.isBreakActive) "Skip break" else "Reset")
                    }
                }
            }

            FocusPhase.FOCUS_PAUSED, FocusPhase.BREAK_PAUSED -> {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(onClick = onResume, modifier = Modifier.weight(1f).heightIn(min = 48.dp).testTag("resume_focus_button")) {
                        Icon(Icons.Default.PlayArrow, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Resume")
                    }
                    OutlinedButton(onClick = if (state.isBreakActive) onSkipBreak else onReset, modifier = Modifier.weight(1f).heightIn(min = 48.dp).testTag("cancel_focus_button")) {
                        Icon(Icons.Default.Refresh, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(6.dp))
                        Text(if (state.isBreakActive) "Skip break" else "Reset")
                    }
                }
            }

            FocusPhase.SAVING -> {
                TextButton(enabled = false, onClick = {}, modifier = Modifier.fillMaxWidth()) {
                    Text("Saving your study session to the server...")
                }
            }
        }
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
            Text("Rewards are saved by the server when the timer finishes", color = QuestColors.Muted, fontSize = 12.sp, modifier = Modifier.weight(1f))
            Text("$focusSessionsLogged session${if (focusSessionsLogged == 1) "" else "s"} logged", color = QuestColors.Gold, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
        }
    }
}
