package com.diplomaquest.nativeapp

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.imageResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.diplomaquest.nativeapp.ui.theme.DisplayFontFamily
import com.diplomaquest.nativeapp.ui.theme.PixelFontFamily
import kotlinx.coroutines.delay
import org.json.JSONArray
import org.json.JSONObject

private val hrShape = RoundedCornerShape(14.dp)
private val hrCellShape = RoundedCornerShape(10.dp)
private val hrGold = ArcadePalette.gold
private val hrPlum = ArcadePalette.plum
private val hrInk = ArcadePalette.ink
private val hrPanel = ArcadePalette.panel
private val hrMint = ArcadePalette.mint
private val hrParchment = ArcadePalette.parchment

// A short window scrolls this screen instead of starving the reel board: below this height the
// board gets a fixed size, so the cells stay readable while the bet row stays reachable.
private val hrCompactHeight = 420.dp
private val hrCompactBoardHeight = 168.dp

// Atlas order: 4 columns by 4 rows, matching high_roller_symbols.webp.
private val hrSymbolIndex =
    listOf("diamond", "seven", "bell", "cherry", "lemon", "orange", "a", "k", "q", "j", "ten", "wild", "star")

@Composable
internal fun HighRollerScreen(
    vm: QuestViewModel,
    feedback: ArcadeFeedback,
    turbo: Boolean,
    onToggleTurbo: () -> Unit,
    onClose: () -> Unit
) {
    val hr = vm.highRoller
    val last = hr.optJSONObject("lastRound")
    var bet by remember { mutableIntStateOf(hr.optInt("betPerLine", 1)) }
    var lines by remember { mutableIntStateOf(hr.optInt("lines", 20)) }
    val freeSpins = hr.optInt("freeSpins")
    val lockedBet = if (freeSpins > 0) hr.optInt("betPerLine", bet) else bet
    val lockedLines = if (freeSpins > 0) hr.optInt("lines", lines) else lines
    val wallet = vm.state.optJSONObject("player")
    val arcadeCoins = wallet?.optInt("arcadeCoins") ?: 0
    val totalBet = lockedBet * lockedLines
    val reels = last?.optJSONArray("reels") ?: JSONArray()
    val wins = last?.optJSONArray("wins") ?: JSONArray()
    val payout = last?.optInt("payout") ?: 0
    val roll by rememberInfiniteTransition(label = "hr-reels")
        .animateFloat(
            initialValue = 0f,
            targetValue = 1f,
            animationSpec = infiniteRepeatable(tween(if (turbo) 240 else 420, easing = LinearEasing), RepeatMode.Restart),
            label = "hr-roll"
        )
    var reveal by remember { mutableIntStateOf(5) }
    var wasWorking by remember { mutableStateOf(false) }
    var spinBaseline by remember { mutableStateOf<JSONObject?>(null) }
    val recent = remember { mutableStateListOf<Pair<String, Boolean>>() }
    LaunchedEffect(vm.working) {
        if (vm.working) {
            wasWorking = true
            spinBaseline = vm.lastHighRoller
            reveal = 0
            feedback.play(ArcadeCue.SPIN)
        } else if (wasWorking) {
            wasWorking = false
            // lastHighRoller only changes on a successful high-roller/spin receipt, so an
            // unchanged reference means this working cycle was a failure or another action.
            val receipt = vm.lastHighRoller
            if (receipt != null && receipt !== spinBaseline) {
                val round = vm.highRoller.optJSONObject("lastRound")
                val payout = round?.optInt("payout") ?: 0
                val awarded = round?.optInt("freeSpinsAwarded") ?: 0
                val label =
                    when {
                        payout > 0 && awarded > 0 -> "WIN $payout +$awarded★"
                        payout > 0 -> "WIN $payout"
                        awarded > 0 -> "+$awarded★ SPINS"
                        else -> "NO WIN"
                    }
                recent.add(0, label to (payout > 0 || awarded > 0))
                if (recent.size > 4) recent.removeAt(recent.lastIndex)
                for (index in 1..5) {
                    reveal = index
                    feedback.play(ArcadeCue.REEL_STOP)
                    delay(if (turbo) 45 else 90)
                }
                feedback.play(
                    when {
                        awarded > 0 -> ArcadeCue.JACKPOT
                        payout > 0 -> ArcadeCue.COINS
                        else -> ArcadeCue.EMPTY_DIG
                    }
                )
            } else {
                reveal = 5
            }
            spinBaseline = null
        }
    }
    val result =
        when {
            vm.working -> "SPINNING…"
            payout > 0 -> "WIN $payout ARCADE"
            last?.optBoolean("free") == true -> "FREE SPIN — NO WIN"
            last != null -> "NO WIN THIS TIME"
            else -> "MATCH 3+ FROM THE LEFT ON ANY OF 20 LINES"
        }
    // Decoded once for the whole screen: the symbol cells used to decode the atlas each.
    val atlas = ImageBitmap.imageResource(R.drawable.high_roller_symbols)
    val fever = freeSpins > 0 || payout > 0
    BoxWithConstraints(Modifier.fillMaxSize().pigUpRoom(fever)) {
        val compact = maxHeight < hrCompactHeight
        Column(
            (if (compact) Modifier.fillMaxWidth().verticalScroll(rememberScrollState()) else Modifier.fillMaxSize())
                .padding(horizontal = 10.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text(
                    "HIGH ROLLER",
                    color = ArcadePalette.goldBright,
                    fontFamily = DisplayFontFamily,
                    fontWeight = FontWeight.ExtraBold,
                    fontSize = 18.sp,
                    modifier = Modifier.weight(1f)
                )
                Row(verticalAlignment = Alignment.CenterVertically) {
                    TextButton(onClick = onToggleTurbo) { Text(if (turbo) "Turbo: On" else "Turbo: Off", fontFamily = PixelFontFamily, fontSize = 9.sp, color = ArcadePalette.goldBright) }
                    TextButton(onClick = onClose) { Text("Close", fontFamily = PixelFontFamily, fontSize = 9.sp, color = ArcadePalette.goldBright) }
                }
            }
            if (!compact) {
                val paytable = hr.optJSONObject("paytable")
                val topFive = { sym: String ->
                    val mult = paytable?.optJSONObject(sym)?.optInt("5", 0) ?: 0
                    if (mult > 0) "${totalBet * mult}" else "5×"
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    HrTierPlaque("GRAND", topFive("diamond"), ArcadePalette.grandTop, ArcadePalette.grandBottom, Modifier.weight(1f))
                    HrTierPlaque("MAJOR", topFive("seven"), ArcadePalette.majorTop, ArcadePalette.majorBottom, Modifier.weight(1f))
                    HrTierPlaque("MINOR", topFive("bell"), ArcadePalette.minorTop, ArcadePalette.minorBottom, Modifier.weight(1f))
                    HrTierPlaque("MINI", if (freeSpins > 0) "$freeSpins×2" else "10 ★", ArcadePalette.miniTop, ArcadePalette.miniBottom, Modifier.weight(1f))
                }
            }
            Text(
                "5 REELS · 3 ROWS · 20 LINES · 2X FREE SPINS",
                color = hrMint,
                fontFamily = PixelFontFamily,
                fontSize = 8.sp
            )
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                Stat("$freeSpins", "FREE SPINS", Modifier.weight(1f))
                Stat("$arcadeCoins", "ARCADE", Modifier.weight(1f))
                Stat("$totalBet", "TOTAL BET", Modifier.weight(1f))
            }
            if (freeSpins > 0) {
                Text(
                    "$freeSpins FREE SPINS LEFT · EVERY LINE PAYS 2X",
                    color = ArcadePalette.goldBright,
                    fontFamily = PixelFontFamily,
                    fontSize = 9.sp
                )
            }
            HighRollerBoard(
                reels = reels,
                wins = wins,
                working = vm.working,
                reveal = reveal,
                roll = { roll },
                atlas = atlas,
                fever = fever,
                modifier =
                    if (compact) {
                        Modifier.fillMaxWidth().height(hrCompactBoardHeight)
                    } else {
                        Modifier.weight(1f).fillMaxWidth()
                    }
            )
            Surface(
                color = if (fever) ArcadePalette.feverPanel else hrPanel,
                shape = hrShape,
                modifier = Modifier.fillMaxWidth().border(2.dp, ArcadePalette.goldBezel, hrShape)
            ) {
                Column(Modifier.padding(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text("BET", color = hrParchment, fontFamily = PixelFontFamily, fontSize = 8.sp)
                        listOf(1, 2, 5, 10).forEach { value ->
                            Chip("$value", lockedBet == value, enabled = freeSpins == 0, Modifier.weight(1f)) { bet = value }
                        }
                    }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text("LINES", color = hrParchment, fontFamily = PixelFontFamily, fontSize = 8.sp)
                        listOf(1, 5, 10, 20).forEach { value ->
                            Chip("$value", lockedLines == value, enabled = freeSpins == 0, Modifier.weight(1f)) { lines = value }
                        }
                    }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        // A non-empty error is a bet the server recorded but the client has not
                        // re-synced: spinning again would place the same wager twice, so the
                        // button stays off until the refresh below lands the server's snapshot.
                        val spinActive = !vm.working && vm.error.isEmpty() && (freeSpins > 0 || arcadeCoins >= totalBet)
                        val spinShape = RoundedCornerShape(999.dp)
                        Button(
                            onClick = { vm.spinHighRoller(lockedBet, lockedLines) },
                            enabled = spinActive,
                            shape = spinShape,
                            colors =
                                ButtonDefaults.buttonColors(
                                    containerColor = Color.Transparent,
                                    contentColor = ArcadePalette.roomDeep,
                                    disabledContainerColor = Color(0x14FFFFFF),
                                    disabledContentColor = hrParchment.copy(alpha = 0.6f)
                                ),
                            modifier =
                                Modifier
                                    .weight(1f)
                                    .heightIn(min = 52.dp)
                                    .clip(spinShape)
                                    .then(
                                        if (spinActive) {
                                            Modifier
                                                .background(Brush.linearGradient(listOf(ArcadePalette.gold, Color(0xFFF59E0B))), spinShape)
                                                .border(2.dp, ArcadePalette.goldBright, spinShape)
                                        } else {
                                            Modifier.border(1.5.dp, ArcadePalette.goldBezel.copy(alpha = 0.35f), spinShape)
                                        }
                                    )
                        ) {
                            Text(
                                when {
                                    vm.working -> "SPINNING…"
                                    freeSpins > 0 -> "FREE SPIN"
                                    else -> "SPIN"
                                },
                                fontFamily = PixelFontFamily,
                                fontSize = 12.sp
                            )
                        }
                        SlotBanner(result, payout > 0, Modifier.weight(1f))
                    }
                    if (!compact && recent.isNotEmpty()) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                            recent.forEach { (chipText, chipWon) ->
                                Box(
                                    Modifier
                                        .clip(RoundedCornerShape(8.dp))
                                        .background(if (chipWon) ArcadePalette.gold.copy(alpha = 0.22f) else ArcadePalette.ink)
                                        .border(1.dp, if (chipWon) ArcadePalette.gold else ArcadePalette.brass, RoundedCornerShape(8.dp))
                                        .padding(horizontal = 6.dp, vertical = 3.dp)
                                ) {
                                    Text(
                                        chipText,
                                        color = if (chipWon) ArcadePalette.goldBright else hrParchment,
                                        fontFamily = PixelFontFamily,
                                        fontSize = 7.sp,
                                        maxLines = 1
                                    )
                                }
                            }
                        }
                    }
                    if (vm.error.isNotEmpty()) {
                        Text(vm.error, color = ArcadePalette.warning, fontFamily = PixelFontFamily, fontSize = 8.sp)
                        TextButton(onClick = { vm.refresh() }, enabled = !vm.working, contentPadding = PaddingValues(0.dp)) {
                            Text("Sync arcade", fontFamily = PixelFontFamily, fontSize = 8.sp)
                        }
                    }
                    Text(
                        "THE SERVER OWNS THE REELS, PAYLINES AND WALLET. THREE OR MORE STARS ANYWHERE AWARD 10 FREE SPINS; FREE SPINS NEVER CHARGE THE ARCADE WALLET.",
                        color = hrParchment,
                        fontFamily = PixelFontFamily,
                        fontSize = 7.sp
                    )
                }
            }
        }
    }
}

