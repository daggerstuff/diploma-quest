package com.diplomaquest.nativeapp

import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.LifecycleResumeEffect
import com.diplomaquest.nativeapp.ui.theme.DisplayFontFamily
import com.diplomaquest.nativeapp.ui.theme.EllieClues
import com.diplomaquest.nativeapp.ui.theme.EllieMascot
import com.diplomaquest.nativeapp.ui.theme.Header
import com.diplomaquest.nativeapp.ui.theme.LocalNewYearMode
import com.diplomaquest.nativeapp.ui.theme.PixelFontFamily
import com.diplomaquest.nativeapp.ui.theme.QuestCard
import com.diplomaquest.nativeapp.ui.theme.QuestColors
import com.diplomaquest.nativeapp.ui.theme.StatCard
import kotlinx.coroutines.delay
import org.json.JSONArray
import org.json.JSONObject
import java.time.Duration
import java.time.Instant
import java.util.Locale
import kotlin.math.roundToInt

private fun seasonalHints(vm: QuestViewModel): JSONArray {
    val merged = JSONArray()
    vm.state.optJSONObject("newyear")?.optJSONArray("hints")?.let { arr ->
        for (i in 0 until arr.length()) merged.put(arr.optString(i))
    }
    vm.birthday.optJSONArray("hints")?.let { arr ->
        for (i in 0 until arr.length()) merged.put(arr.optString(i))
    }
    return merged
}

@Composable internal fun HomeScreen(vm: QuestViewModel) {
    val player = vm.state.optJSONObject("player")
    val xp = player.int("xp")
    val coins = player.int("coins")
    val credits = player?.optDouble("credits", 0.0) ?: 0.0
    val newyear = LocalNewYearMode.current
    val newyearStatus = remember(vm.state) { vm.state.optJSONObject("newyear") }
    val newyearGreeting = newyearStatus?.optString("greeting")?.ifBlank { null } ?: "New Year's Eve, Tay!"
    val hints = remember(vm.state, vm.birthday) { seasonalHints(vm) }
    var hintIndex by rememberSaveable { mutableIntStateOf(0) }
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        item { Header("COMMAND CENTER", if (newyear) "$newyearGreeting One small promise for the year ahead." else "Your next chapter starts here.") }
        item { LockCountdownCard(credits) }
        if (newyearStatus?.optBoolean("active") == true) {
            item { NewYearPromiseCard(vm) }
        }
        if (vm.master || vm.state.optBoolean("onboardingComplete")) {
            item { EllieCompanionCard(vm) }
        }
        if (!vm.master && vm.state.optBoolean("onboardingComplete") && hints.length() > 0) {
            item { EllieClues(hints, hintIndex) { hintIndex = (hintIndex + 1) % hints.length() } }
        }
        item {
            val characterState = CharacterProgression.computeState(xp.toLong(), player?.optString("rank")?.takeIf { it.isNotBlank() })
            val latestActivity =
                vm.state
                    .optJSONArray("activities")
                    .objects()
                    .firstOrNull()
            val gearItems =
                remember(vm.state) {
                    vm.state
                        .optJSONObject("gear")
                        ?.optJSONArray("items")
                        ?.objects() ?: emptyList()
                }
            val titleLabel = gearItems.firstOrNull { it.string("id") == player?.string("title") }?.string("label") ?: ""
            val frameColor =
                when (player?.string("frame")) {
                    "frame-gilded" -> QuestColors.Gold
                    "frame-ember" -> Color(0xFFFF8A3C)
                    "frame-hoard" -> Color(0xFFC77DFF)
                    "frame-fireworks" -> QuestColors.NewYearSky
                    else -> QuestColors.GlassLine
                }
            QuestCard {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        player.string("avatar", "🦊"),
                        fontSize = 62.sp,
                        modifier =
                            Modifier
                                .border(2.dp, frameColor, RoundedCornerShape(14.dp))
                                .padding(horizontal = 10.dp, vertical = 4.dp)
                    )
                    Spacer(Modifier.width(14.dp))
                    Column {
                        Text(player.string("name", "Quest Adventurer"), fontWeight = FontWeight.Bold, fontSize = 23.sp)
                        if (titleLabel.isNotEmpty()) Text(titleLabel, color = QuestColors.Gold, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                        Text("${characterState.totalXp} total XP", color = QuestColors.Muted, fontSize = 12.sp)
                    }
                }
                Spacer(Modifier.height(12.dp))
                CharacterXpBar(characterState, latestActivity)
            }
        }
        item { StudyStreakCard(vm.state.optJSONObject("streak") ?: JSONObject()) }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Box(Modifier.weight(1f)) { StatCard("WALLET", "$coins", "coins") }
                Box(Modifier.weight(1f)) { StatCard("CREDITS", "$credits", "of 24 verified") }
            }
        }
        item {
            QuestCard {
                Text(if (newyear) "A FRESH YEAR, TAY" else "MISSION BRIEF", color = QuestColors.Gold, fontWeight = FontWeight.Black)
                Text(if (newyear) "One small promise for the year ahead. Choose a step that makes tomorrow a little easier; the new year can wait for the rest." else "Finish 4 study days — focus, practice or a quiz — to unlock the weekly Mystery Vault.")
                Text("Finished sessions and module practice also load Ellie's fortune machine with spins on the Quest Board.", color = QuestColors.Muted)
                Text("Practice in your course worlds. Academic credits require reviewed evidence from USCI.", color = QuestColors.Muted)
            }
        }
        item {
            Text("Your data, consent and sign-out live in Profile & Settings.", color = QuestColors.Muted, fontSize = 12.sp)
        }
    }
}

