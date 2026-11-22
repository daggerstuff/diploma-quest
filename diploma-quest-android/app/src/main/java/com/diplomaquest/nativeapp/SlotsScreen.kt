package com.diplomaquest.nativeapp

import android.os.SystemClock
import android.provider.Settings
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInWindow
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.core.content.edit
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.diplomaquest.nativeapp.ui.theme.EllieMascot
import kotlinx.coroutines.delay
import kotlin.math.roundToInt

private val pixelShape = RoundedCornerShape(4.dp)

@Composable fun ArcadeScreen(
    vm: QuestViewModel,
    onBack: () -> Unit
) {
    val context = LocalContext.current
    val view = LocalView.current
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val prefs = remember { context.getSharedPreferences("dq_arcade", 0) }
    var calm by remember { mutableStateOf(prefs.getBoolean("calm", false)) }
    var sound by remember { mutableStateOf(prefs.getBoolean("sound", true)) }
    var haptics by remember { mutableStateOf(prefs.getBoolean("haptics", true)) }
    var settings by remember { mutableStateOf(false) }
    var help by remember { mutableStateOf(!vm.slotsHowToSeen) }
    var highRollerOpen by remember { mutableStateOf(false) }
    var foreground by remember { mutableStateOf(lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) }
    var stageVisible by remember { mutableStateOf(true) }
    DisposableEffect(lifecycle) {
        val observer = LifecycleEventObserver { _, _ -> foreground = lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED) }
        lifecycle.addObserver(observer)
        onDispose { lifecycle.removeObserver(observer) }
    }
    val animatorScaleOff = remember(foreground) { Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f }
    val reduceMotion = calm || animatorScaleOff
    val feedback = rememberArcadeFeedback(sound, haptics, foreground)
    val game = rememberArcadePresentation(vm, feedback, reduceMotion, foreground && !settings && !help)
    val scroll = rememberScrollState()
    var reelTop by remember { mutableFloatStateOf(0f) }
    var reelBottom by remember { mutableFloatStateOf(0f) }
    var viewportTop by remember { mutableFloatStateOf(0f) }
    var viewportBottom by remember { mutableFloatStateOf(0f) }
    LaunchedEffect(game.pendingSpin, game.phase, reelTop, reelBottom, viewportTop, viewportBottom) {
        if (game.pendingSpin && game.phase == ArcadePhase.ROLLING) {
            val reelHeight = reelBottom - reelTop
            val viewportHeight = viewportBottom - viewportTop
            val delta =
                when {
                    // A reel taller than the viewport cannot satisfy both edges; align its
                    // top instead of scrolling up and down on every recomposition.
                    reelHeight > viewportHeight -> reelTop - viewportTop

                    reelTop < viewportTop -> reelTop - viewportTop

                    reelBottom > viewportBottom -> reelBottom - viewportBottom

                    else -> 0f
                }
            if (delta != 0f) scroll.scrollTo(scroll.value + delta.roundToInt())
        }
    }
    LaunchedEffect(game.phase) {
        if (game.phase == ArcadePhase.IMPACT || game.phase == ArcadePhase.COUNTER) scroll.scrollTo(0)
    }
    LaunchedEffect(game.raid != null) { if (game.raid != null) scroll.scrollTo(0) }
    LaunchedEffect(foreground) { if (foreground) vm.refresh() }
    LaunchedEffect(vm.working, game.deferredSpin) {
        if (!vm.working) game.resumeDeferredSpin()
    }
    val casino = vm.casino
    var nextIn by remember { mutableIntStateOf(casino.optInt("nextSpinInSec")) }
    LaunchedEffect(casino.optInt("spins"), casino.optInt("nextSpinInSec"), foreground) {
        if (!foreground) return@LaunchedEffect
        val seconds = casino.optInt("nextSpinInSec")
        val until = SystemClock.elapsedRealtime() + seconds * 1000L
        do {
            nextIn = ((until - SystemClock.elapsedRealtime() + 999) / 1000).toInt().coerceAtLeast(0)
            if (nextIn == 0) break
            delay(1000)
        } while (true)
        if (seconds > 0) {
            while (vm.working) delay(250)
            vm.refresh()
        }
    }
    val error = game.readError.ifEmpty { vm.error }
    val density = LocalDensity.current
    val window = LocalWindowInfo.current.containerSize
    val compact = density.fontScale >= 1.5f || window.height < with(density) { 520.dp.roundToPx() }
    val wide = window.width >= with(density) { 600.dp.roundToPx() }
    val allowance = "Jackpot allowance: ${casino.optInt("room")} / ${casino.optInt("roomCap", 60)} coins this week. Study rewards are separate."
    val refill = "${casino.optInt("spins")}/${casino.optInt("spinsCap", 50)} SPINS · ${if (nextIn > 0) "+1 in %d:%02d".format(nextIn / 60, nextIn % 60) else "Ready"}"
    Surface(color = ArcadePalette.ink, contentColor = ArcadePalette.parchment) {
        Column(Modifier.fillMaxSize()) {
            Column(
                Modifier
                    .heightIn(max = 220.dp)
                    .verticalScroll(rememberScrollState())
            ) {
                Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    TextButton(onClick = onBack, modifier = Modifier.weight(1f)) { Text("Back to quests", modifier = Modifier.fillMaxWidth()) }
                    TextButton(onClick = { help = true }) { Text("Help") }
                    TextButton(onClick = { highRollerOpen = true }) { Text("High Roller") }
                    IconButton(onClick = { settings = true }, modifier = Modifier.semantics { contentDescription = "Arcade settings" }) {
                        Icon(Icons.Default.Settings, contentDescription = null, tint = ArcadePalette.gold)
                    }
                }
                val wallet = vm.state.optJSONObject("player")
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        "${game.coins} COINS  ·  ${casino.optInt("shields")}/3 SHIELDS",
                        color = ArcadePalette.mint,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier.weight(1f)
                    )
                }
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        "${wallet?.optInt("arcadeCoins") ?: 0} ARCADE · ${wallet?.optInt("studyCoins") ?: 0} STUDY — study coins are funded; arcade coins are play money.",
                        color = ArcadePalette.mint,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier.weight(1f)
                    )
                }
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    val arcadeCoins = vm.state.optJSONObject("player")?.optInt("arcadeCoins") ?: 0
                    OutlinedButton(enabled = !vm.working && !game.busy && arcadeCoins >= 20, onClick = { vm.buyArcade("spins") }, shape = pixelShape, modifier = Modifier.weight(1f)) { Text("+5 spins · 20 arcade") }
                    OutlinedButton(enabled = !vm.working && !game.busy && arcadeCoins >= 30, onClick = { vm.buyArcade("shield") }, shape = pixelShape, modifier = Modifier.weight(1f)) { Text("+1 shield · 30 arcade") }
                }
            }
            BoxWithConstraints(
                Modifier
                    .weight(1f)
                    .fillMaxWidth()
            ) {
                val stageMaxHeight = maxHeight
                val stageHeight = (stageMaxHeight * .42f).coerceIn(148.dp, 270.dp)
                Column(
                    Modifier
                        .widthIn(max = 720.dp)
                        .fillMaxSize()
                        .align(Alignment.TopCenter)
                ) {
                    Column(
                        Modifier
                            .weight(1f)
                            .fillMaxWidth()
                            .onGloballyPositioned {
                                viewportTop = it.positionInWindow().y
                                viewportBottom = viewportTop + it.size.height
                            }.verticalScroll(scroll),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Box {
                            val treasureOpen =
                                when {
                                    game.pendingDig != null && game.phase == ArcadePhase.REVEAL -> game.impact.value
                                    game.raid?.complete == true -> 1f
                                    else -> 0f
                                }
                            val frame =
                                ArcadeSceneFrame(
                                    game.camp,
                                    game.phase,
                                    game.impact.value,
                                    game.celebration.value,
                                    game.turn?.jackpot == true,
                                    game.raid != null,
                                    treasureOpen,
                                    game.turn?.counter?.blocked == true,
                                    game.digReceipt?.optInt("loot") == 0
                                )
                            ArcadeStage(
                                frame,
                                foreground && stageVisible && !help && !settings && !reduceMotion,
                                Modifier.fillMaxWidth().height(stageHeight).onGloballyPositioned { coordinates ->
                                    val bounds = coordinates.boundsInWindow()
                                    stageVisible = bounds.bottom > 0 && bounds.top < view.height && bounds.height > 0
                                }
                            )
                            Surface(color = ArcadePalette.ink.copy(alpha = .88f), shape = pixelShape, modifier = Modifier.align(Alignment.TopStart).padding(12.dp)) {
                                Text(
                                    stageCaption(game),
                                    color = ArcadePalette.gold,
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Bold,
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp).semantics { liveRegion = LiveRegionMode.Polite }
                                )
                            }
                        }
                        val collection = vm.casino.optJSONObject("collection")
                        val tiers = collection?.optJSONArray("perTier")
                        if (tiers != null) {
                            Row(Modifier.padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                for (i in 0 until tiers.length()) {
                                    val tier = tiers.optJSONObject(i) ?: continue
                                    val cleared = tier.optInt("cleared")
                                    val total = tier.optInt("total", 8).coerceAtLeast(1)
                                    Surface(
                                        color = if (cleared >= total) ArcadePalette.gold else ArcadePalette.panel,
                                        shape = pixelShape,
                                        modifier = Modifier.semantics { contentDescription = "Camp tier ${tier.optInt("tier")}: $cleared of $total cleared" }
                                    ) {
                                        Text(
                                            "T${tier.optInt("tier")} $cleared/$total",
                                            color = if (cleared >= total) ArcadePalette.ink else ArcadePalette.parchment,
                                            fontSize = 10.sp,
                                            modifier = Modifier.padding(horizontal = 6.dp, vertical = 3.dp)
                                        )
                                    }
                                }
                            }
                        }
                        if (game.raid == null) {
                            CampCaption(game.camp)
                        } else {
                            RaidBoard(game, !vm.working && error.isEmpty(), reduceMotion)
                        }
                        Column(
                            Modifier
                                .padding(horizontal = 16.dp)
                                .background(ArcadePalette.panel, pixelShape)
                                .border(3.dp, ArcadePalette.gold, pixelShape)
                                .padding(12.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Text("THE FORTUNE MACHINE", color = ArcadePalette.gold, fontWeight = FontWeight.Black, fontSize = 16.sp)
                            Row(
                                Modifier
                                    .fillMaxWidth()
                                    .onGloballyPositioned {
                                        reelTop = it.positionInWindow().y
                                        reelBottom = reelTop + it.size.height
                                    }.pointerInput(game, reduceMotion) {
                                        var total = 0f
                                        detectVerticalDragGestures(
                                            onDragStart = { total = 0f },
                                            onDragEnd = { if (total < -40f) game.spin() },
                                            onDragCancel = { total = 0f }
                                        ) { _, dy -> total += dy }
                                    },
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                repeat(3) { index ->
                                    ArcadeReel(
                                        game.turn?.reels?.get(index) ?: arcadeSymbols[index],
                                        game.pendingSpin && game.stopped <= index,
                                        reduceMotion || !foreground,
                                        index,
                                        Modifier.weight(1f)
                                    )
                                }
                                ArcadeLever(game)
                            }
                            Text(
                                if (game.pendingSpin) {
                                    if (reduceMotion) {
                                        "READING YOUR TURN"
                                    } else if (game.stopped == 0) {
                                        "REELS ROLLING"
                                    } else {
                                        "LOCKING IN…"
                                    }
                                } else {
                                    "Made for your next chapter, Tay."
                                },
                                color = ArcadePalette.parchment,
                                fontSize = 12.sp
                            )
                        }
                        EllieArcadeRibbon(game, vm.birthday.optBoolean("eligible"), !reduceMotion && foreground)
                        if (!game.busy) {
                            game.turn?.let { turn ->
                                Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                    Text(if (turn.jackpot) "MEGA JACKPOT!" else "SPIN RESULT", color = ArcadePalette.gold, fontWeight = FontWeight.Black)
                                    SlotBanner(
                                        turn.label,
                                        turn.jackpot || turn.awards.coins > 0,
                                        Modifier.semantics { liveRegion = LiveRegionMode.Polite }
                                    )
                                    val prizes =
                                        buildList {
                                            if (turn.awards.coins > 0) add("+${turn.awards.coins} coins")
                                            if (turn.awards.spins > 0) add("+${turn.awards.spins} spins")
                                            if (turn.awards.shields > 0) add("+${turn.awards.shields} shields")
                                        }
                                    if (prizes.isNotEmpty()) Text(prizes.joinToString(" · "), color = ArcadePalette.gold)
                                    turn.attack?.let { Text(if (it.destroyed) "CAMP LEVELED!" else "${it.damage} DAMAGE!", color = ArcadePalette.gold) }
                                    turn.counter?.let { Text(it.label, color = if (it.blocked) ArcadePalette.mint else ArcadePalette.warning) }
                                }
                            }
                        }
                        game.digReceipt?.let { receipt ->
                            Text(
                                if (receipt.optBoolean("done")) "RAID COMPLETE · +${receipt.optInt("loot")} coins on the final dig" else "TREASURE FOUND · +${receipt.optInt("loot")} coins",
                                color = ArcadePalette.gold,
                                modifier = Modifier.padding(horizontal = 16.dp).semantics { liveRegion = LiveRegionMode.Polite }
                            )
                        }
                        if (error.isNotEmpty()) {
                            Column(Modifier.padding(horizontal = 16.dp)) {
                                Text(error, color = ArcadePalette.warning)
                                TextButton(onClick = game::sync, enabled = !vm.working) { Text("Sync arcade") }
                            }
                        }
                        if (compact) Text(allowance, color = ArcadePalette.parchment, fontSize = 12.sp, modifier = Modifier.padding(horizontal = 16.dp))
                        Text(
                            "${casino.optInt("trophies")} camps cleared · Your progress is safe with your quest.",
                            color = ArcadePalette.parchment,
                            fontSize = 12.sp,
                            modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp)
                        )
                    }
                    Surface(
                        color = ArcadePalette.panel,
                        contentColor = ArcadePalette.parchment,
                        modifier =
                            Modifier
                                .fillMaxWidth()
                                .heightIn(max = (stageMaxHeight - stageHeight).coerceAtLeast(96.dp))
                    ) {
                        Column(
                            Modifier
                                .verticalScroll(rememberScrollState())
                                .padding(12.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            if (compact && wide) {
                                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                                    Text(refill, color = ArcadePalette.gold, fontSize = 12.sp, modifier = Modifier.weight(1f))
                                    ArcadeSpinButton(game, vm.working, casino.optInt("spins"), error, Modifier.weight(2f))
                                }
                            } else {
                                ArcadeSpinButton(game, vm.working, casino.optInt("spins"), error, Modifier.fillMaxWidth())
                                Column(
                                    Modifier.verticalScroll(rememberScrollState()),
                                    verticalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    Text(refill, color = ArcadePalette.gold, fontSize = if (compact) 12.sp else 16.sp)
                                    if (!compact) Text(allowance, color = ArcadePalette.parchment, fontSize = 12.sp)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    if (settings) {
        ArcadeSettings(
            sound,
            haptics,
            calm,
            changeSound = {
                sound = it
                prefs.edit { putBoolean("sound", it) }
            },
            changeHaptics = {
                haptics = it
                prefs.edit { putBoolean("haptics", it) }
            },
            changeCalm = {
                calm = it
                prefs.edit { putBoolean("calm", it) }
            },
            preview = { feedback.play(ArcadeCue.JACKPOT) },
            close = { settings = false }
        )
    }
    if (help) {
        AlertDialog(
            onDismissRequest = {
                help = false
                vm.markSlotsHowToSeen()
            },
            shape = pixelShape,
            containerColor = ArcadePalette.panel,
            title = { Text("WELCOME TO ELLIE'S ARCADE", color = ArcadePalette.gold) },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    EllieMascot("guide", Modifier.size(90.dp), motionEnabled = !reduceMotion)
                    Text("Tay, I saved the best seat for you. Match three reels for a jackpot. Hammers break down rival camps, flags open a three-dig treasure raid, and shields protect your play wallet.")
                    Text("One raid hides a trap: digging it costs 3 arcade coins, or a spin when your arcade wallet is empty, and ends the raid. After the third dig you can bank the loot or risk it for double.")
                    Text("One spin refills every 2 minutes. Clearing a full camp cycle raises your spin cap by one, up to ten. Study coins never play here: buy spins or shields with arcade coins, or earn them by studying. Sound, haptics and calm motion are yours to choose in Settings.")
                }
            },
            confirmButton = {
                Button(onClick = {
                    help = false
                    vm.markSlotsHowToSeen()
                }, shape = pixelShape) { Text("Let's play") }
            }
        )
    }
    if (highRollerOpen) {
        Dialog(
            onDismissRequest = { highRollerOpen = false },
            properties = DialogProperties(usePlatformDefaultWidth = false)
        ) {
            HighRollerScreen(vm, onClose = { highRollerOpen = false })
        }
    }
}

@Composable private fun ArcadeSpinButton(
    game: ArcadePresentation,
    working: Boolean,
    spins: Int,
    error: String,
    modifier: Modifier
) {
    Button(
        onClick = game::spin,
        enabled = !game.busy && !working && !game.activeRaid && spins > 0 && error.isEmpty(),
        shape = pixelShape,
        colors = ButtonDefaults.buttonColors(containerColor = ArcadePalette.gold, contentColor = ArcadePalette.ink),
        modifier = modifier.heightIn(min = 56.dp)
    ) {
        Text(
            when {
                game.pendingSpin -> "SPINNING…"
                error.isNotEmpty() -> "SYNC TO CONTINUE"
                game.activeRaid -> "FINISH YOUR RAID"
                game.busy -> "UNCOVERING…"
                spins <= 0 -> "REFILLING"
                else -> "SPIN!"
            },
            fontSize = 22.sp,
            fontWeight = FontWeight.Black
        )
    }
}

@Composable private fun CampCaption(camp: ArcadeCamp) {
    Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(camp.name, color = ArcadePalette.gold, fontWeight = FontWeight.Black, fontSize = 20.sp)
        Text(camp.world, color = ArcadePalette.parchment, fontSize = 12.sp)
        LinearProgressIndicator(
            progress = { (camp.hp.toFloat() / camp.maxHp).coerceIn(0f, 1f) },
            color = ArcadePalette.mint,
            trackColor = ArcadePalette.panel,
            modifier = Modifier.fillMaxWidth().height(5.dp).semantics { stateDescription = "${camp.hp} of ${camp.maxHp} camp strength" }
        )
        Text("${camp.hp} / ${camp.maxHp} strength · ${camp.bonus} coin camp bonus", color = ArcadePalette.parchment, fontSize = 12.sp)
    }
}

