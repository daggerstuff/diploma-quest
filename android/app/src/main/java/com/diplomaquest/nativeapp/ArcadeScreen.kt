package com.diplomaquest.nativeapp

import android.graphics.BitmapFactory
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.core.content.edit
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.diplomaquest.nativeapp.ui.theme.DisplayFontFamily
import com.diplomaquest.nativeapp.ui.theme.EllieMascot
import com.diplomaquest.nativeapp.ui.theme.PixelFontFamily
import kotlinx.coroutines.delay
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.PI
import kotlin.math.sin

private val pixelShape = RoundedCornerShape(14.dp)
private val hrShape = RoundedCornerShape(12.dp)
private val hrCellShape = RoundedCornerShape(8.dp)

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

// A short window scrolls this screen instead of starving the reel board: below this height the
// board gets a fixed size, so the cells stay readable while the bet row stays reachable.
private val hrCompactHeight = 420.dp
private val hrCompactBoardHeight = 168.dp

// Atlas order: 4 columns by 4 rows, matching high_roller_symbols.webp.
private val hrSymbolIndex =
    listOf("diamond", "seven", "bell", "cherry", "lemon", "orange", "a", "k", "q", "j", "ten", "wild", "star")

// The receipt's reel strips and the machine's payline contract feed the honest
// anticipation check (docs/CELEBRATION.md): reels 0-3 of an active payline
// agreeing means reel 4 decides whether the line completes.
private fun spinWinsOf(wins: JSONArray?): List<SpinWin> =
    wins?.let { rows ->
        (0 until rows.length()).mapNotNull { i ->
            rows.optJSONObject(i)?.let { win ->
                SpinWin(win.optInt("count"), win.optString("symbol"), win.optInt("payout"))
            }
        }
    } ?: emptyList()

private fun reelBoardOf(reels: JSONArray?): List<List<String?>> =
    reels?.let { rows ->
        (0 until rows.length()).map { reel ->
            val strip = rows.optJSONArray(reel)
            if (strip == null) emptyList() else (0 until strip.length()).map { strip.optString(it).ifEmpty { null } }
        }
    } ?: emptyList()

private fun paylineBoardOf(paylines: JSONArray?): List<List<Int>> =
    paylines?.let { rows ->
        (0 until rows.length()).mapNotNull { i ->
            rows.optJSONArray(i)?.let { pattern ->
                (0 until pattern.length()).map { pattern.optInt(it) }
            }
        }
    } ?: emptyList()

private data class T3Takeover(
    val beat: CelebrationBeat,
    val total: Int
)