@Composable
private fun NewYearPromiseCard(vm: QuestViewModel) {
    val newyear = remember(vm.state) { vm.state.optJSONObject("newyear") } ?: return
    if (!newyear.optBoolean("active")) return
    val promise = newyear.optJSONObject("promise")
    val phase = newyear.optString("phase")
    val targetAt = newyear.optString("targetAt")
    QuestCard {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            EllieMascot("welcome", Modifier.size(76.dp), "Ellie with a New Year star headband, your New Year guide")
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("ELLIE'S NEW YEAR'S PROMISE", fontFamily = PixelFontFamily, fontSize = 10.sp, color = QuestColors.NewYearSky)
                Text(newyear.optString("greeting", "New Year's Eve, Tay!"), fontWeight = FontWeight.Bold, fontSize = 19.sp)
                Text(newyear.optString("tagline", "One small promise for the year ahead."), color = QuestColors.Muted, fontSize = 13.sp)
            }
        }
        if (phase == "eve" && targetAt.isNotBlank()) {
            val targetMs = remember(targetAt) { runCatching { Instant.parse(targetAt).toEpochMilli() }.getOrNull() }
            var nowMs by remember { mutableStateOf(System.currentTimeMillis()) }
            LaunchedEffect(targetMs) {
                if (targetMs != null) {
                    while (true) {
                        nowMs = System.currentTimeMillis()
                        if (nowMs >= targetMs) break
                        delay(1_000)
                    }
                }
            }
            val remaining = ((targetMs ?: nowMs) - nowMs).coerceAtLeast(0L)
            val days = remaining / 86_400_000L
            val hours = (remaining / 3_600_000L) % 24
            val minutes = (remaining / 60_000L) % 60
            val seconds = (remaining / 1_000L) % 60
            val clock = if (remaining > 0) "${days}d ${String.format(Locale.US, "%02d:%02d:%02d", hours, minutes, seconds)}" else "The new year is here"
            Text("COUNTDOWN TO MIDNIGHT · $clock", fontFamily = PixelFontFamily, fontSize = 9.sp, color = QuestColors.NewYearSky)
        }
        if (promise == null) {
            Text("New Year Mode is on for this season. The daily promise belongs to the player account.", color = QuestColors.Muted, fontSize = 12.sp)
            return@QuestCard
        }
        val opened = promise.optInt("opened", 0)
        val goal = promise.optInt("goal", 12).coerceAtLeast(1)
        val claimed = promise.optBoolean("claimed", false)
        val reward = promise.optJSONObject("reward")
        val prompt = promise.optString("prompt").ifBlank { "Pick one small step toward the year you want." }
        val fraction = (opened.toFloat() / goal).coerceIn(0f, 1f)
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Text("$opened / $goal promises", fontFamily = PixelFontFamily, fontSize = 9.sp, color = QuestColors.NewYearSky)
            if (promise.optBoolean("bonusUnlocked", false)) {
                Text("New Year's Resolve + Midnight Fireworks", color = QuestColors.Mint, fontSize = 11.sp, fontWeight = FontWeight.Bold)
            }
        }
        Box(
            Modifier
                .fillMaxWidth()
                .height(8.dp)
                .clip(RoundedCornerShape(999.dp))
                .background(Color(0x66000000))
                .border(1.dp, QuestColors.GlassLine, RoundedCornerShape(999.dp))
        ) {
            Box(
                Modifier
                    .fillMaxHeight()
                    .fillMaxWidth(fraction)
                    .background(Brush.horizontalGradient(listOf(QuestColors.NewYearSky, QuestColors.Gold)))
            )
        }
        Text("Today's promise: $prompt", color = QuestColors.Cream, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
        if (claimed) {
            val label = reward?.optString("label")?.ifBlank { "A small New Year surprise" } ?: "A small New Year surprise"
            val xp = reward?.optInt("xp", 0) ?: 0
            val coins = reward?.optInt("coins", 0) ?: 0
            val bits =
                buildList {
                    if (xp > 0) add("+$xp XP")
                    if (coins > 0) add("+$coins arcade coins")
                }.joinToString(" · ")
            Text("Today's promise is open: $label" + if (bits.isNotBlank()) " · $bits" else "", color = QuestColors.Gold, fontSize = 13.sp)
        } else {
            Text("One promise each day of New Year Mode. Make today's promise for a small reward and a clearer step into the year.", color = QuestColors.Muted, fontSize = 13.sp)
            Button(enabled = !vm.working, onClick = vm::claimNewYearPromise, modifier = Modifier.fillMaxWidth()) { Text("Make today's promise") }
        }
        if (!promise.optBoolean("bonusUnlocked", false)) {
            val remaining = (goal - opened).coerceAtLeast(0)
            Text("Open $remaining more promise${if (remaining == 1) "" else "s"} for the New Year's Resolve title and Midnight Fireworks frame.", color = QuestColors.Muted, fontSize = 12.sp)
        }
    }
}

/** 0.5-credit courses exist, so the card must not round a half credit away. */
private fun creditLabel(credits: Double): String {
    val shown = credits.coerceIn(0.0, 24.0)
    return if (shown % 1.0 == 0.0) shown.toInt().toString() else String.format(Locale.US, "%.1f", shown)
}

@Composable
internal fun LockCountdownCard(credits: Double) {
    val context = LocalContext.current
    var snapshot by remember { mutableStateOf(CountdownStore.snapshot(context)) }
    var now by remember { mutableStateOf(Instant.now()) }
    // The card owns its refresh: the widget worker only runs when a widget exists, so a
    // widget-less install would otherwise keep the compiled default under a LIVE badge.
    LaunchedEffect(Unit) {
        snapshot = CountdownStore.refresh(context)
    }
    // The worker and the card both write the snapshot; follow it so a background sync lands.
    DisposableEffect(context) {
        val listener =
            SharedPreferences.OnSharedPreferenceChangeListener { _, _ ->
                snapshot = CountdownStore.snapshot(context)
            }
        CountdownStore.addListener(context, listener)
        onDispose { CountdownStore.removeListener(context, listener) }
    }
    LaunchedEffect(snapshot.target) {
        while (true) {
            now = Instant.now()
            delay(1_000)
        }
    }
    val days = snapshot.daysLeft(now)
    val seconds = Duration.between(now, snapshot.target).seconds.coerceAtLeast(0) % 86_400
    val clock = "%02d:%02d:%02d".format(seconds / 3600, (seconds % 3600) / 60, seconds % 60)
    val earned = (credits.coerceIn(0.0, 24.0) / 24.0).toFloat()
    QuestCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                "GRADUATION DAY",
                fontFamily = PixelFontFamily,
                fontSize = 9.sp,
                color = QuestColors.Cream,
                modifier =
                    Modifier
                        .background(QuestColors.GlassLine, RoundedCornerShape(999.dp))
                        .border(1.dp, QuestColors.GlassLine, RoundedCornerShape(999.dp))
                        .padding(horizontal = 12.dp, vertical = 6.dp)
            )
            Spacer(Modifier.weight(1f))
            Box(Modifier.size(8.dp).background(QuestColors.Mint, RoundedCornerShape(999.dp)))
            Spacer(Modifier.width(6.dp))
            Text("LIVE", fontFamily = PixelFontFamily, fontSize = 8.sp, color = QuestColors.Mint)
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.Bottom,
            horizontalArrangement = Arrangement.Center
        ) {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Text(
                    "$days",
                    fontFamily = DisplayFontFamily,
                    fontSize = 58.sp,
                    fontWeight = FontWeight.ExtraBold,
                    color = QuestColors.Gold
                )
                Text("DAYS", fontFamily = PixelFontFamily, fontSize = 8.sp, color = QuestColors.Muted)
            }
            Spacer(Modifier.width(14.dp))
            Text(
                clock,
                fontFamily = DisplayFontFamily,
                fontSize = 19.sp,
                color = QuestColors.LockFg,
                modifier = Modifier.padding(bottom = 12.dp)
            )
        }
        Text(
            snapshot.dateLabel,
            color = QuestColors.LockMuted,
            fontSize = 12.sp,
            textAlign = TextAlign.Center,
            modifier = Modifier.fillMaxWidth()
        )
        Box(
            Modifier
                .fillMaxWidth()
                .height(9.dp)
                .clip(RoundedCornerShape(999.dp))
                .background(QuestColors.InkDeep)
                .border(1.dp, QuestColors.GlassLine, RoundedCornerShape(999.dp))
        ) {
            Box(
                Modifier
                    .fillMaxHeight()
                    .fillMaxWidth(earned)
                    .background(Brush.horizontalGradient(listOf(QuestColors.Mint, QuestColors.Gold)))
            )
        }
        Text(
            "${creditLabel(credits)} / 24 credits earned · ${(earned * 100).roundToInt()}%",
            color = QuestColors.LockFg,
            fontSize = 11.sp,
            textAlign = TextAlign.Center,
            modifier = Modifier.fillMaxWidth()
        )
    }
}