@Composable
internal fun SlotBanner(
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
private fun Stat(
    value: String,
    label: String,
    modifier: Modifier = Modifier
) {
    Column(
        modifier
            .clip(hrShape)
            .border(3.dp, ArcadePalette.brass, hrShape)
            .background(hrInk)
            .padding(8.dp)
    ) {
        Text(value, color = hrGold, fontFamily = PixelFontFamily, fontSize = 12.sp)
        Text(label, color = hrMint, fontFamily = PixelFontFamily, fontSize = 7.sp)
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
                containerColor = if (active) hrGold else hrInk,
                contentColor = if (active) hrInk else hrParchment,
                disabledContainerColor = if (active) hrGold.copy(alpha = 0.75f) else hrInk.copy(alpha = 0.5f),
                disabledContentColor = if (active) hrInk.copy(alpha = 0.85f) else hrParchment.copy(alpha = 0.5f)
            ),
        modifier = modifier.heightIn(min = 38.dp).border(3.dp, ArcadePalette.brass, hrShape).semantics { selected = active }
    ) {
        Text(label, fontFamily = PixelFontFamily, fontSize = 10.sp, maxLines = 1)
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
                    Offset((reel + 0.5f) * size.width / 5f, (row + 0.5f) * size.height / 3f)
                }
            for (point in 0 until points.size - 1) {
                drawLine(hrGold, points[point], points[point + 1], strokeWidth = 4f)
            }
        }
    }
}