@Composable
fun ArcadeScreen(
    vm: QuestViewModel,
    onBack: () -> Unit
) {
    val context = LocalContext.current
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val prefs = remember { context.getSharedPreferences("dq_arcade", 0) }
    var calm by remember { mutableStateOf(prefs.getBoolean("calm", false)) }
    var sound by remember { mutableStateOf(prefs.getBoolean("sound", true)) }
    var haptics by remember { mutableStateOf(prefs.getBoolean("haptics", true)) }
    var turbo by remember { mutableStateOf(prefs.getBoolean("turbo", false)) }
    var settings by remember { mutableStateOf(false) }
    var help by remember { mutableStateOf(!vm.slotsHowToSeen) }
    var shop by remember { mutableStateOf(false) }
    var foreground by remember { mutableStateOf(lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) }
    DisposableEffect(lifecycle) {
        val observer = LifecycleEventObserver { _, _ -> foreground = lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED) }
        lifecycle.addObserver(observer)
        onDispose { lifecycle.removeObserver(observer) }
    }
    val animatorScaleOff =
        remember(foreground) {
            android.provider.Settings.Global.getFloat(
                context.contentResolver,
                android.provider.Settings.Global.ANIMATOR_DURATION_SCALE,
                1f
            ) == 0f
        }
    val reduceMotion = calm || animatorScaleOff
    val feedback = rememberArcadeFeedback(sound, haptics, foreground)
    LaunchedEffect(foreground) { if (foreground) vm.refreshArcadeEntry() }

    val casino = vm.casino
    val controlsBusy = vm.working || vm.arcadeActionBusy
    val spinningNow = vm.working && !vm.arcadeActionBusy
    val paytable = casino.optJSONObject("paytable")
    val tickets = casino.optInt("spins")
    val room = casino.optInt("room")
    val roomCap = casino.optInt("roomCap", 4000)
    val maxLines = casino.optInt("maxLines", 20)
    val betOptions = casino.optJSONArray("betOptions")?.let { arr -> (0 until arr.length()).map { arr.optInt(it) } } ?: listOf(1, 2, 5, 10)
    val boss = casino.optJSONObject("boss")
    val player = vm.state.optJSONObject("player")
    val arcadeCoins = player?.optInt("arcadeCoins") ?: casino.optJSONObject("wallet")?.optInt("arcadeCoins") ?: 0
    val jackpotPool = casino.optJSONObject("jackpot")?.optInt("pool") ?: 0
    val freeRespins = casino.optInt("freeRespins", 0)
    val bonus = casino.optJSONObject("bonus")
    val machines = casino.optJSONArray("machines")
    val machineId = casino.optString("machine")
    val level = casino.optJSONObject("level")
    val machineGlyphs =
        machines?.let { rows ->
            (0 until rows.length())
                .mapNotNull { rows.optJSONObject(it) }
                .firstOrNull { it.optString("id") == machineId }
                ?.optJSONObject("glyphs")
                ?.let { g -> g.keys().asSequence().associateWith { k -> g.optString(k) } }
        }
    val machineName =
        machines
            ?.let { rows ->
                (0 until rows.length())
                    .mapNotNull { rows.optJSONObject(it) }
                    .firstOrNull { it.optString("id") == machineId }
                    ?.optString("name")
            }?.takeIf { it.isNotEmpty() } ?: "ELLIE'S SLOTS"

    // An untagged legacy round belongs to the classic machine; a round from another
    // machine must not render under the active glyph set.
    val activeMachineId = machineId.ifEmpty { "ellies-slots" }
    val last = vm.lastSpin?.takeIf { it.optString("machine").ifEmpty { activeMachineId } == activeMachineId }
    val rawLastRound = casino.optJSONObject("lastRound")
    val lastRoundMachine = rawLastRound?.optString("machine").orEmpty().ifEmpty { "ellies-slots" }
    val lastRound = if (rawLastRound != null && lastRoundMachine != activeMachineId) null else rawLastRound
    val reels = last?.optJSONArray("reels") ?: lastRound?.optJSONArray("reels") ?: JSONArray()
    val wins = last?.optJSONArray("wins") ?: lastRound?.optJSONArray("wins") ?: JSONArray()
    val payout = last?.optInt("payout") ?: lastRound?.optInt("payout") ?: 0
    val ticketsWon = last?.optInt("ticketsWon") ?: lastRound?.optInt("ticketsWon") ?: 0

    // The House Gift and Coin Cache settle on arcade entry — the same log-in pulse the
    // web client fires. refreshArcadeEntry serializes the entry refresh before the visit;
    // this effect also catches a gift or cache balance that arrives while the screen stays open.
    LaunchedEffect(foreground, casino.optJSONObject("gift")?.optBoolean("available"), casino.optJSONObject("cache")?.optInt("coins")) {
        if (foreground) vm.maybeVisitArcade()
    }

    var bet by remember { mutableIntStateOf(1) }
    var lines by remember { mutableIntStateOf(20) }
    val totalBet = bet * lines

    var reveal by remember { mutableIntStateOf(5) }
    var spinBaseline by remember { mutableStateOf<JSONObject?>(null) }
    var wasWorking by remember { mutableStateOf(false) }
    val recent = remember { mutableStateListOf<Pair<String, Boolean>>() }
    // Celebration layer: the settled receipt's tier drives the cabinet glow, the coin
    // arc and the stinger; bounds feed the arc's board→wallet trajectory.
    var winTier by remember { mutableStateOf(ArcadeWinTier.T0) }
    var fxNonce by remember { mutableIntStateOf(0) }
    var fxAmount by remember { mutableIntStateOf(0) }
    var t3Takeover by remember { mutableStateOf<T3Takeover?>(null) }
    var boardBounds by remember { mutableStateOf<Rect?>(null) }
    var walletBounds by remember { mutableStateOf<Rect?>(null) }
    var overlayOrigin by remember { mutableStateOf(Offset.Zero) }
    var coinDisplay by remember { mutableIntStateOf(arcadeCoins) }
    LaunchedEffect(arcadeCoins) {
        if (arcadeCoins == coinDisplay) return@LaunchedEffect
        if (reduceMotion) {
            coinDisplay = arcadeCoins
        } else {
            val from = coinDisplay
            animate(0f, 1f, animationSpec = tween(800)) { v, _ -> coinDisplay = from + ((arcadeCoins - from) * v).toInt() }
            coinDisplay = arcadeCoins
        }
    }

    LaunchedEffect(vm.working, vm.arcadeActionBusy) {
        if (vm.working && !vm.arcadeActionBusy) {
            wasWorking = true
            spinBaseline = vm.lastSpin
            reveal = 0
            winTier = ArcadeWinTier.T0
            fxNonce = 0
            t3Takeover = null
            feedback.play(ArcadeCue.SPIN)
        } else if (wasWorking && !vm.working) {
            wasWorking = false
            val receipt = vm.lastSpin
            if (receipt != null && receipt !== spinBaseline) {
                val won = receipt.optInt("payout")
                val awarded = receipt.optInt("ticketsWon")
                val jackpotPaid = receipt.optInt("jackpotPaid")
                val spinWins = spinWinsOf(receipt.optJSONArray("wins"))
                val scatters = receipt.optInt("scatters")
                val receiptBet = receipt.optInt("betPerLine", 1) * receipt.optInt("lines", 20)
                val tier =
                    CelebrationBeats.spinTier(jackpotPaid, spinWins, won, awarded, receiptBet)
                val label =
                    when {
                        won > 0 && awarded > 0 -> "WIN $won +$awarded TKT"
                        won > 0 -> "WIN $won"
                        awarded > 0 -> "+$awarded TKT"
                        else -> "NO WIN"
                    }
                recent.add(0, label to (won > 0 || awarded > 0))
                if (recent.size > 4) recent.removeAt(recent.lastIndex)
                val machineEntry =
                    machines?.let { rows ->
                        (0 until rows.length())
                            .mapNotNull { rows.optJSONObject(it) }
                            .firstOrNull { it.optString("id") == machineId }
                    }
                val wildId = machineEntry?.optString("wild")?.takeIf { it.isNotEmpty() } ?: "wild"
                val scatterId = machineEntry?.optString("scatter")?.takeIf { it.isNotEmpty() } ?: "star"
                val anticipate =
                    !turbo && !reduceMotion &&
                        CelebrationBeats.lastReelMattered(
                            jackpotPaid,
                            scatters,
                            reelBoardOf(receipt.optJSONArray("reels")),
                            paylineBoardOf(machineEntry?.optJSONArray("paylines")),
                            receipt.optInt("lines", 20),
                            wildId,
                            scatterId
                        )
                if (reduceMotion) {
                    reveal = 5
                } else {
                    for (index in 1..5) {
                        // Decelerate before showing the deciding reel, not after it is visible.
                        if (index == 5 && anticipate) {
                            feedback.play(ArcadeCue.ANTICIPATE)
                            delay(if (turbo) 45 else 260)
                        }
                        reveal = index
                        feedback.play(ArcadeCue.REEL_STOP)
                        delay(if (turbo) 45 else 90)
                    }
                }
                winTier = tier
                if (tier != ArcadeWinTier.T0 && !reduceMotion) {
                    fxAmount = won + jackpotPaid
                    fxNonce++
                }
                if (tier == ArcadeWinTier.T3) {
                    val levelUp = receipt.optJSONObject("levelUp")
                    t3Takeover =
                        CelebrationBeats
                            .t3Takeover(
                                jackpotPaid = jackpotPaid,
                                payout = won,
                                wins = spinWins,
                                glyphs = machineGlyphs,
                                levelUpLevel = levelUp?.optInt("level"),
                                levelUpGift = levelUp?.optInt("gift")
                            )?.let { T3Takeover(it, jackpotPaid + won) }
                } else {
                    t3Takeover = null
                }
                feedback.play(
                    when (tier) {
                        ArcadeWinTier.T3 -> ArcadeCue.JACKPOT
                        ArcadeWinTier.T2 -> ArcadeCue.BIG_WIN
                        ArcadeWinTier.T1 -> if (won > 0) ArcadeCue.COINS else ArcadeCue.JACKPOT
                        ArcadeWinTier.T0 -> ArcadeCue.EMPTY_DIG
                    }
                )
            } else {
                reveal = 5
            }
            spinBaseline = null
        }
    }

    val roll by rememberInfiniteTransition(label = "machine-roll").animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(if (turbo) 240 else 420, easing = LinearEasing), RepeatMode.Restart),
        label = "machine-roll-frame"
    )
    // A short window stacks the deck under the art whatever its width: a landscape phone is
    // ~411 dp tall, and the side-by-side layout the width guard anticipated never existed.
    val compactWindow = LocalConfiguration.current.screenHeightDp < hrCompactHeight.value
    val playScroll = rememberScrollState()
    val outcomeRequester = remember { BringIntoViewRequester() }
    var outcomeBounds by remember { mutableStateOf<Rect?>(null) }
    var playportBounds by remember { mutableStateOf<Rect?>(null) }
    // Two identical spins decode to structurally equal receipts, and Compose's structural
    // equality keeps the object it already holds, so a scroll keyed on the receipt skips the
    // second banner. The receipt is a fresh object per spin, so it identifies the spin.
    var shownReceipt by remember { mutableStateOf(vm.lastSpin) }
    LaunchedEffect(vm.working, vm.lastSpin, reduceMotion) {
        val receipt = vm.lastSpin
        if (receipt != null && !vm.working && receipt !== shownReceipt) {
            if (reduceMotion) {
                var frames = 0
                // Off-screen bounds report as a fully clipped rect, so only composition is worth
                // waiting for; real bounds mean the banner is already partly visible and a delta
                // can finish it.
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
                    // One more frame lets the freshly composed banner settle where it will be measured.
                    withFrameNanos {}
                    playScroll.scrollTo(revealScrollTarget(playScroll.value, delta, playScroll.maxValue))
                } else {
                    outcomeRequester.bringIntoView()
                }
            } else {
                outcomeRequester.bringIntoView()
            }
            shownReceipt = receipt
        }
    }
    // Win-meter count-up (docs/CELEBRATION.md): the banner's payout figure counts
    // 0 → the server's exact payout over ~800 ms; reduced motion shows it settled.
    var displayPayout by remember { mutableIntStateOf(payout) }
    var countUpFor by remember { mutableStateOf(last) }
    LaunchedEffect(last, payout, reduceMotion, spinningNow) {
        if (last != null && !spinningNow && (last !== countUpFor || reduceMotion)) {
            countUpFor = last
            if (!reduceMotion && payout > 0) {
                displayPayout = 0
                animate(0f, payout.toFloat(), animationSpec = tween(800)) { v, _ -> displayPayout = v.toInt() }
                displayPayout = payout
            } else {
                displayPayout = payout
            }
        } else if (last == null) {
            displayPayout = payout
        }
    }
    val fever = payout > 0 || ticketsWon > 0
    val five = { symbol: String ->
        val mult = paytable?.optJSONObject(symbol)?.optInt("5", 0) ?: 0
        if (mult > 0) "$mult×" else "—"
    }
    // Tier plaques follow the active machine's top three paytable symbols.
    val tierSymbols =
        paytable
            ?.let { pt ->
                pt
                    .keys()
                    .asSequence()
                    .filter { it != "wild" && it != "star" }
                    .sortedByDescending { pt.optJSONObject(it)?.optInt("5", 0) ?: 0 }
                    .take(3)
                    .toList()
            }?.takeIf { it.size >= 3 } ?: listOf("diamond", "seven", "bell")
    val result =
        when {
            spinningNow -> "SPINNING…"
            payout > 0 -> "WIN $displayPayout ARCADE"
            ticketsWon > 0 -> "+$ticketsWon TICKETS"
            last != null -> "NO WIN THIS TIME"
            else -> "MATCH 3+ FROM THE LEFT ON ANY OF 20 LINES"
        }
    val atlas =
        remember(context) {
            BitmapFactory.decodeResource(context.resources, R.drawable.high_roller_symbols).asImageBitmap()
        }

    Box(
        Modifier
            .fillMaxSize()
            .pigUpRoom(fever)
            .onGloballyPositioned { overlayOrigin = it.boundsInWindow().topLeft }
    ) {
        if (foreground && !reduceMotion && !spinningNow) {
            AmbientArcade()
        }
        Column(
            // The page scrolls in every window. A landscape phone is only ~411 dp tall and a
            // non-scrolling column clipped the deck, spin buttons included, to zero height;
            // the board is sized instead of weighted so it survives unbounded measurement.
            Modifier
                .fillMaxWidth()
                .fillMaxHeight()
                .verticalScroll(playScroll)
                .onGloballyPositioned { playportBounds = it.boundsInWindow() }
                .padding(horizontal = 10.dp, vertical = 6.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                TextButton(onClick = onBack, contentPadding = PaddingValues(horizontal = 4.dp, vertical = 4.dp), modifier = Modifier.weight(1f)) {
                    Text("Back to quests", fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                TextButton(onClick = { shop = true }, contentPadding = PaddingValues(horizontal = 4.dp, vertical = 4.dp), modifier = Modifier.weight(1f)) {
                    Text("Shop", fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                IconButton(onClick = { settings = true }, modifier = Modifier.size(48.dp).semantics { contentDescription = "Arcade settings" }) {
                    Icon(Icons.Default.Settings, contentDescription = null, tint = ArcadePalette.gold)
                }
            }
            if (!compactWindow) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    HrTierPlaque("GRAND", five(tierSymbols[0]), ArcadePalette.grandTop, ArcadePalette.grandBottom, Modifier.weight(1f))
                    HrTierPlaque("MAJOR", five(tierSymbols[1]), ArcadePalette.majorTop, ArcadePalette.majorBottom, Modifier.weight(1f))
                    HrTierPlaque("MINOR", five(tierSymbols[2]), ArcadePalette.minorTop, ArcadePalette.minorBottom, Modifier.weight(1f))
                    HrTierPlaque("MINI", "10", ArcadePalette.miniTop, ArcadePalette.miniBottom, Modifier.weight(1f))
                }
            }
            Text(
                machineName.uppercase(),
                color = ArcadePalette.goldBright,
                fontFamily = PixelFontFamily,
                fontSize = 12.sp
            )
            Text(
                "5 REELS · 3 ROWS · $maxLines LINES",
                color = ArcadePalette.mint,
                fontFamily = PixelFontFamily,
                fontSize = 8.sp
            )
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                Stat("$tickets", "TICKETS", Modifier.weight(1f))
                Stat("$coinDisplay", "ARCADE", Modifier.weight(1f).onGloballyPositioned { walletBounds = it.boundsInWindow() })
                Stat("$room/$roomCap", "VAULT/WK", Modifier.weight(1f))
                Stat("$jackpotPool", "JACKPOT", Modifier.weight(1f))
                Stat("LV ${level?.optInt("level") ?: 1}", "ARCADE XP", Modifier.weight(1f))
            }
            if (machines != null && machines.length() > 1) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    for (i in 0 until machines.length()) {
                        val m = machines.optJSONObject(i) ?: continue
                        val id = m.optString("id")
                        val locked = m.optBoolean("locked")
                        val active = id == machineId
                        androidx.compose.material3.Surface(
                            onClick = { if (!locked) vm.selectArcadeMachine(id) },
                            enabled = !locked && !controlsBusy,
                            shape = RoundedCornerShape(10.dp),
                            color = if (active) ArcadePalette.gold.copy(alpha = 0.25f) else ArcadePalette.panel,
                            border = androidx.compose.foundation.BorderStroke(2.dp, if (active) ArcadePalette.goldBright else ArcadePalette.goldBezel.copy(alpha = 0.5f)),
                            modifier = Modifier.weight(1f)
                        ) {
                            Column(Modifier.padding(horizontal = 8.dp, vertical = 6.dp)) {
                                Text((if (m.optBoolean("featured")) "★ " else "") + m.optString("name"), color = ArcadePalette.goldBright, fontFamily = PixelFontFamily, fontSize = 9.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text(
                                    if (locked) "Locked — ${m.optString("unlockHint")}" else m.optString("subtitle"),
                                    color = ArcadePalette.parchment.copy(alpha = if (locked) 0.5f else 0.75f),
                                    fontSize = 8.sp,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                        }
                    }
                }
            }
            val gift = casino.optJSONObject("gift")
            val cache = casino.optJSONObject("cache")
            val offers = casino.optJSONArray("offers")
            val giftAvailable = gift?.optBoolean("available") == true
            val cacheCoins = cache?.optInt("coins") ?: 0
            if (giftAvailable || cacheCoins > 0 || (offers?.length() ?: 0) > 0) {
                SurfacePanel(fever = fever) {
                    Column(Modifier.padding(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        if (giftAvailable || cacheCoins > 0) {
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                Column(Modifier.weight(1f)) {
                                    Text(
                                        when {
                                            giftAvailable && gift?.optBoolean("first") == true -> "Welcome to the arcade — ${gift.optInt("amount")} coins inside"
                                            giftAvailable -> "House gift — ${gift?.optInt("amount") ?: 0} coins inside"
                                            else -> "+$cacheCoins coins trickled into the cache"
                                        },
                                        color = ArcadePalette.parchment,
                                        fontSize = 11.sp
                                    )
                                    if (cacheCoins > 0) {
                                        Text("Coin cache pays out on visit — it refills hourly.", color = ArcadePalette.parchment.copy(alpha = 0.7f), fontSize = 9.sp)
                                    }
                                }
                                Button(
                                    onClick = { vm.maybeVisitArcade() },
                                    enabled = !controlsBusy,
                                    shape = RoundedCornerShape(999.dp),
                                    colors = ButtonDefaults.buttonColors(containerColor = ArcadePalette.gold, contentColor = ArcadePalette.ink),
                                    modifier = Modifier.heightIn(min = 44.dp)
                                ) {
                                    Text("COLLECT", fontFamily = PixelFontFamily, fontSize = 10.sp, maxLines = 1)
                                }
                            }
                        }
                        if (offers != null) {
                            for (i in 0 until offers.length()) {
                                val offer = offers.optJSONObject(i) ?: continue
                                val kind = offer.optString("kind")
                                val reward = offer.optJSONObject("reward")
                                val rewardText =
                                    listOfNotNull(
                                        reward?.takeIf { it.has("coins") }?.let { "+${it.optInt("coins")} coins" },
                                        reward?.takeIf { it.has("tickets") }?.let { "+${it.optInt("tickets")} tickets" }
                                    ).joinToString(" · ")
                                val claimed = offer.optBoolean("claimed")
                                val ready = offer.optInt("progress") == 1 && !claimed
                                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                    Column(Modifier.weight(1f)) {
                                        Text(offer.optString("label"), color = ArcadePalette.goldBright, fontFamily = PixelFontFamily, fontSize = 9.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                        Text("${offer.optString("detail")} · $rewardText", color = ArcadePalette.parchment.copy(alpha = 0.75f), fontSize = 9.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                    }
                                    TextButton(
                                        onClick = { vm.claimArcadeOffer(kind) },
                                        enabled = ready && !controlsBusy,
                                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 4.dp)
                                    ) {
                                        Text(
                                            when {
                                                claimed -> "DONE"
                                                ready -> "CLAIM"
                                                else -> "STUDY"
                                            },
                                            fontFamily = PixelFontFamily,
                                            fontSize = 9.sp,
                                            color = if (ready) ArcadePalette.goldBright else ArcadePalette.parchment.copy(alpha = 0.6f)
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
            // M2: the Vault Jackpot meter, comped respins and the bonus chest. The chest's
            // prizes were fixed at spin settle — the pick is cosmetic, and a Scholar's
            // chest swaps in one review question instead of a flat prize.
            val bonusPending = bonus?.optBoolean("pending") == true && !bonus.optBoolean("picked")
            val bonusPicked = bonus?.optBoolean("picked") == true
            val scholar = bonus?.optJSONObject("scholar")
            if (jackpotPool > 0 || freeRespins > 0 || bonus != null) {
                SurfacePanel(fever = fever) {
                    Column(Modifier.padding(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text("VAULT JACKPOT · $jackpotPool coins", color = ArcadePalette.goldBright, fontFamily = PixelFontFamily, fontSize = 10.sp, maxLines = 1)
                                Text("Any 5-of-a-kind wins the pot — half of each unspent weekly allowance rolls in.", color = ArcadePalette.parchment.copy(alpha = 0.7f), fontSize = 9.sp)
                            }
                        }
                        if (freeRespins > 0) {
                            Text(
                                "+$freeRespins free respin${if (freeRespins == 1) "" else "s"} banked — the next spin${if (freeRespins == 1) "" else "s"} cost nothing.",
                                color = ArcadePalette.mint,
                                fontSize = 10.sp
                            )
                        }
                        if (bonusPending) {
                            Text("BONUS CHEST — four of a kind cracked it open. Pick one:", color = ArcadePalette.goldBright, fontFamily = PixelFontFamily, fontSize = 9.sp)
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                val options = bonus?.optInt("options") ?: 3
                                for (choice in 0 until options) {
                                    Button(
                                        onClick = { vm.pickArcadeBonus(choice) },
                                        enabled = !controlsBusy,
                                        shape = RoundedCornerShape(999.dp),
                                        colors = ButtonDefaults.buttonColors(containerColor = ArcadePalette.gold, contentColor = ArcadePalette.ink),
                                        modifier = Modifier.weight(1f).heightIn(min = 44.dp)
                                    ) {
                                        Text("CHEST ${choice + 1}", fontFamily = PixelFontFamily, fontSize = 10.sp, maxLines = 1)
                                    }
                                }
                            }
                        }
                        if (bonusPicked) {
                            val prize = bonus?.optJSONObject("prize")
                            Text(
                                when (prize?.optString("kind")) {
                                    "coins" -> "Chest prize: +${prize.optInt("coins")} arcade coins"
                                    "tickets" -> "Chest prize: +${prize.optInt("spins")} ticket${if (prize.optInt("spins") == 1) "" else "s"}"
                                    "respins" -> "Chest prize: +${prize.optInt("count")} free respin${if (prize.optInt("count") == 1) "" else "s"}"
                                    "scholar" -> "Chest prize: the Scholar's question"
                                    else -> "Chest opened"
                                },
                                color = ArcadePalette.parchment,
                                fontSize = 10.sp
                            )
                        }
                        if (scholar != null) {
                            Text("SCHOLAR'S BONUS", color = ArcadePalette.goldBright, fontFamily = PixelFontFamily, fontSize = 9.sp)
                            Text(scholar.optString("question"), color = ArcadePalette.parchment, fontSize = 11.sp)
                            Text("${scholar.optString("course")} · ${scholar.optString("module")}", color = ArcadePalette.parchment.copy(alpha = 0.7f), fontSize = 9.sp)
                            scholar.optJSONArray("options")?.let { opts ->
                                for (i in 0 until opts.length()) {
                                    TextButton(
                                        onClick = { vm.answerArcadeScholar(i) },
                                        enabled = !controlsBusy,
                                        modifier = Modifier.fillMaxWidth(),
                                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 6.dp)
                                    ) {
                                        Text(opts.optString(i), color = ArcadePalette.parchment, fontSize = 11.sp, maxLines = 3, overflow = TextOverflow.Ellipsis)
                                    }
                                }
                            }
                            Text("Correct doubles the chest's coin prize; wrong still pays the base. Counts toward today's review limit.", color = ArcadePalette.parchment.copy(alpha = 0.7f), fontSize = 9.sp)
                        }
                    }
                }
            }
            MachineBoard(
                reels = reels,
                wins = wins,
                working = spinningNow,
                reveal = reveal,
                roll = { if (reduceMotion) 0f else roll },
                atlas = atlas,
                fever = fever,
                glyphs = machineGlyphs,
                previewPool = machineGlyphs?.keys?.filter { it != "wild" && it != "star" }?.ifEmpty { hrSymbolIndex } ?: hrSymbolIndex,
                fallbackSymbol = machineGlyphs?.keys?.firstOrNull { it != "wild" && it != "star" } ?: "diamond",
                modifier =
                    (
                        if (compactWindow) {
                            Modifier.fillMaxWidth().height(hrCompactBoardHeight)
                        } else {
                            Modifier.fillMaxWidth().aspectRatio(5f / 3f)
                        }
                    ).onGloballyPositioned { boardBounds = it.boundsInWindow() }
            )
            SurfacePanel(fever = fever) {
                Column(Modifier.padding(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text("BET", color = ArcadePalette.parchment, fontFamily = PixelFontFamily, fontSize = 8.sp)
                        betOptions.forEach { value ->
                            Chip("$value", bet == value, true, Modifier.weight(1f)) { bet = value }
                        }
                    }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text("LINES", color = ArcadePalette.parchment, fontFamily = PixelFontFamily, fontSize = 8.sp)
                        listOf(1, 5, 10, 20).forEach { value ->
                            Chip("$value", lines == value, true, Modifier.weight(1f)) { lines = value.coerceAtMost(maxLines) }
                        }
                    }
                    Text(
                        "Ticket spins ride the weekly vault at 1 × 20 and never charge the arcade wallet. Coin spins stake $totalBet at your pick and pay with no weekly cap.",
                        color = ArcadePalette.parchment,
                        fontSize = 10.sp
                    )
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        val ticketActive = !controlsBusy && (tickets > 0 || freeRespins > 0) && room > 0 && vm.error.isEmpty()
                        val coinActive = !controlsBusy && (arcadeCoins >= totalBet || freeRespins > 0) && vm.error.isEmpty()
                        val ticketShape = RoundedCornerShape(999.dp)
                        Button(
                            onClick = { vm.spinArcade("ticket") },
                            enabled = ticketActive,
                            shape = ticketShape,
                            colors =
                                ButtonDefaults.buttonColors(
                                    containerColor = ArcadePalette.mint,
                                    contentColor = ArcadePalette.ink,
                                    disabledContainerColor = Color(0x1434D399),
                                    disabledContentColor = ArcadePalette.parchment.copy(alpha = 0.6f)
                                ),
                            modifier = Modifier.weight(1f).heightIn(min = 52.dp).border(2.dp, ArcadePalette.mint, ticketShape)
                        ) {
                            Text(
                                when {
                                    spinningNow -> "SPINNING…"
                                    room <= 0 -> "VAULT EMPTY"
                                    tickets > 0 -> "FREE SPIN x$tickets"
                                    else -> "FREE RESPIN ×$freeRespins"
                                },
                                fontFamily = PixelFontFamily,
                                fontSize = 11.sp,
                                maxLines = 1
                            )
                        }
                        val coinShape = RoundedCornerShape(999.dp)
                        Button(
                            onClick = { vm.spinArcade("coins", bet, lines) },
                            enabled = coinActive,
                            shape = coinShape,
                            colors =
                                ButtonDefaults.buttonColors(
                                    containerColor = Color.Transparent,
                                    contentColor = ArcadePalette.roomDeep,
                                    disabledContainerColor = Color(0x14FFFFFF),
                                    disabledContentColor = ArcadePalette.parchment.copy(alpha = 0.6f)
                                ),
                            modifier =
                                Modifier
                                    .weight(1f)
                                    .heightIn(min = 52.dp)
                                    .clip(coinShape)
                                    .then(
                                        if (coinActive) {
                                            Modifier
                                                .background(Brush.linearGradient(listOf(ArcadePalette.gold, Color(0xFFF59E0B))), coinShape)
                                                .border(2.dp, ArcadePalette.goldBright, coinShape)
                                        } else {
                                            Modifier.border(1.5.dp, ArcadePalette.goldBezel.copy(alpha = 0.35f), coinShape)
                                        }
                                    )
                        ) {
                            Text(if (spinningNow) "SPINNING…" else "SPIN · $totalBet", fontFamily = PixelFontFamily, fontSize = 11.sp, maxLines = 1)
                        }
                    }
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .bringIntoViewRequester(outcomeRequester)
                            .onGloballyPositioned { outcomeBounds = it.boundsInWindow() },
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        SlotBanner(result, payout > 0 || ticketsWon > 0, Modifier.weight(1f))
                        TextButton(onClick = {
                            turbo = !turbo
                            prefs.edit { putBoolean("turbo", turbo) }
                            Unit
                        }) {
                            Text(if (turbo) "Turbo: On" else "Turbo: Off", fontFamily = PixelFontFamily, fontSize = 8.sp, color = ArcadePalette.goldBright)
                        }
                    }
                    if (recent.isNotEmpty()) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                            recent.forEach { (chipText, chipWon) ->
                                Box(
                                    Modifier
                                        .clip(RoundedCornerShape(8.dp))
                                        .background(if (chipWon) ArcadePalette.gold.copy(alpha = 0.22f) else ArcadePalette.ink)
                                        .border(1.dp, if (chipWon) ArcadePalette.gold else ArcadePalette.brass, RoundedCornerShape(8.dp))
                                        .padding(horizontal = 6.dp, vertical = 3.dp)
                                ) {
                                    Text(chipText, color = if (chipWon) ArcadePalette.goldBright else ArcadePalette.parchment, fontFamily = PixelFontFamily, fontSize = 7.sp, maxLines = 1)
                                }
                            }
                        }
                    }
                    if (vm.error.isNotEmpty()) {
                        Text(vm.error, color = ArcadePalette.warning, fontFamily = PixelFontFamily, fontSize = 8.sp)
                        TextButton(onClick = { vm.refresh() }, enabled = !controlsBusy, contentPadding = PaddingValues(0.dp)) {
                            Text("Sync arcade", fontFamily = PixelFontFamily, fontSize = 8.sp)
                        }
                    }
                    Text(
                        "THE SERVER OWNS THE REELS. THREE STARS ANYWHERE AWARD 10 TICKETS. TICKET WINS DRAW FROM THE WEEKLY VAULT ($room of $roomCap LEFT); COIN WINS ARE UNCAPPED.",
                        color = ArcadePalette.parchment,
                        fontFamily = PixelFontFamily,
                        fontSize = 7.sp
                    )
                }
            }
            boss?.let { BossCard(it, controlsBusy || tickets < 1 || room <= 0 || vm.error.isNotEmpty()) { vm.strikeBoss() } }
        }
        CelebrationFx(
            tier = winTier,
            amount = fxAmount,
            nonce = fxNonce,
            board = boardBounds,
            wallet = walletBounds,
            origin = overlayOrigin,
            onDone = { winTier = ArcadeWinTier.T0 }
        )
    }

    t3Takeover?.let { takeover ->
        T3TakeoverDialog(
            beat = takeover.beat,
            total = takeover.total,
            reduceMotion = reduceMotion,
            onDismiss = { t3Takeover = null }
        )
    }

    if (shop) {
        val price = 100
        AlertDialog(
            onDismissRequest = { shop = false },
            containerColor = ArcadePalette.panel,
            title = { Text("TICKET WINDOW", color = ArcadePalette.gold, fontFamily = PixelFontFamily, fontSize = 16.sp) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Study loads the machine for free — every focus session and practice run pays tickets. If you want more, five tickets cost $price arcade coins.", color = ArcadePalette.parchment, fontSize = 14.sp)
                    Text("Arcade coin balance: $arcadeCoins", color = ArcadePalette.mint, fontFamily = PixelFontFamily, fontSize = 10.sp)
                }
            },
            confirmButton = {
                Button(onClick = {
                    vm.buyArcade("spins")
                    shop = false
                }, enabled = arcadeCoins >= price && !controlsBusy) { Text("Buy 5 · $price") }
            },
            dismissButton = { TextButton(onClick = { shop = false }) { Text("Close") } }
        )
    }

    if (settings) {
        AlertDialog(
            onDismissRequest = { settings = false },
            containerColor = ArcadePalette.panel,
            title = { Text("ARCADE SETTINGS", color = ArcadePalette.gold, fontFamily = PixelFontFamily, fontSize = 16.sp) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    ToggleRow("Sound", sound) {
                        sound = it
                        prefs.edit { putBoolean("sound", it) }
                    }
                    ToggleRow("Haptics", haptics) {
                        haptics = it
                        prefs.edit { putBoolean("haptics", it) }
                    }
                    ToggleRow("Calm motion", calm) {
                        calm = it
                        prefs.edit { putBoolean("calm", it) }
                    }
                    ToggleRow("Turbo reels", turbo) {
                        turbo = it
                        prefs.edit { putBoolean("turbo", it) }
                    }
                    TextButton(onClick = { feedback.play(ArcadeCue.JACKPOT) }) { Text("Preview sound", color = ArcadePalette.mint) }
                    TextButton(onClick = {
                        settings = false
                        help = true
                    }) { Text("How the machine works", color = ArcadePalette.mint) }
                }
            },
            confirmButton = { Button(onClick = { settings = false }, shape = pixelShape) { Text("Done") } }
        )
    }

    if (help) {
        AlertDialog(
            onDismissRequest = {
                help = false
                vm.markSlotsHowToSeen()
            },
            containerColor = ArcadePalette.panel,
            text = {
                Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text("WELCOME TO ELLIE'S ARCADE", color = ArcadePalette.gold, style = MaterialTheme.typography.headlineSmall)
                    EllieMascot("guide", Modifier.size(90.dp), motionEnabled = !reduceMotion)
                    Text("Study earns tickets — every focus session and practice run loads the machine. A ticket spin is free; winnings come out of a vault that refills every week.", color = ArcadePalette.parchment)
                    Text("Coin spins stake your arcade coins at the bet you pick and pay with no weekly cap. Three or more stars anywhere in view award 10 tickets.", color = ArcadePalette.parchment)
                    Text("Study coins never play here. If the Game Master funds a World Boss, strikes cost one ticket a hit.", color = ArcadePalette.parchment)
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
}

@Composable
private fun ToggleRow(
    label: String,
    value: Boolean,
    onChange: (Boolean) -> Unit
) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
        Text(label, color = ArcadePalette.parchment)
        Switch(checked = value, onCheckedChange = onChange)
    }
}