@Composable private fun ArcadeLever(game: ArcadePresentation) {
    var pulled by remember { mutableFloatStateOf(0f) }
    Column(
        Modifier
            .width(38.dp)
            .height(100.dp)
            .pointerInput(game.busy) {
                var total = 0f
                detectVerticalDragGestures(
                    onDragStart = { total = 0f },
                    onDragEnd = {
                        if (total > 24f) game.spin()
                        pulled = 0f
                    },
                    onDragCancel = { pulled = 0f }
                ) { _, dy ->
                    total += dy
                    pulled = total.coerceIn(0f, 48f)
                }
            },
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Text("PULL", color = ArcadePalette.gold, fontSize = 8.sp, fontWeight = FontWeight.Black)
        Box(Modifier.width(6.dp).height((34 + pulled * .6f).dp).background(ArcadePalette.gold))
        Box(Modifier.size(18.dp).background(ArcadePalette.plum, pixelShape))
    }
}

@Composable private fun RaidBoard(
    game: ArcadePresentation,
    enabled: Boolean,
    calm: Boolean
) {
    val board = game.raid ?: return
    Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(if (board.complete) "RAID CLEARED" else "TREASURE RAID", color = ArcadePalette.gold, fontWeight = FontWeight.Black, fontSize = 20.sp)
        Text(
            when {
                game.pendingDig != null -> "Ellie's unearthing your treasure…"
                board.trapped -> "A trap ended the raid. The loot is gone."
                board.complete && !board.settled -> "All three digs are yours. Bank it or risk it for double."
                board.complete -> "Raid settled. No more digs."
                else -> "${board.digs} of 3 digs used. Choose your next spot."
            },
            color = ArcadePalette.parchment,
            fontSize = 12.sp
        )
        for (row in 0 until (board.spots.size + 1) / 2) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                repeat(2) { column ->
                    val index = row * 2 + column
                    if (index < board.spots.size) {
                        ArcadeDigTile(index, board.spots[index], enabled && !game.busy && !board.complete, calm, Modifier.weight(1f)) { game.dig(index) }
                    } else {
                        Spacer(Modifier.weight(1f))
                    }
                }
            }
        }
        if (board.complete) {
            Text(
                if (board.trapped) "Final loot: 0 arcade coins (lost to a trap)." else "Final loot: ${board.bank} arcade coins.",
                color = ArcadePalette.parchment
            )
            if (!board.settled) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(enabled = enabled && !game.busy, onClick = { game.gamble(false) }, shape = pixelShape) { Text("Bank ${board.bank}") }
                    Button(enabled = enabled && !game.busy, onClick = { game.gamble(true) }, shape = pixelShape) { Text("Risk it for double") }
                }
            }
        }
    }
}

