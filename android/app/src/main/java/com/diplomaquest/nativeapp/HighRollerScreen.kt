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
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.diplomaquest.nativeapp.ui.theme.PixelFontFamily
import kotlinx.coroutines.delay
import org.json.JSONArray
import org.json.JSONObject

private val hrShape = RoundedCornerShape(4.dp)
private val hrCellShape = RoundedCornerShape(4.dp)
private val hrGold = ArcadePalette.gold
private val hrPlum = ArcadePalette.plum
private val hrInk = ArcadePalette.ink
private val hrPanel = ArcadePalette.panel
private val hrMint = ArcadePalette.mint
private val hrParchment = ArcadePalette.parchment

@Composable
fun HighRollerScreen(
    vm: QuestViewModel,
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
            animationSpec = infiniteRepeatable(tween(420, easing = LinearEasing), RepeatMode.Restart),
            label = "hr-roll"
        )
    var reveal by remember { mutableIntStateOf(5) }
    var wasWorking by remember { mutableStateOf(false) }
    LaunchedEffect(vm.working) {
        if (vm.working) {
            wasWorking = true
            reveal = 0
        } else if (wasWorking) {
            wasWorking = false
            for (index in 1..5) {
                reveal = index
                delay(90)
            }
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
    Box(Modifier.fillMaxSize().background(hrInk)) {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text(
                    "HIGH ROLLER",
                    color = hrGold,
                    fontFamily = PixelFontFamily,
                    fontSize = 12.sp,
                    modifier = Modifier.weight(1f)
                )
                TextButton(onClick = onClose) { Text("Close", fontFamily = PixelFontFamily, fontSize = 9.sp) }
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
            Box(
                Modifier
                    .fillMaxWidth()
                    .border(4.dp, ArcadePalette.brass, hrShape)
                    .background(hrPanel)
                    .padding(8.dp)
            ) {
                BoxWithConstraints(Modifier.fillMaxWidth()) {
                    val gap = 6.dp
                    val cell = (maxWidth - gap * 4) / 5
                    val boardHeight = cell * 3 + gap * 2
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(gap)) {
                        for (reel in 0 until 5) {
                            val settled = !vm.working && reel < reveal
                            val column = reels.optJSONArray(reel)
                            val resultSymbols =
                                (0 until 3).map {
                                    column?.optString(it)?.takeIf { name -> name.isNotEmpty() && name != "null" }
                                        ?: "diamond"
                                }
                            val previewBase =
                                listOf("diamond", "seven", "bell", "cherry", "lemon", "orange", "a", "k", "q", "j", "ten", "wild", "star")
                                    .let { names -> List(3) { names[(reel * 3 + it) % names.size] } }
                            val symbols = if (settled) resultSymbols else previewBase + previewBase
                            Column(
                                Modifier
                                    .weight(1f)
                                    .height(boardHeight)
                                    .clip(hrCellShape)
                            ) {
                                Column(
                                    Modifier
                                        .wrapContentHeight(unbounded = true, align = Alignment.Top)
                                        .then(if (settled) Modifier else Modifier.clearAndSetSemantics { })
                                        .graphicsLayer {
                                            translationY = if (settled) 0f else -roll * ((cell + gap) * 3).toPx()
                                        },
                                    verticalArrangement = Arrangement.spacedBy(gap)
                                ) {
                                    symbols.forEachIndexed { row, symbol ->
                                        val win = settled && reveal >= 5 && cellIsWin(wins, reel, row)
                                        Box(
                                            Modifier
                                                .fillMaxWidth()
                                                .aspectRatio(1f)
                                                .border(3.dp, if (win) hrGold else hrPlum, hrCellShape)
                                                .background(hrInk)
                                                .clearAndSetSemantics { contentDescription = "$symbol, reel ${reel + 1}, row ${row + 1}" },
                                            contentAlignment = Alignment.Center
                                        ) {
                                            HighRollerSymbol(symbol)
                                        }
                                    }
                                }
                            }
                        }
                    }
                    if (!vm.working && reveal >= 5) PaylineOverlay(wins, Modifier.matchParentSize())
                }
            }
            if (freeSpins > 0) {
                Text(
                    "$freeSpins FREE SPINS LEFT · EVERY LINE PAYS 2X",
                    color = hrGold,
                    fontFamily = PixelFontFamily,
                    fontSize = 9.sp
                )
            }
            Text("BET PER LINE", color = hrParchment, fontFamily = PixelFontFamily, fontSize = 9.sp)
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                listOf(1, 2, 5, 10).forEach { value -> Chip("$value", lockedBet == value, enabled = freeSpins == 0) { bet = value } }
            }
            Text("LINES", color = hrParchment, fontFamily = PixelFontFamily, fontSize = 9.sp)
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                listOf(1, 5, 10, 20).forEach { value -> Chip("$value", lockedLines == value, enabled = freeSpins == 0) { lines = value } }
            }
            Button(
                onClick = { vm.spinHighRoller(lockedBet, lockedLines) },
                enabled = !vm.working && (freeSpins > 0 || arcadeCoins >= totalBet),
                shape = hrShape,
                colors = ButtonDefaults.buttonColors(containerColor = hrPlum, contentColor = hrParchment),
                modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp).border(3.dp, hrGold, hrShape)
            ) {
                Text(
                    if (freeSpins > 0) "FREE SPIN" else "SPIN",
                    fontFamily = PixelFontFamily,
                    fontSize = 12.sp
                )
            }
            SlotBanner(result, payout > 0)
            if (vm.error.isNotEmpty()) {
                Text(vm.error, color = ArcadePalette.warning, fontFamily = PixelFontFamily, fontSize = 9.sp)
            }
            Text(
                "THE SERVER OWNS THE REELS, PAYLINES AND WALLET. THREE OR MORE STARS ANYWHERE AWARD 10 FREE SPINS; FREE SPINS NEVER CHARGE THE ARCADE WALLET.",
                color = hrParchment,
                fontFamily = PixelFontFamily,
                fontSize = 8.sp
            )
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
    onClick: () -> Unit
) {
    Button(
        onClick = onClick,
        enabled = enabled,
        shape = hrShape,
        colors =
            ButtonDefaults.buttonColors(
                containerColor = if (active) hrGold else hrInk,
                contentColor = if (active) hrInk else hrParchment,
                disabledContainerColor = if (active) hrGold.copy(alpha = 0.75f) else hrInk.copy(alpha = 0.5f),
                disabledContentColor = if (active) hrInk.copy(alpha = 0.85f) else hrParchment.copy(alpha = 0.5f)
            ),
        modifier = Modifier.heightIn(min = 40.dp).border(3.dp, ArcadePalette.brass, hrShape).semantics { selected = active }
    ) {
        Text(label, fontFamily = PixelFontFamily, fontSize = 10.sp)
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
private fun HighRollerSymbol(name: String) {
    val blue = Color(0xFF5DC9FA)
    val red = Color(0xFFFF4D6D)
    val pink = Color(0xFFFF77A8)
    val green = Color(0xFF63C74D)
    val orange = Color(0xFFFFA300)
    when (name) {
        "diamond" -> {
            Canvas(Modifier.size(30.dp)) {
                val path =
                    Path().apply {
                        moveTo(size.width / 2, 0f)
                        lineTo(size.width, size.height / 2)
                        lineTo(size.width / 2, size.height)
                        lineTo(0f, size.height / 2)
                        close()
                    }
                drawPath(path, blue)
                drawPath(path, Color(0xFFC8F4FF), style = Stroke(width = 2f))
            }
        }

        "star" -> {
            Canvas(Modifier.size(30.dp)) {
                val path =
                    Path().apply {
                        for (point in 0 until 10) {
                            val radius = if (point % 2 == 0) size.minDimension / 2 else size.minDimension / 5
                            val angle = Math.toRadians((point * 36 - 90).toDouble())
                            val x = size.width / 2 + (radius * Math.cos(angle)).toFloat()
                            val y = size.height / 2 + (radius * Math.sin(angle)).toFloat()
                            if (point == 0) moveTo(x, y) else lineTo(x, y)
                        }
                        close()
                    }
                drawPath(path, hrGold)
            }
        }

        "bell" -> {
            Canvas(Modifier.size(30.dp)) {
                drawCircle(hrGold, radius = size.minDimension * 0.38f, center = Offset(size.width / 2, size.height * 0.55f))
                drawRect(
                    ArcadePalette.brass,
                    topLeft = Offset(size.width * 0.45f, size.height * 0.82f),
                    size = Size(size.width * 0.1f, size.height * 0.14f)
                )
            }
        }

        "cherry" -> {
            Canvas(Modifier.size(30.dp)) {
                drawCircle(red, radius = size.minDimension * 0.24f, center = Offset(size.width * 0.32f, size.height * 0.66f))
                drawCircle(pink, radius = size.minDimension * 0.24f, center = Offset(size.width * 0.68f, size.height * 0.66f))
                drawLine(green, Offset(size.width * 0.5f, size.height * 0.42f), Offset(size.width * 0.7f, 0f), strokeWidth = 3f)
            }
        }

        "lemon" -> {
            Canvas(Modifier.size(30.dp)) {
                drawCircle(hrGold, radius = size.minDimension * 0.32f, center = Offset(size.width / 2, size.height * 0.58f))
                drawRect(green, topLeft = Offset(size.width * 0.58f, size.height * 0.1f), size = Size(size.width * 0.2f, size.height * 0.12f))
            }
        }

        "orange" -> {
            Canvas(Modifier.size(30.dp)) {
                drawCircle(orange, radius = size.minDimension * 0.32f, center = Offset(size.width / 2, size.height * 0.58f))
                drawRect(green, topLeft = Offset(size.width * 0.55f, size.height * 0.08f), size = Size(size.width * 0.24f, size.height * 0.12f))
            }
        }

        else -> {
            Text(
                when (name) {
                    "ten" -> "10"
                    "wild" -> "WILD"
                    else -> name.uppercase()
                },
                color = if (name == "wild") ArcadePalette.plum else hrGold,
                fontFamily = PixelFontFamily,
                fontWeight = FontWeight.Bold,
                fontSize = if (name == "wild") 9.sp else 18.sp
            )
        }
    }
}