@Composable
internal fun EllieCompanionCard(vm: QuestViewModel) {
    QuestCard {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            EllieMascot(
                mood = vm.companionMood,
                modifier = Modifier.size(64.dp),
                contentDescription = "Ellie the elephant, your quest companion"
            )
            val newyear = LocalNewYearMode.current
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(
                    if (newyear) "ELLIE'S NEW YEAR NOOK" else "ELLIE COMPANION",
                    fontFamily = PixelFontFamily,
                    fontSize = 10.sp,
                    color = QuestColors.Gold
                )
                Text(
                    if (vm.companionMessage.isNotBlank()) {
                        vm.companionMessage
                    } else if (newyear) {
                        "Happy New Year! I'm ready for one small step whenever you are."
                    } else {
                        "I'm ready for today's adventure! Tap to talk with me."
                    },
                    color = QuestColors.Cream,
                    fontSize = 14.sp,
                    lineHeight = 19.sp,
                    maxLines = 4,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }
        if (vm.companionError.isNotBlank()) {
            Text(vm.companionError, color = QuestColors.ErrorRose, fontSize = 12.sp)
        }
        if (vm.companionQuickPrompts.isNotEmpty()) {
            androidx.compose.foundation.lazy.LazyRow(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                items(vm.companionQuickPrompts) { prompt ->
                    SuggestionChip(
                        onClick = { vm.askCompanion(prompt) },
                        label = { Text(prompt, fontSize = 11.sp, color = QuestColors.Gold) }
                    )
                }
            }
        }
        val rec = vm.companionRecommendation
        if (rec != null) {
            val actionLabel = rec.optString("action_label", "Open Target")
            val title = rec.optString("title", "Next Quest Goal")
            val verdict = rec.optString("verdict").replace('_', ' ')
            Button(
                onClick = vm::executeCompanionRecommendation,
                modifier = Modifier.fillMaxWidth(),
                colors = ButtonDefaults.buttonColors(containerColor = QuestColors.Gold, contentColor = QuestColors.InkBg)
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(
                        "✦ $actionLabel: $title",
                        fontWeight = FontWeight.Bold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    if (verdict.isNotBlank()) {
                        Text(verdict, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                    }
                }
            }
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.End,
            verticalAlignment = Alignment.CenterVertically
        ) {
            if (vm.companionBusy) {
                Text("Ellie is thinking…", color = QuestColors.Muted, fontSize = 12.sp, modifier = Modifier.weight(1f))
            } else {
                TextButton(onClick = { vm.retryCompanion() }) {
                    Text(
                        when {
                            vm.companionError.isNotBlank() -> "Retry"
                            vm.companionMessage.isBlank() -> "Check in"
                            else -> "New tip"
                        }
                    )
                }
                Spacer(Modifier.width(4.dp))
                Button(onClick = vm::openCompanionDialog) {
                    Text("Chat")
                }
            }
        }
    }
}

@Composable internal fun WorldsScreen(
    vm: QuestViewModel,
    treasure: () -> Unit,
    openCoursework: () -> Unit
) {
    // Returning from the USCI portal is the only "sync" available without a connection:
    // re-read the pasted school copy and the lesson checkpoints.
    LifecycleResumeEffect(Unit) {
        if (!vm.master) vm.loadWorkspace(force = true)
        onPauseOrDispose {}
    }
    val courses = remember(vm.state) { vm.state.optJSONArray("curriculum").objects() }
    val practiced =
        remember(vm.state) {
            vm.state
                .optJSONArray("activities")
                .objects()
                .filter { it.string("kind") == "module" }
                .map { it.string("ref") }
                .toSet()
        }
    val verified =
        remember(vm.state) {
            val entries = vm.state.optJSONObject("player")?.optJSONArray("verified")
            (0 until (entries?.length() ?: 0)).map { entries!!.optString(it) }.toSet()
        }
    var world by rememberSaveable { mutableIntStateOf(0) }
    val filtered = remember(courses, world) { courses.filter { Worlds.indexOf(it.string("id")) == world } }
    val total = filtered.sumOf { it.optJSONArray("modules")?.length() ?: 0 }
    val completed =
        filtered.sumOf { course ->
            val id = course.string("id")
            (0 until (course.optJSONArray("modules")?.length() ?: 0)).count { "$id::$it" in practiced }
        }
    val next =
        filtered.firstNotNullOfOrNull { course ->
            val modules = course.optJSONArray("modules").objects()
            val index = modules.indices.firstOrNull { "${course.string("id")}::$it" !in practiced }
            index?.let { modules[it].string("name") }
        }
    val workspaceCourses =
        remember(vm.workspace) {
            vm.workspace
                ?.optJSONArray("courses")
                ?.objects()
                .orEmpty()
                .associateBy { it.optString("id") }
        }
    val portal =
        remember(vm.workspace, vm.state) {
            vm.workspace
                ?.optJSONObject("provider")
                ?.optString("portal")
                .orEmpty()
                .ifEmpty {
                    vm.state
                        .optJSONObject("usci")
                        ?.optString("portal")
                        .orEmpty()
                }
        }
    val focusPlots = remember(vm.state) { vm.state.optJSONObject("focusPlots") }
    val trail =
        remember(vm.state, world) {
            vm.state
                .optJSONObject("trail")
                ?.optJSONArray("worlds")
                ?.optJSONObject(world)
        }
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item { Header("WORLD MAP", "Seven territories. One diploma.") }
        item {
            androidx.compose.foundation.lazy.LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                items(Worlds.names.size) { i -> FilterChip(selected = world == i, onClick = { world = i }, label = { Text(Worlds.names[i]) }) }
            }
        }
        item { Text(Worlds.names[world], color = QuestColors.Gold, fontSize = 24.sp, fontWeight = FontWeight.Black, modifier = Modifier.semantics { heading() }.then(if (world == 6) Modifier.combinedClickable(onClick = {}, onLongClick = treasure) else Modifier)) }
        item {
            QuestCard {
                Text("YOUR TRAIL", color = QuestColors.Gold, fontWeight = FontWeight.Black)
                Text("$completed of $total modules practiced", color = QuestColors.Muted)
                LinearProgressIndicator(progress = { if (total == 0) 0f else completed.toFloat() / total }, modifier = Modifier.fillMaxWidth().semantics { stateDescription = "$completed of $total modules practiced" })
                Text(
                    when {
                        total == 0 -> "No lessons in this territory yet."
                        next != null -> "Next lesson: $next"
                        else -> "Territory practiced! Revisit a lesson or explore another world."
                    },
                    color = QuestColors.Gold
                )
                Text("Practice builds your skills. School credits need separate evidence review.", color = QuestColors.Muted, fontSize = 12.sp)
            }
        }
        trail?.let { w ->
            item {
                val tiles = w.optJSONArray("tiles") ?: JSONArray()
                val length = (vm.state.optJSONObject("trail")?.optInt("length") ?: 10) - 1
                QuestCard {
                    Text("STUDY TRAIL", color = QuestColors.Gold, fontWeight = FontWeight.Black)
                    Text(
                        "${w.optInt("position")} of $length tiles walked · ${w.optInt("steps")} steps",
                        color = QuestColors.Muted,
                        fontSize = 12.sp
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(4.dp), modifier = Modifier.fillMaxWidth()) {
                        for (i in 0 until tiles.length()) {
                            val tile = tiles.optJSONObject(i) ?: continue
                            val claimed = tile.optBoolean("claimed")
                            val reached = tile.optBoolean("reached")
                            val fill =
                                when {
                                    claimed -> QuestColors.Mint
                                    reached -> QuestColors.Gold
                                    else -> QuestColors.LockMuted
                                }
                            Box(
                                Modifier
                                    .weight(1f)
                                    .height(26.dp)
                                    .clip(RoundedCornerShape(4.dp))
                                    .background(fill)
                                    .semantics { contentDescription = "Trail tile $i" }
                            )
                        }
                    }
                    var next: Int? = null
                    for (i in 1 until tiles.length()) {
                        val tile = tiles.optJSONObject(i) ?: continue
                        if (tile.optBoolean("reached") && !tile.optBoolean("claimed")) {
                            next = i
                            break
                        }
                    }
                    if (next != null) {
                        Button(onClick = { vm.claimTrail(world, next) }, enabled = !vm.working) {
                            Text("Claim tile $next · +${tiles.optJSONObject(next)?.optInt("tickets") ?: 0} tickets")
                        }
                    } else {
                        Text("Walk a tile with study to claim its tickets.", color = QuestColors.Muted, fontSize = 12.sp)
                    }
                }
            }
        }
        focusPlots?.optJSONArray("plots")?.takeIf { it.length() > 0 }?.let { plots ->
            item {
                QuestCard {
                    Text("FOCUS GARDEN", color = QuestColors.Gold, fontWeight = FontWeight.Black)
                    Text("${focusPlots.optInt("grown")} grown · ${focusPlots.optInt("withered")} withered", color = QuestColors.Muted, fontSize = 12.sp)
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        (0 until plots.length() step 14).forEach { start ->
                            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                (start until minOf(start + 14, plots.length())).forEach { i ->
                                    val plot = plots.optJSONObject(i)
                                    val grown = plot?.optString("kind") == "grown"
                                    Box(
                                        Modifier
                                            .size(14.dp)
                                            .clip(RoundedCornerShape(3.dp))
                                            .background(if (grown) QuestColors.Mint else QuestColors.LockMuted)
                                            .semantics { contentDescription = if (grown) "Grown focus plot" else "Withered focus plot" }
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
        items(filtered, key = { it.string("id") }) { course ->
            val workspaceStatus =
                if (vm.workspace != null) {
                    "ready"
                } else if (vm.workspaceError.isNotBlank()) {
                    "error"
                } else {
                    "loading"
                }
            CourseCard(vm, course, practiced, course.string("id") in verified, workspaceCourses[course.string("id")], portal, openCoursework, workspaceStatus = workspaceStatus)
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun CourseCard(
    vm: QuestViewModel,
    course: JSONObject,
    practiced: Set<String>,
    verified: Boolean,
    workspaceCourse: JSONObject?,
    portal: String,
    openCoursework: () -> Unit,
    workspaceStatus: String = "ready"
) {
    val id = course.string("id")
    val context = LocalContext.current
    var expanded by rememberSaveable(id) { mutableStateOf(false) }
    val modules = course.optJSONArray("modules").objects()
    val practicedCount = modules.indices.count { "$id::$it" in practiced }
    val school = workspaceCourse?.optJSONObject("school")
    val claimed = school?.optJSONObject("claimed")
    val verifiedRow = school?.optJSONObject("verified")
    val lastVisited = workspaceCourse?.optJSONObject("lastVisited")
    val moduleViews = workspaceCourse?.optJSONArray("modules")
    QuestCard {
        Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
                .semantics { stateDescription = if (expanded) "Lessons expanded" else "Lessons collapsed" }
                .clickable(role = Role.Button, onClickLabel = if (expanded) "Hide lessons" else "Show lessons") { expanded = !expanded },
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(Modifier.weight(1f)) {
                Text(course.string("name"), fontWeight = FontWeight.Bold, fontSize = 17.sp)
                Text("$id  •  ${course.optDouble("credits")} credits", color = QuestColors.Muted, fontSize = 12.sp)
                Text("$practicedCount/${modules.size} modules practiced", color = QuestColors.Gold, fontSize = 12.sp)
            }
            Text(
                if (verified) {
                    "✓ VERIFIED"
                } else if (expanded) {
                    "CLOSE"
                } else {
                    "OPEN"
                },
                color = if (verified) Color(0xFF65D7AF) else QuestColors.BrightPurple,
                fontSize = 12.sp
            )
        }
        if (expanded) {
            HorizontalDivider(color = Color.White.copy(alpha = .1f))
            if (!vm.master) {
                Text("SCHOOL RECORD · FROM USCI", color = QuestColors.Gold, fontWeight = FontWeight.Black, fontSize = 13.sp)
                if (claimed != null) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        SchoolFigure("Grade", if (claimed.isNull("grade")) "—" else "${claimed.optDouble("grade")}%", Modifier.weight(1f))
                        SchoolFigure("Submitted", "${claimed.optInt("submitted")} / ${claimed.optInt("total")}", Modifier.weight(1f))
                        SchoolFigure("Complete", if (claimed.isNull("percent")) "—" else "${claimed.optDouble("percent")}%", Modifier.weight(1f))
                    }
                    Text("${claimed.optString("code")} · ${claimed.optString("title")} · a copy you pasted, not a live connection.", color = QuestColors.Muted, fontSize = 12.sp)
                } else {
                    Text(
                        when (workspaceStatus) {
                            "ready" -> "No schedule copy includes this course yet."
                            "error" -> "Couldn't load your school record - it will retry next time this screen opens."
                            else -> "Loading your school record…"
                        },
                        color = QuestColors.Muted,
                        fontSize = 12.sp
                    )
                }
                if (verifiedRow != null) Text("✓ Verified by your Game Master", color = Color(0xFF65D7AF), fontSize = 12.sp)
                // DIP-55: the server computed these from the snapshot history; the copy
                // states which side owns the numbers and what to do about it.
                val attention = workspaceCourse?.optJSONObject("reconciliation")?.optJSONArray("items")
                if (attention != null && attention.length() > 0) {
                    Text("NEEDS ATTENTION", color = QuestColors.Gold, fontWeight = FontWeight.Black, fontSize = 13.sp)
                    for (i in 0 until attention.length()) {
                        val itemText = attention.optJSONObject(i)?.optString("text").orEmpty()
                        if (itemText.isNotEmpty()) Text(itemText, color = QuestColors.Cream, fontSize = 13.sp)
                    }
                }
            } else {
                Text("School record, resume checkpoints and drafts belong to the player.", color = QuestColors.Muted, fontSize = 12.sp)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                TextButton(
                    enabled = portal.startsWith("https://"),
                    onClick = {
                        val resumeIndex = lastVisited?.optInt("index", 0) ?: 0
                        val resumeRevision =
                            moduleViews
                                ?.optJSONObject(resumeIndex)
                                ?.optJSONObject("checkpoint")
                                ?.optInt("revision", 0)
                                ?.takeIf { it > 0 }
                        if (!vm.master) vm.recordCheckpoint("$id#$resumeIndex", baseRevision = resumeRevision)
                        openHttps(context, portal)
                    }
                ) { Text("Open USCI ↗") }
                Text("Opens USCI", color = QuestColors.Muted, fontSize = 11.sp)
            }
            Text("In-app lessons are practice. USCI remains the authority for submissions, grades and completion.", color = QuestColors.Muted, fontSize = 12.sp)
            modules.forEachIndexed { index, module ->
                val view = moduleViews?.optJSONObject(index)
                val checkpoint = view?.optJSONObject("checkpoint")
                val checkpointRevision = checkpoint?.optInt("revision", 0)?.takeIf { it > 0 }
                val draft = view?.optJSONObject("draft")
                val isLast = lastVisited?.optInt("index", -1) == index
                HorizontalDivider(color = Color.White.copy(alpha = .1f))
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text("${index + 1}. ${module.string("name")}", fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                    if (!vm.master && isLast) Text("LAST OPENED", color = QuestColors.Gold, fontSize = 10.sp, fontWeight = FontWeight.Black)
                }
                Text(module.string("learn"), color = QuestColors.Muted, fontSize = 13.sp)
                Text("Target: ${module.string("mastery")}", color = QuestColors.Gold, fontSize = 12.sp)
                val done = "$id::$index" in practiced
                val mastery = vm.state.optJSONObject("modules")?.optJSONObject("$id::$index")
                val mastered = mastery?.optString("state") == "mastered"
                val days = mastery?.optInt("daysSince", 0) ?: 0
                val due = mastery != null && !mastered && days >= 7
                val label =
                    when {
                        mastered -> "★ Mastered"
                        due -> "Review (+15 XP)"
                        done -> "Practiced ${days}d ago"
                        else -> "Mark practice (+40 XP)"
                    }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Button(enabled = !mastered && !vm.master && !vm.working && (!done || due), onClick = { vm.execute("practice", payload("course_id" to id, "index" to index), if (due) "Review recorded" else "Practice recorded", trackLevelUp = true) }) { Text(label) }
                    TextButton(enabled = !vm.master, onClick = { vm.openStudy(course, module, index) }) { Text("Ask Ellie") }
                }
                // Wraps instead of clipping: at large font scales the three lesson actions
                // do not fit one line, and a Row would push the draft control off the card.
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    if (!vm.master) {
                        TextButton(onClick = { vm.recordCheckpoint("$id#$index", baseRevision = checkpointRevision) }) { Text(if (checkpoint != null) "Resume lesson" else "Open lesson") }
                    }
                    TextButton(
                        enabled = portal.startsWith("https://"),
                        onClick = {
                            if (!vm.master) vm.recordCheckpoint("$id#$index", baseRevision = checkpointRevision)
                            openHttps(context, portal)
                        }
                    ) { Text("Opens USCI ↗") }
                    if (!vm.master) {
                        TextButton(
                            onClick = {
                                val draftId = draft?.optString("id").orEmpty()
                                if (draftId.isNotEmpty()) {
                                    vm.openDraft(draftId)
                                } else {
                                    vm.startDraft("usci:$id/module-${index + 1}", "${course.string("name")} · ${module.string("name")}")
                                }
                                openCoursework()
                            }
                        ) { Text(if (draft != null) "Draft r${draft.optInt("revision")}" else "Lesson draft") }
                    }
                }
            }
        }
    }
}

@Composable
private fun SchoolFigure(
    label: String,
    value: String,
    modifier: Modifier = Modifier
) {
    Column(
        modifier.border(2.dp, Color.White.copy(alpha = .12f)).padding(8.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Text(value, color = QuestColors.Gold, fontWeight = FontWeight.Bold)
        Text(label, color = QuestColors.Muted, fontSize = 11.sp)
    }
}

private fun openHttps(
    context: Context,
    url: String
): Boolean {
    if (!url.startsWith("https://")) return false
    return runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }.isSuccess
}

@Composable internal fun QuestsScreen(
    vm: QuestViewModel,
    openArcade: () -> Unit,
    openCoursework: () -> Unit
) {
    var hintIndex by rememberSaveable { mutableIntStateOf(0) }
    val newyear = LocalNewYearMode.current
    val hints = remember(vm.state, vm.birthday) { seasonalHints(vm) }
    val courses = remember(vm.state) { vm.state.optJSONArray("curriculum").objects() }
    val activities = remember(vm.state) { vm.state.optJSONArray("activities").objects() }
    val latestActivity = activities.firstOrNull()
    val playerXp = vm.state.optJSONObject("player")?.optLong("xp") ?: 0L
    val playerRank =
        vm.state
            .optJSONObject("player")
            ?.optString("rank")
            ?.takeIf { it.isNotBlank() }
    val characterState = CharacterProgression.computeState(playerXp, playerRank)
    val reviewQueue = remember(vm.state) { vm.state.optJSONArray("reviewQueue").objects() }
    val activePowers =
        remember(vm.state) {
            vm.state
                .optJSONObject("powers")
                ?.optJSONArray("active")
                ?.objects() ?: emptyList()
        }
    val reviewSets = remember(vm.state) { vm.state.optJSONArray("reviewSets").objects() }
    val dailyBattle = remember(vm.state) { vm.state.optJSONObject("dailyBattle") }
    val activeEvent = remember(vm.state) { vm.state.optJSONObject("event") }
    val dailyKey = "${dailyBattle?.string("day") ?: ""}:${dailyBattle?.string("version") ?: ""}"
    var dailyAnswers by remember(dailyKey) {
        mutableStateOf<List<Int?>>(List(dailyBattle?.optJSONArray("questions")?.length() ?: 0) { null })
    }
    var dailyScored by remember(dailyKey) { mutableStateOf<JSONObject?>(null) }
    var battle by remember { mutableStateOf<JSONObject?>(null) }
    var battleAnswers by remember { mutableStateOf<List<Int?>>(emptyList()) }

    fun startBattle(setId: String?) {
        vm.request("battle/start", if (setId == null) JSONObject() else payload("set_id" to setId)) { started ->
            battle = started
            battleAnswers = List(started.optJSONArray("questions")?.length() ?: 0) { null }
        }
    }

    fun submitDailyBattle() {
        val db = dailyBattle ?: return
        val answersJson = JSONArray()
        dailyAnswers.forEach { answersJson.put(it ?: -1) }
        vm.request("daily-battle/answer", payload("version" to db.string("version"), "answers" to answersJson)) { result ->
            // Keep the scored result locally so a failed bootstrap refresh cannot
            // re-arm the one daily attempt on a stale snapshot.
            dailyScored = result
            vm.setNotice("Daily battle: ${result.int("score")}/${result.int("total")} · +${result.int("xp")} XP · +${result.int("coins")} coins")
            vm.refresh()
        }
    }

    fun submitBattle() {
        val active = battle ?: return
        val answersJson = JSONArray()
        battleAnswers.forEach { answersJson.put(it ?: -1) }
        vm.request(
            "battle/answer",
            payload("set_id" to active.string("setId"), "version" to active.string("version"), "answers" to answersJson)
        ) { result ->
            battle = null
            battleAnswers = emptyList()
            vm.setNotice("Battle complete: ${result.int("score")}/${result.int("total")} · +${result.int("xp")} XP · +${result.int("coins")} coins")
            vm.refresh()
        }
    }
    val focusSessionsLogged = activities.count { it.string("kind") == "focus" }
    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        item { Header("QUEST BOARD", if (newyear) "A fresh start, one small lesson at a time." else "One meaningful study session at a time.") }
        if (newyear) {
            item {
                QuestCard {
                    Text("NEW YEAR MODE", color = QuestColors.NewYearSky, fontFamily = PixelFontFamily, fontSize = 10.sp)
                    Text(
                        vm.state
                            .optJSONObject("newyear")
                            ?.optString("tagline")
                            ?.ifBlank { "One small promise for the year ahead." } ?: "One small promise for the year ahead.",
                        color = QuestColors.Cream
                    )
                }
            }
        }
        if (!vm.master) {
            item {
                QuestCard {
                    Text("COURSEWORK DRAFTS", color = QuestColors.Gold, fontSize = 13.sp, fontWeight = FontWeight.Black)
                    Text("Write an answer here and finish it on any device. Nothing is submitted for you.", color = QuestColors.Muted, fontSize = 13.sp)
                    Button(onClick = openCoursework) { Text("Open drafts") }
                }
            }
        }
        if (!vm.master && vm.state.optJSONObject("player")?.optBoolean("regularFunded", true) == false) {
            item {
                QuestCard {
                    Text("THIS WEEK IS NOT FUNDED YET", color = QuestColors.Gold, fontWeight = FontWeight.Black)
                    Text("XP still counts, but coins will be zero until the Game Master funds the week.", color = QuestColors.Muted)
                }
            }
        }
        activeEvent?.let { event ->
            item {
                QuestCard {
                    Text("ELLIE EVENT", color = QuestColors.Gold, fontSize = 13.sp, fontWeight = FontWeight.Black)
                    Text("${event.string("name")} — ends ${powerExpiryLabel(event.string("endsAt"))}", fontWeight = FontWeight.Bold)
                    Text(
                        eventEffectText(event),
                        color = QuestColors.Muted,
                        fontSize = 12.sp
                    )
                }
            }
        }
        hints.takeIf { it.length() > 0 && vm.state.optBoolean("onboardingComplete") }?.let { seasonal ->
            item { EllieClues(seasonal, hintIndex) { hintIndex = (hintIndex + 1) % seasonal.length() } }
        }
        item {
            QuestCard {
                Text("CHARACTER XP & STUDY GAIN", color = QuestColors.Gold, fontSize = 13.sp, fontWeight = FontWeight.Black)
                CharacterXpBar(
                    characterState = characterState,
                    latestActivity = latestActivity,
                    pendingSessionXp = if (vm.focusState.isFocusActive) vm.focusState.preset.xpReward else null
                )
            }
        }
        item {
            val daily = vm.state.optJSONObject("dailyQuest")
            QuestCard {
                Text("DAILY QUEST", color = QuestColors.Gold, fontSize = 13.sp, fontWeight = FontWeight.Black)
                Text(daily?.string("label") ?: "A new objective each day", fontSize = 18.sp, fontWeight = FontWeight.Bold)
                val progress = daily?.optInt("progress") ?: 0
                val target = (daily?.optInt("target") ?: 1).coerceAtLeast(1)
                Text("$progress / $target · 20 XP, no coins", color = QuestColors.Muted)
                if (daily?.optBoolean("claimed") == true) {
                    Text("✓ Claimed today — a new quest arrives tomorrow", color = QuestColors.Mint)
                } else {
                    Button(enabled = !vm.working && progress >= target, onClick = vm::claimDailyQuest) { Text("Claim +20 XP") }
                }
            }
        }
        item { StudyStreakCard(vm.state.optJSONObject("streak") ?: JSONObject()) }
        if (!vm.master && activePowers.isNotEmpty()) {
            item {
                QuestCard {
                    Text("ACTIVE POWERS", color = QuestColors.Gold, fontSize = 13.sp, fontWeight = FontWeight.Black)
                    activePowers.forEach { power ->
                        Text("${power.string("label")} — ${power.string("detail")}", fontWeight = FontWeight.SemiBold)
                        Text(
                            "until ${powerExpiryLabel(power.string("expiresAt"))}" +
                                if (power.string("note").isNotEmpty()) " · ${power.string("note")}" else "",
                            color = QuestColors.Muted,
                            fontSize = 12.sp
                        )
                    }
                }
            }
        }
        if (!vm.master && reviewSets.isNotEmpty()) {
            item {
                QuestCard {
                    Text("REVIEW BATTLE", color = QuestColors.Gold, fontSize = 13.sp, fontWeight = FontWeight.Black)
                    val active = battle
                    if (active == null) {
                        Text("Three-question reviews drawn from your spaced-repetition queue. Each set battles once a day; the server picks a due module first.", color = QuestColors.Muted, fontSize = 13.sp)
                        val due = reviewSets.count { it.optBoolean("due") }
                        if (due > 0) {
                            Button(enabled = !vm.working, onClick = { startBattle(null) }) { Text("Battle a due set") }
                        }
                        reviewSets.forEach { set ->
                            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                Column(Modifier.weight(1f)) {
                                    Text(set.string("title"), fontWeight = FontWeight.SemiBold)
                                    Text(
                                        "${if (set.optBoolean("due")) "due" else "practice"}${if (set.optBoolean("battledToday")) " · done today" else ""}",
                                        color = QuestColors.Muted,
                                        fontSize = 12.sp
                                    )
                                }
                                OutlinedButton(
                                    enabled = !vm.working && !set.optBoolean("battledToday"),
                                    onClick = { startBattle(set.string("id")) }
                                ) { Text("Battle") }
                            }
                        }
                    } else {
                        val moduleName = active.string("module").ifEmpty { active.string("courseName") }
                        Text("${active.string("title")} — $moduleName", fontSize = 16.sp, fontWeight = FontWeight.Bold)
                        val questions = active.optJSONArray("questions").objects()
                        questions.forEachIndexed { qi, question ->
                            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text("${qi + 1}. ${question.string("question")}", color = QuestColors.Cream, fontWeight = FontWeight.SemiBold)
                                val options = question.optJSONArray("options")
                                for (oi in 0 until (options?.length() ?: 0)) {
                                    OutlinedButton(
                                        enabled = !vm.working,
                                        onClick = {
                                            battleAnswers = battleAnswers.toMutableList().also { it[qi] = oi }
                                        },
                                        modifier = Modifier.fillMaxWidth()
                                    ) {
                                        Text("${if (battleAnswers.getOrNull(qi) == oi) "✓ " else ""}${options?.optString(oi) ?: ""}")
                                    }
                                }
                            }
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            Button(
                                enabled = !vm.working && battleAnswers.size == questions.size && battleAnswers.all { it != null },
                                onClick = ::submitBattle
                            ) { Text("Submit answers") }
                            OutlinedButton(enabled = !vm.working, onClick = {
                                battle = null
                                battleAnswers = emptyList()
                            }) { Text("Back") }
                        }
                    }
                }
            }
        }
        if (!vm.master && dailyBattle != null) {
            item {
                QuestCard {
                    Text("DAILY BATTLE", color = QuestColors.Gold, fontSize = 13.sp, fontWeight = FontWeight.Black)
                    val db = dailyBattle
                    if (!db.optBoolean("available")) {
                        Text("The pool is still growing — the Game Master can author review sets first.", color = QuestColors.Muted, fontSize = 13.sp)
                    } else if (db.optBoolean("done") || dailyScored != null) {
                        val result = db.optJSONObject("result") ?: dailyScored
                        Text(
                            "Today's battle is scored: ${result?.int("score") ?: 0}/${result?.int("total") ?: 0} · " +
                                "+${result?.int("xp") ?: 0} XP · +${result?.int("coins") ?: 0} coins. A fresh set arrives tomorrow.",
                            color = QuestColors.Muted,
                            fontSize = 13.sp
                        )
                    } else {
                        Text("The same five questions for everyone today — one scored attempt, checked on the server.", color = QuestColors.Muted, fontSize = 13.sp)
                        val questions = db.optJSONArray("questions").objects()
                        questions.forEachIndexed { qi, question ->
                            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text("${qi + 1}. ${question.string("question")}", color = QuestColors.Cream, fontWeight = FontWeight.SemiBold)
                                val options = question.optJSONArray("options")
                                for (oi in 0 until (options?.length() ?: 0)) {
                                    OutlinedButton(
                                        enabled = !vm.working,
                                        onClick = {
                                            dailyAnswers = dailyAnswers.toMutableList().also { it[qi] = oi }
                                        },
                                        modifier = Modifier.fillMaxWidth()
                                    ) {
                                        Text("${if (dailyAnswers.getOrNull(qi) == oi) "✓ " else ""}${options?.optString(oi) ?: ""}")
                                    }
                                }
                            }
                        }
                        Button(
                            enabled = !vm.working && dailyAnswers.size == questions.size && dailyAnswers.all { it != null },
                            onClick = ::submitDailyBattle
                        ) { Text("Submit answers") }
                    }
                }
            }
        }
        item {
            FocusTimerCard(
                state = vm.focusState,
                courses = courses,
                focusSessionsLogged = focusSessionsLogged,
                working = vm.working,
                onSelectPreset = vm::selectFocusPreset,
                onSelectCourse = vm::selectFocusCourse,
                onStartFocus = vm::startFocus,
                onPause = vm::pauseFocus,
                onResume = vm::resumeFocus,
                onReset = vm::cancelFocus,
                onSkipBreak = vm::skipBreak
            )
            Text(
                "The timer is issued by the server, so pausing cannot earn faster. Studied away from your phone? Record an offline session.",
                color = QuestColors.Muted,
                fontSize = 12.sp
            )
            OutlinedButton(enabled = !vm.working && vm.focusState.phase == FocusPhase.IDLE, onClick = vm::recordOfflineFocus) {
                Text("Record an offline session")
            }
        }
        if (reviewQueue.isNotEmpty()) {
            item {
                QuestCard {
                    Text("SPACED REVIEW", color = QuestColors.Gold, fontSize = 13.sp, fontWeight = FontWeight.Black)
                    Text("${reviewQueue.size} module${if (reviewQueue.size == 1) "" else "s"} due. A short review after seven days keeps it in memory.", color = QuestColors.Muted)
                    reviewQueue.take(3).forEach { due ->
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(due.string("name"), fontWeight = FontWeight.SemiBold)
                                Text("${due.string("course_id")} · ${due.optInt("days_since")} days", color = QuestColors.Muted, fontSize = 12.sp)
                            }
                            TextButton(enabled = !vm.master && !vm.working, onClick = { vm.execute("practice", payload("course_id" to due.string("course_id"), "index" to due.optInt("index")), "Review recorded", trackLevelUp = true) }) { Text("Review") }
                        }
                    }
                }
            }
        }
        item {
            QuestCard {
                Text("TODAY'S QUEST", color = QuestColors.Gold, fontSize = 13.sp, fontWeight = FontWeight.Black)
                Text("Focus on one real lesson", fontSize = 22.sp, fontWeight = FontWeight.Bold)
                Text(
                    when (vm.focusState.phase) {
                        FocusPhase.IDLE -> "Choose a 15, 25 or 45 minute block, optionally tag the USCI course, then start when you are ready."
                        FocusPhase.SAVING -> "Timer finished — saving your session to the server."
                        else -> "${vm.focusState.formattedRemaining} remaining in the current ${if (vm.focusState.isBreakActive) "recharge break" else "focus block"}."
                    },
                    color = QuestColors.Muted
                )
                Text("Up to two rewarded focus sessions per day. Session rewards are self-reported; official school credit requires separate evidence review.", color = QuestColors.Muted, fontSize = 12.sp)
            }
        }
        item {
            QuestCard {
                Text("ELLIE'S ARCADE", color = QuestColors.Gold, fontSize = 13.sp, fontWeight = FontWeight.Black)
                Text("A dedicated casino floor with spins, risky digs and camp badges. Arcade coins are play money; study coins stay in the Reward Vault.", color = QuestColors.Muted)
                Button(enabled = !vm.master, onClick = openArcade) { Text("Enter the arcade") }
            }
        }
        item {
            QuestCard {
                Text("WEEKLY MYSTERY VAULT", color = QuestColors.Gold, fontWeight = FontWeight.Black)
                Text("Study on four different days during a funded week to unlock a surprise.", color = QuestColors.Muted)
                OutlinedButton(enabled = !vm.working, onClick = { vm.execute("weekly", trackLevelUp = true) }) {
                    Text("Check weekly vault")
                }
            }
        }
        item {
            Text("Your chapter map, rewards and records are available in the tabs below.", color = QuestColors.Muted, fontSize = 13.sp)
        }
    }
}