@Composable
private fun HighRollerSymbol(
    name: String,
    atlas: ImageBitmap
) {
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

@Composable
private fun HighRollerBoard(
    reels: JSONArray,
    wins: JSONArray,
    working: Boolean,
    reveal: Int,
    // Read inside graphicsLayer, never during composition: a settled board must not rebuild
    // its symbol lists every frame just because the roll transition is still ticking.
    roll: () -> Float,
    atlas: ImageBitmap,
    fever: Boolean,
    modifier: Modifier
) {
    BoxWithConstraints(modifier) {
        val gap = 6.dp
        // Border (4dp each side) plus the 8dp inner padding is chrome the cells cannot use.
        val chrome = 24.dp
        val cell =
            // A tiny cell has no room for its 3 dp border plus the art inset, so the reels read
            // as blank squares; keep a floor that still shows the symbol.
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
                .background(if (fever) ArcadePalette.feverPanel else hrPanel, RoundedCornerShape(10.dp))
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
                                    ?: "diamond"
                            }
                        val previewBase =
                            List(3) { row -> hrSymbolIndex[(reel * 3 + row) % hrSymbolIndex.size] }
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
                                                    hrInk
                                                }
                                            ).clearAndSetSemantics { contentDescription = "$symbol, reel ${reel + 1}, row ${row + 1}" },
                                        contentAlignment = Alignment.Center
                                    ) {
                                        HighRollerSymbol(symbol, atlas)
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
