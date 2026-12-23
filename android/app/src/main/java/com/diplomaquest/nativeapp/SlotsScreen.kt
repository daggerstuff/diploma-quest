package com.diplomaquest.nativeapp

import android.os.SystemClock
import android.provider.Settings
import android.view.View
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.core.content.edit
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.diplomaquest.nativeapp.ui.theme.EllieMascot
import com.diplomaquest.nativeapp.ui.theme.QuestColors
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONArray

private val pixelShape = RoundedCornerShape(14.dp)

// The compact art keeps a read-at-a-glance floor while the HUD, caption and outcome scroll with
// the rest of the machine, so nothing is measured inside a second viewport.
private val compactArtHeight = 96.dp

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
    var turbo by remember { mutableStateOf(prefs.getBoolean("turbo", false)) }
    var settings by remember { mutableStateOf(false) }
    var help by remember { mutableStateOf(!vm.slotsHowToSeen) }
    var highRollerOpen by remember { mutableStateOf(false) }
    var shop by remember { mutableStateOf(false) }
    var foreground by remember { mutableStateOf(lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) }
    DisposableEffect(lifecycle) {
        val observer = LifecycleEventObserver { _, _ -> foreground = lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED) }
        lifecycle.addObserver(observer)
        onDispose { lifecycle.removeObserver(observer) }
    }
    val animatorScaleOff = remember(foreground) { Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f }
    val reduceMotion = calm || animatorScaleOff
    val feedback = rememberArcadeFeedback(sound, haptics, foreground)
    val game = rememberArcadePresentation(vm, feedback, reduceMotion, turbo, foreground && !settings && !help)
    val scroll = rememberScrollState()
    // Opening a raid returns the scene to its first frame; the cabinet itself never scrolls, so
    // this is the only scroll that ever happens on the play surface.
    LaunchedEffect(game.raid != null) { if (game.raid != null) scroll.animateScrollTo(0) }
    LaunchedEffect(foreground) { if (foreground) vm.refresh() }
    LaunchedEffect(vm.working, game.deferredSpin) {
        if (!vm.working) game.resumeDeferredSpin()
    }
    LaunchedEffect(vm.working, game.deferredDig) {
        if (!vm.working) game.resumeDeferredDig()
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
    val allowance = "Jackpot allowance: ${casino.optInt("room")} / ${casino.optInt("roomCap", 60)} coins this week. Study rewards are separate."
    val refill = "${casino.optInt("spins")}/${casino.optInt("spinsCap", 50)} SPINS · ${if (nextIn > 0) "+1 in %d:%02d".format(nextIn / 60, nextIn % 60) else "Ready"}"
    val wallet = vm.state.optJSONObject("player")
    val arcadeCoins = wallet?.optInt("arcadeCoins") ?: 0
    // At the largest font scales a phone-height window cannot pay for the pinned header rows,
    // the tab bar and the control bar at once: the play box collapsed to the bar's own height
    // and the reels measured zero pixels. In that window the header rows join the play page's
    // scroll content instead of pinning above it, so the machine keeps a real viewport.
    // The width bound keeps this to the stacked layout: the side-by-side branch has no page
    // scroll for the rows to join, so a short wide window keeps its pinned chrome.
    val compactChrome = LocalConfiguration.current.let { it.screenHeightDp < 480 && it.screenWidthDp < 600 && it.fontScale > 1.25f }
    val arcadeChrome: @Composable () -> Unit = {
        // The bar and the wallet strip are pinned rows: nothing above the cabinet scrolls, so
        // the machine, the reels and the spin button always sit exactly where they started.
        // In a compact window they join the play page's scroll content instead (see below).
        Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            // Every control keeps a real touch target at the largest font scale. The three text
            // buttons share the leftover width and ellipsize, so the settings button can no
            // longer be measured at zero width and vanish off the row.
            TextButton(onClick = onBack, contentPadding = PaddingValues(horizontal = 4.dp, vertical = 4.dp), modifier = Modifier.weight(1f)) {
                Text("Back to quests", fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            TextButton(onClick = { highRollerOpen = true }, contentPadding = PaddingValues(horizontal = 4.dp, vertical = 4.dp), modifier = Modifier.weight(1f)) {
                Text("High Roller", fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            TextButton(onClick = { shop = true }, contentPadding = PaddingValues(horizontal = 4.dp, vertical = 4.dp), modifier = Modifier.weight(1f)) {
                Text("Shop", fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            IconButton(onClick = { settings = true }, modifier = Modifier.size(48.dp).semantics { contentDescription = "Arcade settings" }) {
                Icon(Icons.Default.Settings, contentDescription = null, tint = ArcadePalette.gold)
            }
        }
        if (LocalConfiguration.current.fontScale <= 1.25f) {
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 2.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                PigUpMiniPlaque("GRAND", "${casino.optInt("room")}/${casino.optInt("roomCap", 60)}", ArcadePalette.grandTop, ArcadePalette.grandBottom, Modifier.weight(1f))
                PigUpMiniPlaque("MAJOR", "${game.camp.hp}/${game.camp.maxHp} HP", ArcadePalette.majorTop, ArcadePalette.majorBottom, Modifier.weight(1f))
                PigUpMiniPlaque("MINOR", "$arcadeCoins", ArcadePalette.minorTop, ArcadePalette.minorBottom, Modifier.weight(1f))
                PigUpMiniPlaque("MINI", "${casino.optInt("spins")} · ${casino.optInt("shields")}S", ArcadePalette.miniTop, ArcadePalette.miniBottom, Modifier.weight(1f))
            }
        } else {
            // Large fonts used to hide these entirely; keep them, scrollable, instead.
            Row(
                Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 12.dp, vertical = 2.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                PigUpMiniPlaque("GRAND", "${casino.optInt("room")}/${casino.optInt("roomCap", 60)}", ArcadePalette.grandTop, ArcadePalette.grandBottom, Modifier.widthIn(min = 92.dp))
                PigUpMiniPlaque("MAJOR", "${game.camp.hp}/${game.camp.maxHp} HP", ArcadePalette.majorTop, ArcadePalette.majorBottom, Modifier.widthIn(min = 92.dp))
                PigUpMiniPlaque("MINOR", "$arcadeCoins", ArcadePalette.minorTop, ArcadePalette.minorBottom, Modifier.widthIn(min = 92.dp))
                PigUpMiniPlaque("MINI", "${casino.optInt("spins")} · ${casino.optInt("shields")}S", ArcadePalette.miniTop, ArcadePalette.miniBottom, Modifier.widthIn(min = 92.dp))
            }
        }
        Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(
                "${game.coins} COINS  ·  ${casino.optInt("shields")}/3 SHIELDS",
                color = ArcadePalette.goldBright,
                fontWeight = FontWeight.Bold,
                fontSize = 12.sp,
                maxLines = 1,
                modifier = Modifier.weight(1f)
            )
            Text("$arcadeCoins ARCADE · ${casino.optInt("trophies")} CAMPS", color = ArcadePalette.mint, fontSize = 11.sp, maxLines = 1)
        }
        casino.optJSONObject("boss")?.let { boss ->
            val slain = boss.optBoolean("slain")
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 2.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Column(Modifier.weight(1f)) {
                    Text(
                        "WORLD BOSS${if (slain) " · SLAIN" else ""}",
                        color = ArcadePalette.gold,
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Black
                    )
                    Text(
                        "${boss.optString("name")} — ${boss.optInt("hp")}/${boss.optInt("maxHp")} HP · ${boss.optInt("bounty")}-coin bounty",
                        color = ArcadePalette.parchment,
                        fontSize = 11.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
                if (!slain) {
                    TextButton(
                        enabled = !vm.working && !game.activeRaid && casino.optJSONObject("raid") == null && casino.optInt("spins") > 0,
                        onClick = { vm.strikeBoss() },
                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 4.dp)
                    ) { Text("Strike · 1 spin", fontSize = 11.sp) }
                }
            }
        }
    }
    val fever = game.raid != null || game.turn?.jackpot == true || (game.turn?.awards?.coins ?: 0) > 0
    Surface(color = Color.Transparent, contentColor = ArcadePalette.parchment, modifier = Modifier.pigUpRoom(fever)) {
        Column(Modifier.fillMaxSize()) {
            if (!compactChrome) arcadeChrome()
            BoxWithConstraints(
                Modifier
                    .weight(1f)
                    .fillMaxWidth()
            ) {
                // One cabinet, sized from the window: scene, reels and spin bar are fixed siblings,
                // so no part of the machine can drift, overlap or hide behind a scroll.
                val gap = 6.dp
                val barHeight = if (game.history.isEmpty()) 68.dp else 92.dp
                val maxW = maxWidth
                val maxH = maxHeight
                val sideBySide = maxW >= 600.dp
                val raiding = game.raid != null
                // Reserve the spin bar before anything else is measured: the scene's old fixed
                // height plus the deck added up to more than the column, so on a short stacked
                // window the bar was measured with zero height and the spin button disappeared.
                val playHeight = (maxH - barHeight - if (raiding) gap else gap * 2).coerceAtLeast(0.dp)
                val deckCap = (playHeight - 96.dp).coerceAtLeast(0.dp)
                val deckHeight =
                    if (raiding) {
                        0.dp
                    } else {
                        (playHeight * .3f).coerceIn(72.dp, 168.dp).coerceAtMost(deckCap)
                    }
                val sceneHeight = (playHeight - deckHeight).coerceAtLeast(0.dp)
                Column(
                    Modifier
                        .widthIn(max = 760.dp)
                        .fillMaxSize()
                        .align(Alignment.TopCenter)
                ) {
                    if (sideBySide) {
                        Row(Modifier.weight(1f).fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(gap)) {
                            ArcadeScenePane(
                                game,
                                foreground,
                                reduceMotion,
                                !help && !settings && !shop,
                                !vm.working && error.isEmpty(),
                                view,
                                scroll,
                                Modifier.weight(1.55f).fillMaxHeight()
                            )
                            Column(Modifier.weight(1f).fillMaxHeight(), verticalArrangement = Arrangement.spacedBy(gap)) {
                                if (!raiding) {
                                    FortuneDeck(game, reduceMotion || !foreground, turbo, Modifier.weight(1f).fillMaxWidth())
                                } else {
                                    Spacer(Modifier.weight(1f))
                                }
                                ArcadeControlBar(game, vm.working, casino.optInt("spins"), error, refill, !reduceMotion && foreground, barHeight, Modifier.fillMaxWidth())
                            }
                        }
                    } else {
                        // A short stacked window cannot show the scene, the deck and the bar at
                        // once. Shrinking the deck until the reels and the lever are unreachable
                        // is not a fit: the play area scrolls at a floor each part can be read
                        // at, and the spin bar stays pinned underneath it.
                        val crowded = !raiding && playHeight < 192.dp
                        // The bar is pinned below this column, so a spin started while the player
                        // had scrolled down to the reels finished off screen and the banner that
                        // carries the outcome was never seen. The scroll comes back to the scene
                        // with the spin, and in a crowded window the HUD, caption and banner flow
                        // under the art instead of painting over each other inside 96.dp.
                        val playScroll = rememberScrollState()
                        val scope = rememberCoroutineScope()
                        val outcomeRequester = remember { BringIntoViewRequester() }
                        // The calm reveal places the banner itself in view, so it needs where the
                        // banner and the visible part of the page are, both in window pixels.
                        var outcomeBounds by remember { mutableStateOf<Rect?>(null) }
                        var playportBounds by remember { mutableStateOf<Rect?>(null) }
                        // The banner's position callback does not run when it leaves composition,
                        // so a stale rectangle would aim the next reveal at next turn's banner.
                        LaunchedEffect(game.busy, game.turn == null) {
                            if (game.busy || game.turn == null) outcomeBounds = null
                        }
                        // Two identical spins decode to structurally equal turns, and Compose's
                        // structural equality keeps the object it already holds, so a scroll keyed
                        // on the turn skipped the second banner. The spin receipt is a fresh object
                        // per spin, so it identifies the spin rather than its numbers.
                        var shownReceipt by remember { mutableStateOf(vm.lastSpin) }
                        LaunchedEffect(crowded, compactChrome, game.busy, vm.lastSpin, reduceMotion) {
                            val receipt = vm.lastSpin
                            // The reveal matters wherever the play page scrolls: crowded stacked
                            // windows and compact-chrome windows both scroll the outcome away.
                            val pageScrolls = crowded || compactChrome
                            if (!pageScrolls) {
                                shownReceipt = receipt
                            } else if (receipt != null && !game.busy && receipt !== shownReceipt) {
                                // The receipt counts as shown only once the reveal has run: a
                                // cancelled attempt (the busy flag can flip mid-wait) leaves it
                                // fresh so the next fire tries again instead of skipping forever.
                                // The bar is pinned below this column, so the outcome can land
                                // under the art; bring it back the way the spin already does.
                                // Calm motion asks for no movement, so the reveal jumps to the
                                // banner instead of sliding past the reels to reach it. The end
                                // of the page is the deck, not the outcome: on a short stacked
                                // window the banner sits above the deck, so a jump to the end
                                // left it off screen and the player never saw the spin's pay.
                                // The banner's own bounds and the visible page decide the offset.
                                if (reduceMotion) {
                                    var frames = 0
                                    // Off-screen bounds report as a fully clipped rect, so only
                                    // composition is worth waiting for; real bounds mean the
                                    // banner is already partly visible and a delta can finish it.
                                    while (outcomeBounds == null && frames < 30) {
                                        withFrameNanos {}
                                        frames++
                                    }
                                    val banner = outcomeBounds
                                    val playport = playportBounds
                                    val delta =
                                        if (banner != null && banner.width > 0f && banner.height > 0f && playport != null) {
                                            revealDelta(banner.top, banner.bottom, playport.top, playport.bottom)
                                        } else {
                                            null
                                        }
                                    if (delta != null && delta != 0f) {
                                        // One more frame lets the freshly composed banner
                                        // settle where it will be measured.
                                        withFrameNanos {}
                                        playScroll.scrollTo(
                                            revealScrollTarget(playScroll.value, delta, playScroll.maxValue)
                                        )
                                    } else {
                                        outcomeRequester.bringIntoView()
                                    }
                                } else {
                                    outcomeRequester.bringIntoView()
                                }
                                shownReceipt = receipt
                            }
                        }
                        Column(
                            Modifier
                                .weight(1f)
                                .fillMaxWidth()
                                .onGloballyPositioned { position ->
                                    val bounds = position.boundsInWindow()
                                    if (bounds != playportBounds) playportBounds = bounds
                                }.then(if (crowded || compactChrome) Modifier.verticalScroll(playScroll) else Modifier),
                            verticalArrangement = Arrangement.spacedBy(if (crowded) gap else 0.dp)
                        ) {
                            if (compactChrome) arcadeChrome()
                            ArcadeScenePane(
                                game,
                                foreground,
                                reduceMotion,
                                !help && !settings && !shop,
                                !vm.working && error.isEmpty(),
                                view,
                                scroll,
                                Modifier.fillMaxWidth().then(if (crowded) Modifier else Modifier.height(sceneHeight)),
                                compact = crowded,
                                outcomeRequester = outcomeRequester,
                                outcomeBounds = { bounds -> if (bounds != outcomeBounds) outcomeBounds = bounds }
                            )
                            if (crowded) {
                                FortuneDeck(game, reduceMotion || !foreground, turbo, Modifier.fillMaxWidth().height(compactArtHeight), compact = true)
                            } else if (deckHeight > 0.dp) {
                                Spacer(Modifier.height(gap))
                                FortuneDeck(game, reduceMotion || !foreground, turbo, Modifier.fillMaxWidth().height(deckHeight))
                                Spacer(Modifier.height(gap))
                            }
                        }
                        ArcadeControlBar(
                            game,
                            vm.working,
                            casino.optInt("spins"),
                            error,
                            refill,
                            !reduceMotion && foreground,
                            barHeight,
                            Modifier.fillMaxWidth(),
                            onSpin = {
                                game.spin()
                                if (crowded) {
                                    // Calm motion keeps the scene in place with a jump; only a
                                    // player who asked for motion gets the animated return.
                                    scope.launch { if (reduceMotion) playScroll.scrollTo(0) else playScroll.animateScrollTo(0) }
                                }
                            }
                        )
                    }
                }
            }
        }
    }
    if (shop) {
        ArcadeShop(
            coins = arcadeCoins,
            spins = casino.optInt("spins"),
            spinsCap = casino.optInt("spinsCap", 50),
            shields = casino.optInt("shields"),
            trophies = casino.optInt("trophies"),
            allowance = allowance,
            tiers = vm.casino.optJSONObject("collection")?.optJSONArray("perTier"),
            busy = vm.working || game.busy,
            error = error,
            onSync = { game.sync() },
            buySpins = { vm.buyArcade("spins") },
            buyShield = { vm.buyArcade("shield") },
            close = { shop = false }
        )
    }
    if (settings) {
        ArcadeSettings(
            sound,
            haptics,
            calm,
            turbo,
            howTo = {
                settings = false
                help = true
            },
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
            changeTurbo = {
                turbo = it
                prefs.edit { putBoolean("turbo", it) }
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
            // The title scrolls with the copy instead of sitting in the fixed title slot: a
            // short landscape window (229 dp tall) left the title plus the button taller than
            // the dialog, so "Let's play" was pushed out of reach and the welcome never closed.
            text = {
                Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text("WELCOME TO ELLIE'S ARCADE", color = ArcadePalette.gold, style = MaterialTheme.typography.headlineSmall)
                    EllieMascot("guide", Modifier.size(90.dp), motionEnabled = !reduceMotion)
                    Text("Tay, I saved the best seat for you. Match three reels for a jackpot. Hammers break down rival camps, flags open a three-dig treasure raid, and shields protect your play wallet.")
                    Text("One raid hides a trap: digging it costs 3 arcade coins, or a spin when your arcade wallet is empty, and ends the raid. After the third dig you can bank the loot or risk it for double.")
                    Text("One spin refills every 2 minutes. Clearing a full camp cycle raises your spin cap by one, up to ten. Study coins never play here: buy spins or shields with arcade coins, or earn them by studying. Sound, haptics, calm motion and turbo are yours to choose in Settings.")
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
            HighRollerScreen(
                vm,
                feedback,
                turbo = turbo,
                onToggleTurbo = {
                    turbo = !turbo
                    prefs.edit { putBoolean("turbo", turbo) }
                },
                onClose = { highRollerOpen = false }
            )
        }
    }
}

@Composable private fun PigUpMiniPlaque(
    tier: String,
    value: String,
    top: Color,
    bottom: Color,
    modifier: Modifier = Modifier
) {
    Column(
        modifier
            .clip(RoundedCornerShape(8.dp))
            .background(Brush.verticalGradient(listOf(top, bottom)))
            .border(1.5.dp, ArcadePalette.goldBezel, RoundedCornerShape(8.dp))
            .padding(horizontal = 4.dp, vertical = 3.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Text(tier, color = ArcadePalette.goldBright, fontSize = 8.sp, fontWeight = FontWeight.ExtraBold, maxLines = 1)
        Text(value, color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Black, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

@Composable private fun ArcadeSpinButton(
    game: ArcadePresentation,
    working: Boolean,
    spins: Int,
    error: String,
    spin: () -> Unit,
    modifier: Modifier
) {
    val active = !game.busy && !working && !game.activeRaid && spins > 0 && error.isEmpty()
    val shape = RoundedCornerShape(999.dp)
    Button(
        onClick = spin,
        enabled = active,
        shape = shape,
        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
        colors =
            ButtonDefaults.buttonColors(
                containerColor = Color.Transparent,
                contentColor = ArcadePalette.roomDeep,
                disabledContainerColor = Color(0x14FFFFFF),
                disabledContentColor = ArcadePalette.parchment.copy(alpha = 0.65f)
            ),
        modifier =
            modifier
                .heightIn(min = 56.dp)
                .clip(shape)
                .then(
                    if (active) {
                        Modifier
                            .background(Brush.linearGradient(listOf(ArcadePalette.gold, Color(0xFFF59E0B))), shape)
                            .border(2.dp, ArcadePalette.goldBright, shape)
                    } else {
                        Modifier.border(1.5.dp, ArcadePalette.goldBezel.copy(alpha = 0.35f), shape)
                    }
                )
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
            fontSize = 20.sp,
            fontWeight = FontWeight.Black,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
    }
}

// The calm reveal places the finished spin's banner in view in one step, so the offset it needs
// is the banner's own shortfall against the visible part of the page: negative when the banner
// sits above the viewport, positive when it sits below, and zero when it is already there. A
// banner taller than the viewport aligns to the top, which is where its label is. Bounds and the
// returned offset are both pixels.
internal fun revealDelta(
    bannerTop: Float,
    bannerBottom: Float,
    viewportTop: Float,
    viewportBottom: Float
): Float =
    when {
        bannerTop < viewportTop -> bannerTop - viewportTop
        bannerBottom > viewportBottom -> bannerBottom - viewportBottom
        else -> 0f
    }

// The reveal's offset is measured in the pixels the page scrolls in, but a banner near either end
// of the page can ask for more travel than the page has, so the target stays inside the page.
internal fun revealScrollTarget(
    value: Int,
    delta: Float,
    maxValue: Int
): Int = (value + delta.toInt()).coerceIn(0, maxValue)

@Composable
private fun ArcadeScenePane(
    game: ArcadePresentation,
    foreground: Boolean,
    reduceMotion: Boolean,
    visible: Boolean,
    boardEnabled: Boolean,
    view: View,
    scroll: ScrollState,
    modifier: Modifier,
    compact: Boolean = false,
    outcomeRequester: BringIntoViewRequester? = null,
    outcomeBounds: ((Rect) -> Unit)? = null
) {
    // The unbanked prize sits on the drawn chest, so the chest is the collect button while
    // the raid result is pending. Tapping it banks the winnings, the safe default.
    val pendingRaid = game.raid
    val chestTap: (() -> Unit)? =
        if (boardEnabled && game.serverRaidOpen && pendingRaid?.complete == true && pendingRaid.settled == false && game.pendingDig == null && !game.busy) {
            { game.gamble(false) }
        } else {
            null
        }
    var stageVisible by remember { mutableStateOf(true) }
    // A crowded window keeps one scroll, the caller's: only the art has a fixed 96.dp floor and
    // the HUD, caption and outcome are ordinary rows under it. A viewport of its own left the
    // outcome under a second scroll that the spin button never moved.
    if (compact) {
        Column(modifier, verticalArrangement = Arrangement.spacedBy(6.dp)) {
            SceneArt(
                game,
                foreground && stageVisible && visible && !reduceMotion,
                view,
                compactArtHeight,
                onChestTap = chestTap,
                onVisibility = { stageVisible = it }
            )
            Column(
                Modifier.fillMaxWidth().padding(horizontal = 8.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                if (game.raid == null) CampHud(game.camp)
                StageCaptionChip(stageCaption(game))
                if (!game.busy) {
                    game.turn?.let { turn ->
                        ArcadeResultBanner(
                            turn,
                            Modifier
                                .fillMaxWidth()
                                .then(if (outcomeRequester == null) Modifier else Modifier.bringIntoViewRequester(outcomeRequester))
                                .then(if (outcomeBounds == null) Modifier else Modifier.onGloballyPositioned { outcomeBounds(it.boundsInWindow()) })
                        )
                    }
                }
            }
            SceneTrailing(game, boardEnabled, reduceMotion)
        }
        return
    }
    BoxWithConstraints(modifier) {
        // The stage keeps its share of the pane while a raid is open, so the chest and the dig
        // tiles never trade places; the board fills whatever is left underneath it.
        val stageHeight = if (game.raid == null) maxHeight else (maxHeight * .30f).coerceIn(104.dp, 168.dp)
        Column(Modifier.fillMaxSize().verticalScroll(scroll), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            SceneArt(
                game,
                foreground && stageVisible && visible && !reduceMotion,
                view,
                stageHeight,
                onChestTap = chestTap,
                onVisibility = { stageVisible = it }
            ) {
                // The HUD and the caption used to sit in opposite corners of the same Box, so on a
                // narrow stage the chip painted over the camp name. They share one column now and
                // the caption drops below the HUD instead of on top of it.
                Column(
                    Modifier.align(Alignment.TopStart).padding(8.dp).widthIn(max = 268.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    if (game.raid == null) CampHud(game.camp)
                    StageCaptionChip(stageCaption(game))
                }
                if (!game.busy) {
                    game.turn?.let { turn -> ArcadeResultBanner(turn, Modifier.align(Alignment.BottomCenter).padding(8.dp)) }
                }
            }
            SceneTrailing(game, boardEnabled, reduceMotion)
        }
    }
}

@Composable
private fun SceneArt(
    game: ArcadePresentation,
    animated: Boolean,
    view: View,
    height: Dp,
    onVisibility: (Boolean) -> Unit,
    onChestTap: (() -> Unit)? = null,
    overlay: @Composable BoxScope.() -> Unit = {}
) {
    Box(Modifier.fillMaxWidth().height(height)) {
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
            animated,
            Modifier.fillMaxSize().onGloballyPositioned { coordinates ->
                val bounds = coordinates.boundsInWindow()
                onVisibility(bounds.bottom > 0 && bounds.top < view.height && bounds.height > 0)
            }
        )
        overlay()
        if (onChestTap != null) ChestBankTarget(onChestTap)
    }
}

// The drawn chest carries the raid prize, so while the prize is unbanked the chest itself
// is the collect button. Tap bounds follow drawTreasureChest geometry (centered, side = 82% of
// the smaller stage edge, top at 19% of the height) but stop above the bottom result banner.
@Composable
private fun ChestBankTarget(onTap: () -> Unit) {
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val side = minOf(maxWidth, maxHeight) * 0.82f
        val topEdge = maxHeight * 0.19f
        val bottomLimit = maxHeight - 56.dp
        val rectHeight = (bottomLimit - topEdge).coerceIn(44.dp, side)
        Box(
            Modifier
                .align(Alignment.TopCenter)
                .padding(top = topEdge)
                .size(side, rectHeight)
                .clip(RoundedCornerShape(8.dp))
                .clickable(role = Role.Button, onClickLabel = "Bank the prize") { onTap() }
                .semantics { contentDescription = "Bank the raid prize on the chest" },
            contentAlignment = Alignment.TopCenter
        ) {
            Text(
                "TAP TO BANK",
                color = ArcadePalette.gold,
                fontSize = 11.sp,
                fontWeight = FontWeight.Black,
                modifier =
                    Modifier
                        .padding(top = 6.dp)
                        .background(ArcadePalette.soil.copy(alpha = 0.72f), RoundedCornerShape(10.dp))
                        .padding(horizontal = 10.dp, vertical = 3.dp)
            )
        }
    }
}

@Composable
private fun SceneTrailing(
    game: ArcadePresentation,
    boardEnabled: Boolean,
    reduceMotion: Boolean
) {
    if (game.raid != null) {
        RaidBoard(game, boardEnabled, reduceMotion)
    }
    game.digReceipt?.let { receipt ->
        Text(
            if (receipt.optBoolean("done")) "RAID COMPLETE · +${receipt.optInt("loot")} coins on the final dig" else "TREASURE FOUND · +${receipt.optInt("loot")} coins",
            color = ArcadePalette.gold,
            fontSize = 13.sp,
            modifier = Modifier.padding(horizontal = 8.dp).semantics { liveRegion = LiveRegionMode.Polite }
        )
    }
    game.gambleResult?.let { receipt ->
        val payout = receipt.optInt("payout")
        val bank = receipt.optInt("bank")
        val label =
            if (receipt.optBoolean("risk")) {
                if (receipt.optBoolean("won")) "DOUBLE OR NOTHING · +$payout coins" else "DOUBLE OR NOTHING · lost $bank coins"
            } else {
                "RAID BANKED · +$payout coins"
            }
        Text(
            label,
            color = if (payout > 0) ArcadePalette.gold else ArcadePalette.warning,
            fontSize = 13.sp,
            fontWeight = FontWeight.Bold,
            modifier = Modifier.padding(horizontal = 8.dp).semantics { liveRegion = LiveRegionMode.Polite }
        )
    }
}

@Composable
private fun CampHud(
    camp: ArcadeCamp,
    modifier: Modifier = Modifier
) {
    Column(
        modifier
            .widthIn(max = 268.dp)
            .background(ArcadePalette.ink.copy(alpha = .84f), pixelShape)
            .border(2.dp, ArcadePalette.brass, pixelShape)
            .padding(horizontal = 8.dp, vertical = 6.dp),
        verticalArrangement = Arrangement.spacedBy(3.dp)
    ) {
        Text(camp.name, color = ArcadePalette.gold, fontWeight = FontWeight.Black, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        LinearProgressIndicator(
            progress = { (camp.hp.toFloat() / camp.maxHp).coerceIn(0f, 1f) },
            color = ArcadePalette.mint,
            trackColor = ArcadePalette.panel,
            modifier = Modifier.fillMaxWidth().height(5.dp).semantics { stateDescription = "${camp.hp} of ${camp.maxHp} camp strength" }
        )
        Text(
            "${camp.hp} / ${camp.maxHp} strength · ${camp.bonus} coin bonus · ${camp.world}",
            color = ArcadePalette.parchment,
            fontSize = 10.sp,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
    }
}

@Composable
private fun StageCaptionChip(
    caption: String,
    modifier: Modifier = Modifier
) {
    Surface(color = ArcadePalette.ink.copy(alpha = .88f), shape = pixelShape, modifier = modifier) {
        Text(
            caption,
            color = ArcadePalette.gold,
            fontSize = 10.sp,
            fontWeight = FontWeight.Bold,
            maxLines = 2,
            modifier = Modifier.widthIn(max = 150.dp).padding(horizontal = 8.dp, vertical = 4.dp).semantics { liveRegion = LiveRegionMode.Polite }
        )
    }
}

@Composable
private fun ArcadeResultBanner(
    turn: ArcadeTurn,
    modifier: Modifier = Modifier
) {
    Surface(
        color = ArcadePalette.ink.copy(alpha = .92f),
        shape = pixelShape,
        modifier =
            modifier
                .border(3.dp, if (turn.jackpot || turn.awards.coins > 0) ArcadePalette.gold else ArcadePalette.brass, pixelShape)
                .semantics { liveRegion = LiveRegionMode.Polite }
    ) {
        Column(Modifier.padding(horizontal = 12.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                // The server already prefixes a jackpot win, so the banner shows the label alone;
                // "MEGA JACKPOT! MEGA JACKPOT! ..." pushed the outcome out of the two-line banner.
                turn.label,
                color = ArcadePalette.gold,
                fontWeight = FontWeight.Black,
                fontSize = 16.sp,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis
            )
            val prizes =
                buildList {
                    if (turn.awards.coins > 0) add("+${turn.awards.coins} coins")
                    if (turn.awards.spins > 0) add("+${turn.awards.spins} spins")
                    if (turn.awards.shields > 0) add("+${turn.awards.shields} shields")
                }
            if (prizes.isNotEmpty()) Text(prizes.joinToString(" · "), color = ArcadePalette.gold, fontSize = 12.sp)
            turn.attack?.let { Text(if (it.destroyed) "CAMP LEVELED!" else "${it.damage} DAMAGE!", color = ArcadePalette.gold, fontSize = 12.sp) }
            turn.counter?.let { Text(it.label, color = if (it.blocked) ArcadePalette.mint else ArcadePalette.warning, fontSize = 12.sp) }
        }
    }
}

@Composable
private fun ArcadeLever(
    game: ArcadePresentation,
    modifier: Modifier = Modifier
) {
    var pulled by remember { mutableFloatStateOf(0f) }
    BoxWithConstraints(
        modifier
            // 48dp is the platform minimum touch target; the 42dp rod was under it (DIP-247).
            .width(48.dp)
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
            }
    ) {
        // The rod grows with the deck so the lever reads as part of the cabinet at every size.
        val rodMax = (maxHeight * .76f).coerceAtLeast(10.dp)
        val rod = (rodMax * (.72f + pulled / 200f)).coerceAtMost(rodMax)
        Column(Modifier.fillMaxSize(), horizontalAlignment = Alignment.CenterHorizontally) {
            Text("PULL", color = ArcadePalette.gold, fontSize = 8.sp, fontWeight = FontWeight.Black)
            Box(Modifier.width(6.dp).height(rod).background(ArcadePalette.gold))
            Box(Modifier.size(20.dp).background(ArcadePalette.plum, pixelShape))
        }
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
                board.scoutedHole != null -> "${board.digs} of 3 digs used. Ellie checked spot ${board.scoutedHole + 1}: no trap."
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
                        ArcadeDigTile(
                            index,
                            board.spots[index],
                            enabled && !game.busy && !board.complete,
                            calm,
                            Modifier.weight(1f),
                            safe = index == board.scoutedHole && !board.spots[index].dug,
                            pending = game.pendingDig == index
                        ) { game.dig(index) }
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

@Composable
private fun FortuneDeck(
    game: ArcadePresentation,
    calm: Boolean,
    turbo: Boolean,
    modifier: Modifier = Modifier,
    compact: Boolean = false
) {
    val fever = game.raid != null || game.turn?.jackpot == true || (game.turn?.awards?.coins ?: 0) > 0
    BoxWithConstraints(
        modifier
            .background(
                Brush.linearGradient(listOf(ArcadePalette.goldBright, ArcadePalette.goldBezel, ArcadePalette.brass)),
                pixelShape
            ).padding(4.dp)
            .background(if (fever) ArcadePalette.feverPanel else ArcadePalette.panel, RoundedCornerShape(10.dp))
            .border(1.5.dp, ArcadePalette.brass, RoundedCornerShape(10.dp))
            .padding(8.dp)
    ) {
        // The reels take every pixel the cabinet can spare, so the symbols stay large on a phone.
        val reelHeight = (maxHeight - if (compact) 0.dp else 24.dp).coerceAtLeast(52.dp)
        Column(
            Modifier
                .fillMaxSize()
                .then(if (compact) Modifier else Modifier.verticalScroll(rememberScrollState())),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            // A compact deck sits inside the page scroll at a fixed 96.dp, and a heading above the
            // reels pushed the lever below the box, so its own scrollbar was the only way to reach
            // the lever and the page could not be dragged past it. The compact deck is reels and
            // lever only, sized to the box, so nothing inside it scrolls.
            if (!compact) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("THE FORTUNE MACHINE", color = ArcadePalette.goldBright, fontWeight = FontWeight.Black, fontSize = 13.sp, maxLines = 1)
                    Text(
                        if (fever) "BONUS UP" else "COIN UP",
                        color = ArcadePalette.roomDeep,
                        fontSize = 9.sp,
                        fontWeight = FontWeight.Black,
                        modifier =
                            Modifier
                                .background(ArcadePalette.goldBezel, RoundedCornerShape(6.dp))
                                .padding(horizontal = 6.dp, vertical = 2.dp)
                    )
                }
            }
            Row(
                Modifier
                    .fillMaxWidth()
                    .height(reelHeight)
                    // A compact deck sits inside the page scroll, and this drag covered its whole
                    // padded interior, so a swipe that began on the reels spun the machine
                    // instead of scrolling the page. The lever and the pinned spin bar are a
                    // compact deck's spin affordances; the swipe belongs to the page there.
                    .then(
                        if (compact) {
                            Modifier
                        } else {
                            Modifier.pointerInput(game, calm) {
                                var total = 0f
                                detectVerticalDragGestures(
                                    onDragStart = { total = 0f },
                                    onDragEnd = { if (total < -40f) game.spin() },
                                    onDragCancel = { total = 0f }
                                ) { _, dy -> total += dy }
                            }
                        }
                    ),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                val near = game.turn?.reels?.let { it.size >= 2 && it[0] == it[1] } == true
                repeat(3) { index ->
                    ArcadeReel(
                        game.turn?.reels?.get(index) ?: arcadeSymbols[index],
                        game.pendingSpin && game.stopped <= index,
                        calm,
                        index,
                        Modifier.weight(1f).fillMaxHeight(),
                        anticipating = index == 2 && game.pendingSpin && game.stopped == 2 && near,
                        turbo = turbo
                    )
                }
                ArcadeLever(game, Modifier.fillMaxHeight())
            }
        }
    }
}

@Composable
private fun RecentTurnsStrip(
    turns: List<ArcadeTurn>,
    modifier: Modifier = Modifier
) {
    Row(
        modifier
            .fillMaxWidth()
            .horizontalScroll(rememberScrollState())
            .semantics { contentDescription = "Recent slot turns" },
        horizontalArrangement = Arrangement.spacedBy(6.dp)
    ) {
        turns.take(5).forEach { turn ->
            val won = turn.jackpot || turn.awards.coins > 0 || turn.awards.spins > 0 || turn.awards.shields > 0
            val result =
                when {
                    turn.jackpot -> "JACKPOT"
                    turn.awards.coins > 0 -> "+${turn.awards.coins}"
                    turn.awards.spins > 0 -> "+${turn.awards.spins} SPINS"
                    turn.awards.shields > 0 -> "+${turn.awards.shields} SHD"
                    turn.attack != null -> if (turn.attack.destroyed) "DESTROYED" else "ATTACK"
                    turn.counter != null -> if (turn.counter.blocked) "BLOCKED" else "COUNTER"
                    turn.kind == "raid" -> "RAID"
                    else -> "MISS"
                }
            Row(
                Modifier
                    .clip(RoundedCornerShape(8.dp))
                    .background(if (won) ArcadePalette.gold.copy(alpha = 0.20f) else ArcadePalette.ink)
                    .border(1.dp, if (won) ArcadePalette.gold else ArcadePalette.brass, RoundedCornerShape(8.dp))
                    .padding(horizontal = 6.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(3.dp)
            ) {
                Row(horizontalArrangement = Arrangement.spacedBy(1.dp)) {
                    turn.reels.take(3).forEach { symbol -> ArcadeSymbolIcon(symbol, Modifier.size(14.dp)) }
                }
                Text(result, color = if (won) ArcadePalette.goldBright else ArcadePalette.parchment, fontSize = 9.sp, fontWeight = FontWeight.Bold, maxLines = 1)
            }
        }
    }
}

@Composable
private fun ArcadeControlBar(
    game: ArcadePresentation,
    working: Boolean,
    spins: Int,
    error: String,
    refill: String,
    motion: Boolean,
    minHeight: Dp,
    modifier: Modifier = Modifier,
    onSpin: () -> Unit = { game.spin() }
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
            game.turn?.jackpot == true -> "Tay, look at that haul!"
            game.activeRaid -> "Pick your three spots. I'll keep watch."
            else -> "Your move, Tay. Let's make a little magic."
        }
    val fever = game.raid != null || game.turn?.jackpot == true || (game.turn?.awards?.coins ?: 0) > 0
    Column(
        modifier
            // The cabinet reserves exactly minHeight for this bar: letting it grow (the recent
            // turns strip does) pushed the deck and the outcome banner below the play viewport
            // in cramped windows. Overflow scrolls inside the bar instead.
            .height(minHeight)
            .background(if (fever) ArcadePalette.feverPanel else ArcadePalette.panel)
            .border(1.dp, ArcadePalette.goldBezel.copy(alpha = 0.45f))
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 8.dp, vertical = 4.dp)
    ) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            EllieMascot(mood, Modifier.size(46.dp), "Ellie cheering for Tay", motionEnabled = motion)
            Column(Modifier.weight(1f).padding(horizontal = 8.dp)) {
                if (error.isNotEmpty()) {
                    Text(error, color = ArcadePalette.warning, fontSize = 11.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    TextButton(onClick = game::sync, enabled = !working, contentPadding = PaddingValues(0.dp)) { Text("Sync arcade", fontSize = 11.sp) }
                } else {
                    Text(line, color = ArcadePalette.parchment, fontSize = 12.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    Text(refill, color = ArcadePalette.gold, fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
            ArcadeSpinButton(game, working, spins, error, onSpin, Modifier.weight(.85f).widthIn(min = 104.dp))
        }
        if (game.history.isNotEmpty()) {
            RecentTurnsStrip(game.history, Modifier.fillMaxWidth().padding(top = 4.dp))
        }
    }
}

@Composable
private fun ArcadeShop(
    coins: Int,
    spins: Int,
    spinsCap: Int,
    shields: Int,
    trophies: Int,
    allowance: String,
    tiers: JSONArray?,
    busy: Boolean,
    error: String,
    onSync: () -> Unit,
    buySpins: () -> Unit,
    buyShield: () -> Unit,
    close: () -> Unit
) {
    AlertDialog(
        onDismissRequest = close,
        shape = pixelShape,
        containerColor = ArcadePalette.panel,
        title = { Text("THE ARCADE SHOP", color = ArcadePalette.gold) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("$coins arcade coins · $spins/$spinsCap spins · $shields/3 shields", color = ArcadePalette.mint, fontSize = 13.sp)
                // The purchase rejection used to land behind the dialog in the control bar's error
                // line; it is shown here, where the buttons that can fail are.
                if (error.isNotEmpty()) {
                    Text(
                        error,
                        color = ArcadePalette.warning,
                        fontSize = 12.sp,
                        modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }
                    )
                    // A non-empty error can be a purchase the server already charged: buying
                    // again before the refresh lands would pay for it a second time, so the buy
                    // buttons below stay off and the sync is offered right here in the dialog.
                    TextButton(onClick = onSync, enabled = !busy, contentPadding = PaddingValues(0.dp)) { Text("Sync arcade", fontSize = 12.sp) }
                }
                OutlinedButton(
                    enabled = !busy && error.isEmpty() && coins >= 20 && spins + 5 <= spinsCap,
                    onClick = buySpins,
                    shape = pixelShape,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(if (spins + 5 <= spinsCap) "+5 spins · 20 arcade" else "Spins are capped at $spinsCap")
                }
                OutlinedButton(
                    enabled = !busy && error.isEmpty() && coins >= 30 && shields < 3,
                    onClick = buyShield,
                    shape = pixelShape,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(if (shields < 3) "+1 shield · 30 arcade" else "Shields are already full")
                }
                Text(allowance, color = ArcadePalette.parchment, fontSize = 12.sp)
                if (tiers != null && tiers.length() > 0) {
                    // Eight tiers in one Row overflowed the dialog, so the badges wrap into rows of
                    // four with the leftover slots padded to keep the grid aligned.
                    val badges = (0 until tiers.length()).mapNotNull { tiers.optJSONObject(it) }
                    for (chunk in badges.chunked(4)) {
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
                            for (tier in chunk) {
                                val cleared = tier.optInt("cleared")
                                val total = tier.optInt("total", 8).coerceAtLeast(1)
                                Surface(
                                    color = if (cleared >= total) ArcadePalette.gold else ArcadePalette.ink,
                                    shape = pixelShape,
                                    modifier = Modifier.weight(1f).semantics { contentDescription = "Camp tier ${tier.optInt("tier")}: $cleared of $total cleared" }
                                ) {
                                    Text(
                                        "T${tier.optInt("tier")} $cleared/$total",
                                        color = if (cleared >= total) ArcadePalette.ink else ArcadePalette.parchment,
                                        fontSize = 11.sp,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.padding(horizontal = 6.dp, vertical = 3.dp)
                                    )
                                }
                            }
                            repeat(4 - chunk.size) { Spacer(Modifier.weight(1f)) }
                        }
                    }
                }
                Text("$trophies camps cleared · Study coins are funded; arcade coins are play money. Your progress is safe with your quest.", color = ArcadePalette.parchment, fontSize = 12.sp)
            }
        },
        confirmButton = { TextButton(onClick = close) { Text("Back to the game") } }
    )
}

@Composable private fun ArcadeSettings(
    sound: Boolean,
    haptics: Boolean,
    calm: Boolean,
    turbo: Boolean,
    howTo: () -> Unit,
    changeSound: (Boolean) -> Unit,
    changeHaptics: (Boolean) -> Unit,
    changeCalm: (Boolean) -> Unit,
    changeTurbo: (Boolean) -> Unit,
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
                ArcadeSwitch("Turbo", turbo, changeTurbo)
                Text("Short game sounds respect silent mode, volume and Do Not Disturb. Haptics also follow your phone's touch-feedback setting. Turbo spins the reels faster.")
                OutlinedButton(onClick = preview, enabled = sound || haptics, shape = pixelShape) { Text("Try feedback") }
                OutlinedButton(onClick = howTo, shape = pixelShape) { Text("How to play") }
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