@Composable
private fun SurfacePanel(
    fever: Boolean,
    content: @Composable () -> Unit
) {
    androidx.compose.material3.Surface(
        color = if (fever) ArcadePalette.feverPanel else ArcadePalette.panel,
        shape = hrShape,
        modifier = Modifier.fillMaxWidth().border(2.dp, ArcadePalette.goldBezel, hrShape)
    ) {
        content()
    }
}

@Composable
private fun BossCard(
    boss: JSONObject,
    disabled: Boolean,
    onStrike: () -> Unit
) {
    val name = boss.optString("name", "The World Boss")
    val hp = boss.optInt("hp")
    val maxHp = boss.optInt("maxHp", 30)
    val bounty = boss.optInt("bounty", 40)
    val slain = boss.optBoolean("slain")
    SurfacePanel(fever = false) {
        Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(
                if (slain) "WORLD BOSS · SLAIN" else "WORLD BOSS",
                color = ArcadePalette.gold,
                fontFamily = PixelFontFamily,
                fontSize = 9.sp
            )
            Text(name, color = ArcadePalette.parchment, fontWeight = FontWeight.Bold)
            Text("$hp / $maxHp HP · $bounty-coin bounty", color = ArcadePalette.parchment, fontSize = 12.sp)
            if (slain) {
                Text("Defeated this week. The Game Master can fund a new one.", color = ArcadePalette.mint, fontSize = 11.sp)
            } else {
                Button(onClick = onStrike, enabled = !disabled, shape = pixelShape) {
                    Text("STRIKE · 1 TICKET", fontFamily = PixelFontFamily, fontSize = 10.sp)
                }
            }
        }
    }
}