private fun stageCaption(game: ArcadePresentation): String =
    when (game.phase) {
        ArcadePhase.ROLLING -> {
            "A LITTLE MAGIC IS IN MOTION"
        }

        ArcadePhase.IMPACT -> {
            "HAMMER TIME"
        }

        ArcadePhase.COLLAPSE -> {
            "CAMP LEVELED!"
        }

        ArcadePhase.NEXT_CAMP -> {
            "A NEW ADVENTURE ARRIVES"
        }

        ArcadePhase.COUNTER -> {
            if (game.turn?.counter?.blocked == true) "ELLIE'S SHIELD HELD" else "RIVAL COUNTER-RAID"
        }

        ArcadePhase.DIGGING -> {
            "FOLLOW THE SPARKLE"
        }

        ArcadePhase.REVEAL -> {
            if (game.turn?.jackpot == true) "MAKE A LITTLE WISH, TAY" else "YOUR TREASURE, UNCOVERED"
        }

        ArcadePhase.READY -> {
            if (game.raid != null) {
                "ELLIE'S TREASURE GROVE"
            } else {
                game.camp.condition.caption
                    .uppercase()
            }
        }
    }

@Composable private fun EllieArcadeRibbon(
    game: ArcadePresentation,
    birthday: Boolean,
    motion: Boolean
) {
    val mood =
        when {
            game.phase == ArcadePhase.ROLLING || game.phase == ArcadePhase.DIGGING -> "thinking"
            game.turn?.jackpot == true || game.turn?.attack?.destroyed == true || game.raid?.complete == true -> "celebrate"
            else -> "encourage"
        }
    val line =
        when {
            game.phase == ArcadePhase.ROLLING -> "Little wheels, big adventure. I'm cheering for you, Tay."
            game.phase == ArcadePhase.IMPACT || game.phase == ArcadePhase.COLLAPSE -> "One less thing standing in your way."
            game.phase == ArcadePhase.NEXT_CAMP -> "A fresh chapter, and I'm right here with you."
            game.pendingDig != null -> "Let's see what this little corner is hiding…"
            game.raid?.complete == true -> "Three digs, one happy elephant. Ready for another adventure?"
            game.turn?.jackpot == true && birthday -> "That one's for you, birthday girl."
            game.turn?.jackpot == true -> "Tay, look at that haul!"
            game.activeRaid -> "Pick your three spots. I'll keep watch."
            else -> "Your move, Tay. Let's make a little magic."
        }
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        EllieMascot(mood, Modifier.size(64.dp), "Ellie cheering for Tay", motionEnabled = motion)
        Text(line, modifier = Modifier.weight(1f).padding(start = 8.dp), color = ArcadePalette.parchment, fontSize = 14.sp)
    }
}