@Composable internal fun RewardsScreen(vm: QuestViewModel) {
    val p = vm.state.optJSONObject("player")
    val rewards = vm.state.optJSONArray("rewards").objects()
    val claims = vm.state.optJSONArray("claims").objects()
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item { Header("REWARD SHOP", "Spend coins or save for bigger prizes.") }
        item { Text("${p?.optInt("studyCoins") ?: 0} study coins", color = QuestColors.Gold, fontSize = 20.sp, fontWeight = FontWeight.Bold) }
        item {
            Text(
                "${p?.optInt("arcadeCoins") ?: 0} arcade coins are play money from Ellie's Arcade and never redeem here. 4 study coins = $1, funded weekly.",
                color = QuestColors.Muted
            )
        }
        claims.firstOrNull { it.string("reward_id") == "birthday-wish-2026" }?.let { claim ->
            item { BirthdayWishCard(vm, claim) }
        }
        if (rewards.isEmpty()) item { Text("No rewards in the vault yet.", color = QuestColors.Muted) }
        items(rewards) { reward ->
            QuestCard {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(reward.string("name"), fontWeight = FontWeight.Bold)
                        Text("${reward.int("coins")} coins", color = QuestColors.Muted)
                    }
                    Button(enabled = !vm.master && (p?.optInt("studyCoins") ?: 0) >= reward.int("coins") && !vm.working, onClick = { vm.execute("redeem", payload("id" to reward.string("id")), "Reward requested") }) { Text("Redeem") }
                }
            }
        }
        item { Text("REDEMPTION HISTORY", color = QuestColors.Gold, fontWeight = FontWeight.Bold) }
        items(claims.take(20)) { claim -> Text("${rewardClaimLabel(claim, vm.state.optJSONArray("rewards"), vm.state.optJSONArray("milestones"))} • ${if (claim.int("fulfilled") == 1) "Fulfilled" else "Pending"}", color = QuestColors.Muted) }
    }
}