@Composable
private fun Stat(
    value: String,
    label: String,
    modifier: Modifier = Modifier
) {
    Column(
        modifier
            .clip(hrShape)
            .border(3.dp, ArcadePalette.brass, hrShape)
            .background(ArcadePalette.ink)
            .padding(8.dp)
    ) {
        Text(value, color = ArcadePalette.gold, fontFamily = PixelFontFamily, fontSize = 12.sp)
        Text(label, color = ArcadePalette.mint, fontFamily = PixelFontFamily, fontSize = 7.sp)
    }
}

@Composable
private fun Chip(
    label: String,
    active: Boolean,
    enabled: Boolean = true,
    modifier: Modifier = Modifier,
    onClick: () -> Unit
) {
    Button(
        onClick = onClick,
        enabled = enabled,
        shape = hrShape,
        contentPadding = PaddingValues(horizontal = 4.dp, vertical = 0.dp),
        colors =
            ButtonDefaults.buttonColors(
                containerColor = if (active) ArcadePalette.gold else ArcadePalette.ink,
                contentColor = if (active) ArcadePalette.ink else ArcadePalette.parchment,
                disabledContainerColor = if (active) ArcadePalette.gold.copy(alpha = 0.75f) else ArcadePalette.ink.copy(alpha = 0.5f),
                disabledContentColor = if (active) ArcadePalette.ink.copy(alpha = 0.85f) else ArcadePalette.parchment.copy(alpha = 0.5f)
            ),
        modifier = modifier.heightIn(min = 38.dp).border(3.dp, ArcadePalette.brass, hrShape).semantics { selected = active }
    ) {
        Text(label, fontFamily = PixelFontFamily, fontSize = 10.sp, maxLines = 1)
    }
}