@Composable private fun ArcadeSettings(
    sound: Boolean,
    haptics: Boolean,
    calm: Boolean,
    changeSound: (Boolean) -> Unit,
    changeHaptics: (Boolean) -> Unit,
    changeCalm: (Boolean) -> Unit,
    preview: () -> Unit,
    close: () -> Unit
) {
    AlertDialog(
        onDismissRequest = close,
        shape = pixelShape,
        containerColor = ArcadePalette.panel,
        title = { Text("MAKE YOURSELF AT HOME", color = ArcadePalette.gold) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                ArcadeSwitch("Sound effects", sound, changeSound)
                ArcadeSwitch("Haptic feedback", haptics, changeHaptics)
                ArcadeSwitch("Calm motion", calm, changeCalm)
                Text("Short game sounds respect silent mode, volume and Do Not Disturb. Haptics also follow your phone's touch-feedback setting.")
                OutlinedButton(onClick = preview, enabled = sound || haptics, shape = pixelShape) { Text("Try feedback") }
            }
        },
        confirmButton = { TextButton(onClick = close) { Text("Back to the adventure") } }
    )
}

@Composable private fun ArcadeSwitch(
    label: String,
    checked: Boolean,
    change: (Boolean) -> Unit
) {
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 48.dp)
            .toggleable(value = checked, role = Role.Switch, onValueChange = change)
            .semantics {
                contentDescription = label
                stateDescription = if (checked) "On" else "Off"
            },
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(label, color = ArcadePalette.parchment, modifier = Modifier.weight(1f))
        Switch(checked = checked, onCheckedChange = null)
    }
}