@Composable internal fun BirthdayWishCard(
    vm: QuestViewModel,
    claim: JSONObject
) {
    val saved = claim.opt("birthday_wish") as? String ?: ""
    var wish by remember(saved) { mutableStateOf(saved) }
    QuestCard {
        Text("YOUR BIRTHDAY WISH", color = QuestColors.Gold, fontWeight = FontWeight.Bold)
        Text("The wish is entirely your choice, Tay. Choose anything you wish for. No coins to spend.", color = QuestColors.Muted)
        if (!vm.master && claim.int("fulfilled") == 0) {
            OutlinedTextField(wish, { wish = it.take(500) }, label = { Text("What is your birthday wish?") }, modifier = Modifier.fillMaxWidth(), minLines = 2)
            Text("${wish.length}/500", color = QuestColors.Muted)
            Button(enabled = !vm.working && wish.trim().isNotEmpty() && wish.trim() != saved, onClick = { vm.saveBirthdayWish(wish.trim()) }) { Text("Save my wish") }
        } else {
            Text(saved.ifBlank { "Tay can choose her wish whenever she is ready." }, color = QuestColors.Gold)
        }
    }
}

@Composable internal fun RecordsScreen(vm: QuestViewModel) {
    val evidence = vm.state.optJSONArray("evidence").objects()
    val notes = vm.state.optJSONArray("studyNotes").objects()
    val courses = vm.state.optJSONArray("curriculum").objects()
    var selectedCourse by remember { mutableStateOf("") }
    var grade by remember { mutableStateOf("") }
    var completed by remember { mutableStateOf(true) }
    var csv by remember { mutableStateOf("") }
    var schedule by remember { mutableStateOf("") }
    var schedulePreview by remember { mutableStateOf<JSONObject?>(null) }
    var scheduleNote by remember { mutableStateOf("") }
    var scheduleProof by remember { mutableStateOf<String?>(null) }
    var scheduleProofName by remember { mutableStateOf("") }
    var proofSnapshotId by remember { mutableStateOf<String?>(null) }
    var inspectedSnapshots by remember { mutableStateOf(setOf<String>()) }
    var pendingSnapshotDecision by remember { mutableStateOf<String?>(null) }
    val snapshot = vm.state.optJSONObject("schoolSnapshot")
    val verifiedSnapshot = vm.state.optJSONObject("verifiedSchoolSnapshot")
    val proofLauncher =
        rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
            if (uri != null) {
                val name = uri.lastPathSegment ?: "proof"
                vm.readProofBase64(uri) { encoded ->
                    scheduleProof = encoded
                    scheduleProofName = name
                    schedulePreview = null
                }
            }
        }
    val launcher =
        rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
            if (uri != null && selectedCourse.isNotEmpty()) vm.upload(uri, selectedCourse, if (completed) "completed" else "in_progress", grade)
        }
    val csvLauncher =
        rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
            if (uri != null) vm.importCsv(uri) { csv = it }
        }
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item { Header("USCI SYNC LAB", "Academic records remain unverified until reviewed.") }
        // The schedule endpoints are player-only; a Game Master sees the review card below instead.
        if (!vm.master) {
            item {
                QuestCard {
                    Text("COURSE SCHEDULE COPY", color = QuestColors.Gold, fontWeight = FontWeight.Black)
                    Text("Copy the Course Schedule table in USCI, including the column headings, and paste it here. This is a manual copy, not a live connection.", color = QuestColors.Muted)
                    OutlinedTextField(
                        schedule,
                        {
                            schedule = it.take(120000)
                            schedulePreview = null
                            scheduleNote = ""
                        },
                        label = { Text("Paste the portal schedule table") },
                        minLines = 5,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedButton(onClick = { proofLauncher.launch(arrayOf("application/pdf", "image/png", "image/jpeg")) }) {
                        Text(scheduleProofName.ifEmpty { "Attach optional proof" })
                    }
                    val schedulePayload = payload("schedule" to schedule).apply { scheduleProof?.let { put("file", it) } }
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        OutlinedButton(
                            enabled = !vm.working && schedule.isNotBlank(),
                            onClick = {
                                vm.request("import/schedule/preview", schedulePayload) { result ->
                                    schedulePreview = result
                                    scheduleNote = "Preview: ${result.optInt("count")} course rows · proof ${result.optInt("proof_score")}/100"
                                }
                            }
                        ) { Text("Preview schedule") }
                        Button(
                            enabled = !vm.working && schedule.isNotBlank(),
                            onClick = {
                                vm.execute("import/schedule", schedulePayload, "Schedule copy saved")
                                schedulePreview = null
                                scheduleNote = ""
                            }
                        ) { Text("Save schedule") }
                    }
                    if (scheduleNote.isNotEmpty()) Text(scheduleNote, color = QuestColors.Muted)
                    schedulePreview?.let { preview ->
                        Text("${preview.optString("verification_status").replace('_', ' ')} · proof ${preview.optInt("proof_score")}/100", color = QuestColors.Gold, fontWeight = FontWeight.Bold)
                        preview.optJSONObject("summary")?.let { summary ->
                            Text("${summary.optString("earnedCredits")} of ${summary.optString("totalCredits")} credits · ${summary.optString("percentComplete")}% complete", color = QuestColors.Muted, fontSize = 12.sp)
                        }
                    }
                }
            }
        }
        if (snapshot != null) {
            item {
                QuestCard {
                    Text("SAVED SCHEDULE COPY", color = QuestColors.Gold, fontWeight = FontWeight.Black)
                    val status = snapshot.optString("verification_status", "unverified_paste").replace('_', ' ')
                    Text(
                        "$status · proof ${snapshot.optInt("proof_score")}/100" +
                            snapshot.optString("saved").take(10).let { if (it.isEmpty()) "" else " · saved $it" },
                        color = QuestColors.Gold,
                        fontWeight = FontWeight.Bold
                    )
                    vm.state.optJSONObject("claimedProgress")?.let { claimed ->
                        Text(
                            "Claimed: ${claimed.optString("earnedCredits")} of ${claimed.optString("totalCredits")} credits · ${claimed.optInt("completedCourses")} courses complete · GPA ${claimed.optString("gpa", "—")}",
                            color = QuestColors.Muted,
                            fontSize = 12.sp
                        )
                    }
                    if (verifiedSnapshot != null) {
                        vm.state.optJSONObject("verifiedProgress")?.let { verified ->
                            Text(
                                "Verified: ${verified.optString("earnedCredits")} credits · ${verified.optInt("completedCourses")} courses complete",
                                color = QuestColors.Mint,
                                fontSize = 12.sp
                            )
                        }
                    } else {
                        Text("No verified copy yet.", color = QuestColors.Muted, fontSize = 12.sp)
                    }
                    if (!snapshot.isNull("review_notes")) {
                        snapshot.optString("review_notes").takeIf { it.isNotEmpty() }?.let {
                            Text("Review notes: $it", color = QuestColors.Muted, fontSize = 12.sp)
                        }
                    }
                    if (vm.master) {
                        // A snapshot with attached proof must be inspected before it can be
                        // verified, the same gate iOS and the evidence queue use. optString on a
                        // JSON null returns "null", so the attachment check uses isNull first.
                        val snapshotId = snapshot.optString("id")
                        val hasProof = !snapshot.isNull("evidence_ref") && snapshot.optString("evidence_ref").isNotEmpty()
                        val proofInspected = !hasProof || inspectedSnapshots.contains(snapshotId)
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            if (hasProof) {
                                OutlinedButton(onClick = { proofSnapshotId = snapshotId }) { Text("Inspect proof") }
                            }
                            OutlinedButton(
                                enabled = proofInspected,
                                onClick = { pendingSnapshotDecision = "verify" }
                            ) { Text("Verify snapshot") }
                            OutlinedButton(onClick = { pendingSnapshotDecision = "flag" }) { Text("Flag snapshot") }
                        }
                    }
                }
            }
        }
        item {
            QuestCard {
                Text("IMPORT RECORD", color = QuestColors.Gold, fontWeight = FontWeight.Black)
                Text("Choose a school progress CSV. Imported rows are staged, not automatically approved.", color = QuestColors.Muted)
                OutlinedButton(onClick = { csvLauncher.launch(arrayOf("text/*", "text/csv", "application/vnd.ms-excel")) }) { Text("Select CSV") }
                if (csv.isNotEmpty()) {
                    Text("CSV loaded (${csv.length} characters)", color = QuestColors.Muted)
                    Button(enabled = !vm.working, onClick = { vm.request("import/preview", payload("csv" to csv)) { result -> vm.setNotice("Matched ${result.optJSONArray("matched")?.length() ?: 0}; unknown ${result.optJSONArray("unknown")?.length() ?: 0}") } }) { Text("Preview mapping") }
                    Button(enabled = !vm.working, onClick = { vm.execute("import/stage", payload("csv" to csv), "Rows staged for review") }) { Text("Stage import") }
                }
            }
        }
        item {
            QuestCard {
                Text("UPLOAD OFFICIAL EVIDENCE", color = QuestColors.Gold, fontWeight = FontWeight.Black)
                Text("Select the course and attach an actual school screenshot or PDF. Do not include unrelated personal information.", color = QuestColors.Muted)
                var dropdown by remember { mutableStateOf(false) }
                Box {
                    OutlinedButton(onClick = { dropdown = true }) { Text(courses.firstOrNull { it.string("id") == selectedCourse }?.string("name") ?: "Choose course") }
                    DropdownMenu(expanded = dropdown, onDismissRequest = { dropdown = false }) {
                        courses.forEach { course ->
                            DropdownMenuItem(text = { Text(course.string("name")) }, onClick = {
                                selectedCourse = course.string("id")
                                dropdown = false
                            })
                        }
                    }
                }
                OutlinedTextField(grade, { grade = it }, label = { Text("Grade, if available") })
                // One On/Off control for TalkBack: the label is part of the checkbox instead of
                // a bare box beside text it does not describe (DIP-247).
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.toggleable(value = completed, role = Role.Checkbox, onValueChange = { completed = it })
                ) {
                    Checkbox(checked = completed, onCheckedChange = null)
                    Text("Course completed")
                }
                Button(enabled = selectedCourse.isNotEmpty() && !vm.working, onClick = { launcher.launch(arrayOf("image/png", "image/jpeg", "application/pdf")) }) { Text("Attach proof for review") }
            }
        }
        item { Text("EVIDENCE HISTORY", color = QuestColors.Gold, fontWeight = FontWeight.Bold) }
        if (evidence.isEmpty()) item { Text("No evidence uploaded yet. Attach a school screenshot or PDF above.", color = QuestColors.Muted) }
        items(evidence.take(40)) { e ->
            QuestCard {
                Text("${e.string("course_id")} • ${e.string("status")}")
                Text("${e.string("state")}  •  ${e.string("source")}", color = QuestColors.Muted)
            }
        }
        item { Text("STUDY NOTES", color = QuestColors.Gold, fontWeight = FontWeight.Bold) }
        if (notes.isEmpty()) item { Text("Saved Ellie notes will appear here.", color = QuestColors.Muted) }
        items(notes.take(20)) { note ->
            QuestCard {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text("${note.string("course_id")} • ${note.string("module_name")}", fontWeight = FontWeight.SemiBold)
                        Text("${note.string("mode").uppercase()} • ${note.string("prompt")}", color = QuestColors.Muted, fontSize = 12.sp)
                        Text(note.string("response").take(220), color = QuestColors.Cream, fontSize = 13.sp, maxLines = 4)
                    }
                    TextButton(enabled = !vm.working, onClick = { vm.deleteStudyNote(note.string("id")) }) { Text("Delete") }
                }
            }
        }
    }
    proofSnapshotId?.let { id ->
        ScheduleProofDialog(vm, id, onLoaded = { inspectedSnapshots = inspectedSnapshots + id }) { proofSnapshotId = null }
    }
    pendingSnapshotDecision?.let { decision ->
        val snapshotId = snapshot?.optString("id").orEmpty()
        AlertDialog(
            containerColor = QuestColors.RoomMid,
            onDismissRequest = { pendingSnapshotDecision = null },
            title = { Text(if (decision == "verify") "Verify this schedule snapshot?" else "Flag this schedule snapshot?") },
            text = { Text("This updates the player's verified record and notifies them.") },
            confirmButton = {
                TextButton(onClick = {
                    pendingSnapshotDecision = null
                    vm.execute(
                        "import/schedule/review",
                        payload("id" to snapshotId, "decision" to decision),
                        if (decision == "verify") "Schedule snapshot verified" else "Schedule snapshot flagged"
                    )
                }) { Text(if (decision == "verify") "Verify snapshot" else "Flag snapshot") }
            },
            dismissButton = { TextButton(onClick = { pendingSnapshotDecision = null }) { Text("Cancel") } }
        )
    }
}