@Composable
private fun SlotBanner(
    text: String,
    win: Boolean,
    modifier: Modifier = Modifier
) {
    Box(
        modifier
            .fillMaxWidth()
            .clip(hrShape)
            .border(3.dp, if (win) ArcadePalette.gold else ArcadePalette.brass, hrShape)
            .background(ArcadePalette.panel)
            .padding(8.dp)
    ) {
        Text(
            text,
            color = if (win) ArcadePalette.gold else ArcadePalette.parchment,
            fontFamily = PixelFontFamily,
            fontSize = 10.sp
        )
    }
}

@Composable
private fun HrTierPlaque(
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
        Text(value, color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Black, maxLines = 1)
    }
}

private fun cellIsWin(
    wins: JSONArray,
    reel: Int,
    row: Int
): Boolean {
    for (index in 0 until wins.length()) {
        val cells = wins.optJSONObject(index)?.optJSONArray("cells") ?: continue
        for (cellIndex in 0 until cells.length()) {
            val cell = cells.optJSONArray(cellIndex) ?: continue
            if (cell.optInt(0) == reel && cell.optInt(1) == row) return true
        }
    }
    return false
}

@Composable
private fun PaylineOverlay(
    wins: JSONArray,
    modifier: Modifier
) {
    Canvas(modifier) {
        for (index in 0 until wins.length()) {
            val cells = wins.optJSONObject(index)?.optJSONArray("cells") ?: continue
            if (cells.length() < 2) continue
            val points =
                (0 until cells.length()).mapNotNull { cellIndex ->
                    val cell = cells.optJSONArray(cellIndex) ?: return@mapNotNull null
                    val reel = cell.optInt(0)
                    val row = cell.optInt(1)
                    androidx.compose.ui.geometry
                        .Offset((reel + 0.5f) * size.width / 5f, (row + 0.5f) * size.height / 3f)
                }
            for (point in 0 until points.size - 1) {
                drawLine(ArcadePalette.goldBezel, points[point], points[point + 1], strokeWidth = 4f)
            }
        }
    }
}

@Composable
private fun MachineSymbol(
    name: String,
    atlas: ImageBitmap,
    glyph: String? = null
) {
    if (glyph != null) {
        Text(
            glyph,
            color = if (name == "wild" || name == "pi") ArcadePalette.goldBright else ArcadePalette.parchment,
            fontFamily = PixelFontFamily,
            fontSize = 22.sp,
            maxLines = 1
        )
        return
    }
    val index = hrSymbolIndex.indexOf(name).coerceAtLeast(0)
    Canvas(Modifier.fillMaxSize()) {
        val cellW = atlas.width / 4
        val cellH = atlas.height / 4
        // A ratio inset replaces the fixed 5 dp padding: at the smallest cells the padding took
        // the whole canvas and the symbol drew nothing.
        val side = minOf(size.width, size.height) * .82f
        drawImage(
            atlas,
            srcOffset = IntOffset((index % 4) * cellW, (index / 4) * cellH),
            srcSize = IntSize(cellW, cellH),
            dstOffset = IntOffset(((size.width - side) / 2).toInt(), ((size.height - side) / 2).toInt()),
            dstSize = IntSize(side.toInt(), side.toInt()),
            filterQuality = FilterQuality.Medium
        )
    }
}

@Composable
private fun MachineBoard(
    reels: JSONArray,
    wins: JSONArray,
    working: Boolean,
    reveal: Int,
    // Read inside graphicsLayer, never during composition: a settled board must not rebuild
    // its symbol lists every frame just because the roll transition is still ticking.
    roll: () -> Float,
    atlas: ImageBitmap,
    fever: Boolean,
    glyphs: Map<String, String>? = null,
    previewPool: List<String> = hrSymbolIndex,
    fallbackSymbol: String = "diamond",
    modifier: Modifier
) {
    BoxWithConstraints(modifier) {
        val gap = 6.dp
        val chrome = 24.dp
        val cell =
            minOf(
                (maxWidth - chrome - gap * 4) / 5,
                (maxHeight - chrome - gap * 2) / 3
            ).coerceAtLeast(12.dp)
        Box(
            Modifier
                .fillMaxSize()
                .background(
                    Brush.linearGradient(listOf(ArcadePalette.goldBright, ArcadePalette.goldBezel, ArcadePalette.brass)),
                    hrShape
                ).padding(4.dp)
                .background(if (fever) ArcadePalette.feverPanel else ArcadePalette.panel, RoundedCornerShape(10.dp))
                .border(1.5.dp, ArcadePalette.brass, RoundedCornerShape(10.dp))
                .padding(6.dp),
            contentAlignment = Alignment.Center
        ) {
            Box(Modifier.width(cell * 5 + gap * 4).height(cell * 3 + gap * 2)) {
                Row(Modifier.fillMaxSize(), horizontalArrangement = Arrangement.spacedBy(gap)) {
                    for (reel in 0 until 5) {
                        val settled = !working && reel < reveal
                        val column = reels.optJSONArray(reel)
                        val resultSymbols =
                            (0 until 3).map {
                                column?.optString(it)?.takeIf { name -> name.isNotEmpty() && name != "null" }
                                    ?: fallbackSymbol
                            }
                        val previewBase =
                            List(3) { row -> previewPool[(reel * 3 + row) % previewPool.size.coerceAtLeast(1)] }
                        val symbols = if (settled) resultSymbols else previewBase + previewBase
                        Column(
                            Modifier
                                .width(cell)
                                .fillMaxHeight()
                                .clip(hrCellShape)
                        ) {
                            Column(
                                Modifier
                                    .wrapContentHeight(unbounded = true, align = Alignment.Top)
                                    .then(if (settled) Modifier else Modifier.clearAndSetSemantics { })
                                    .graphicsLayer {
                                        translationY = if (settled) 0f else -roll() * ((cell + gap) * 3).toPx()
                                    },
                                verticalArrangement = Arrangement.spacedBy(gap)
                            ) {
                                symbols.forEachIndexed { row, symbol ->
                                    val win = settled && reveal >= 5 && cellIsWin(wins, reel, row)
                                    Box(
                                        Modifier
                                            .fillMaxWidth()
                                            .aspectRatio(1f)
                                            .border(if (win) 3.dp else 1.5.dp, if (win) ArcadePalette.goldBright else ArcadePalette.goldBezel.copy(alpha = 0.38f), hrCellShape)
                                            .background(
                                                if (win) {
                                                    ArcadePalette.majorTop
                                                } else if (fever) {
                                                    ArcadePalette.violetCrown
                                                } else {
                                                    ArcadePalette.ink
                                                }
                                            ).clearAndSetSemantics { contentDescription = "Reel ${reel + 1}, $symbol" },
                                        contentAlignment = Alignment.Center
                                    ) {
                                        MachineSymbol(symbol, atlas, glyphs?.get(symbol))
                                    }
                                }
                            }
                        }
                    }
                }
                if (!working && reveal >= 5) PaylineOverlay(wins, Modifier.matchParentSize())
            }
        }
    }
}

// Celebration layer (docs/CELEBRATION.md): one shot per settled spin — a tier-tinted
// glow swells behind the cabinet while coins arc from the board to the wallet stat.
// T1/T2/T3 scale the coin count; reduced motion and turbo skip it entirely (the
// caller never raises fxNonce then). Bounds arrive in window coordinates, so the
// overlay converts through its own origin.
@Composable
private fun CelebrationFx(
    tier: ArcadeWinTier,
    amount: Int,
    nonce: Int,
    board: Rect?,
    wallet: Rect?,
    origin: Offset,
    onDone: () -> Unit
) {
    if (tier == ArcadeWinTier.T0 || nonce == 0 || board == null || wallet == null) return
    val progress = remember { Animatable(0f) }
    LaunchedEffect(nonce) {
        progress.snapTo(0f)
        progress.animateTo(1f, tween(1400, easing = LinearEasing))
        onDone()
    }
    val glowColor =
        when (tier) {
            ArcadeWinTier.T1 -> ArcadePalette.gold
            ArcadeWinTier.T2 -> ArcadePalette.sky
            ArcadeWinTier.T3 -> ArcadePalette.goldBright
            ArcadeWinTier.T0 -> ArcadePalette.gold
        }
    val coinCount =
        when (tier) {
            ArcadeWinTier.T1 -> 10
            ArcadeWinTier.T2 -> 24
            ArcadeWinTier.T3 -> 48
            ArcadeWinTier.T0 -> 0
        }
    Canvas(Modifier.fillMaxSize()) {
        val p0 = Offset(board.center.x - origin.x, board.center.y - origin.y)
        val p2 = Offset(wallet.center.x - origin.x, wallet.center.y - origin.y)
        val t = progress.value.coerceIn(0f, 1f)
        val glow = (1f - t) * if (tier == ArcadeWinTier.T3) 0.5f else 0.35f
        if (glow > 0f) {
            drawCircle(
                Brush.radialGradient(
                    listOf(glowColor.copy(alpha = glow), Color.Transparent),
                    center = p0,
                    radius = board.width * 0.85f
                ),
                radius = board.width * 0.85f,
                center = p0
            )
        }
        // Ticket-only T1 wins still render their particles: the gate is the tier's
        // coin budget, not the monetary amount (docs/CELEBRATION.md).
        if (coinCount <= 0) return@Canvas
        val p1 = Offset((p0.x + p2.x) / 2f, minOf(p0.y, p2.y) - size.height * 0.18f)
        val coinColor = if (tier == ArcadeWinTier.T2) ArcadePalette.sky else ArcadePalette.goldBright
        val waves = if (tier == ArcadeWinTier.T2 || tier == ArcadeWinTier.T3) 2 else 1
        val perWave = maxOf(1, coinCount / waves)
        for (wave in 0 until waves) {
            for (i in 0 until perWave) {
                val index = wave * perWave + i
                val delay = wave * 0.22f + i * 0.025f
                val local = ((t - delay) / (1f - delay)).coerceIn(0f, 1f)
                if (local <= 0f) continue
                val u = 1f - local
                val x = u * u * p0.x + 2f * u * local * p1.x + local * local * p2.x + ((index * 37) % 11 - 5) * 3f
                val y = u * u * p0.y + 2f * u * local * p1.y + local * local * p2.y + ((index * 53) % 11 - 5) * 3f
                val alpha = if (local > 0.82f) ((1f - local) / 0.18f).coerceIn(0f, 1f) else 1f
                drawCircle(coinColor.copy(alpha = alpha), radius = board.width * 0.022f, center = Offset(x, y))
            }
        }
    }
}

// T3 takeover (docs/CELEBRATION.md): a dismissible full-stage modal with Ellie,
// the server's exact total counting up, and the settled banner preserved beneath.
@Composable
private fun T3TakeoverDialog(
    beat: CelebrationBeat,
    total: Int,
    reduceMotion: Boolean,
    onDismiss: () -> Unit
) {
    val count = remember { Animatable(if (reduceMotion) total.toFloat() else 0f) }
    LaunchedEffect(total, reduceMotion) {
        if (reduceMotion) {
            count.snapTo(total.toFloat())
        } else {
            count.snapTo(0f)
            count.animateTo(total.toFloat(), tween(900, easing = LinearEasing))
        }
    }
    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Box(
            Modifier
                .fillMaxSize()
                .background(Color.Black.copy(alpha = 0.72f))
                .clickable(onClick = onDismiss)
                .padding(24.dp),
            contentAlignment = Alignment.Center
        ) {
            androidx.compose.material3.Surface(
                color = ArcadePalette.roomDeep,
                shape = RoundedCornerShape(22.dp),
                modifier =
                    Modifier
                        .fillMaxWidth()
                        .border(2.dp, ArcadePalette.goldBezel, RoundedCornerShape(22.dp))
                        .clickable(onClick = {})
            ) {
                Column(
                    Modifier.padding(20.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    EllieMascot(
                        "celebrate",
                        Modifier.size(120.dp),
                        "Ellie celebrates: ${beat.title}",
                        motionEnabled = !reduceMotion
                    )
                    Text(
                        beat.title,
                        color = ArcadePalette.mint,
                        fontFamily = PixelFontFamily,
                        fontSize = 12.sp,
                        textAlign = TextAlign.Center
                    )
                    Text(
                        "+${count.value.toInt()} arcade coins",
                        color = ArcadePalette.goldBright,
                        fontFamily = DisplayFontFamily,
                        fontSize = 24.sp,
                        fontWeight = FontWeight.Bold,
                        textAlign = TextAlign.Center
                    )
                    beat.parts.drop(1).forEach { part ->
                        Text(
                            part,
                            color = ArcadePalette.gold,
                            fontFamily = DisplayFontFamily,
                            fontSize = 16.sp,
                            fontWeight = FontWeight.Bold,
                            textAlign = TextAlign.Center
                        )
                    }
                    Button(onClick = onDismiss, shape = pixelShape) {
                        Text("Continue adventure", fontFamily = PixelFontFamily, fontSize = 10.sp)
                    }
                }
            }
        }
    }
}

// Ambient life (docs/CELEBRATION.md): an idle neon wash and sparse drifting coins
// behind the cabinet. The caller composes this only while the arcade is
// foregrounded, motion is allowed and no spin is in flight, so a hidden or
// reduced-motion client never pays for it.
@Composable
private fun AmbientArcade() {
    val phase by rememberInfiniteTransition(label = "ambient").animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(9000, easing = LinearEasing), RepeatMode.Restart),
        label = "ambient-phase"
    )
    Canvas(Modifier.fillMaxSize()) {
        val pulse = 0.5f + 0.5f * sin(phase * 2f * PI.toFloat())
        drawRect(
            Brush.verticalGradient(
                listOf(ArcadePalette.gold.copy(alpha = 0.10f * pulse), Color.Transparent),
                startY = 0f,
                endY = size.height * 0.35f
            )
        )
        for (i in 0 until 14) {
            val local = (phase + (i * 0.618f) % 1f) % 1f
            val alpha = sin(local * PI.toFloat()).toFloat() * 0.35f
            if (alpha <= 0f) continue
            val x = size.width * (((i * 53) % 89) + 5) / 99f
            val y = size.height * (1.05f - local * 1.1f)
            val coin = if (i % 3 == 0) ArcadePalette.mint else ArcadePalette.goldBright
            drawCircle(coin.copy(alpha = alpha * 0.5f), radius = size.minDimension * 0.006f, center = Offset(x, y))
        }
    }
}
