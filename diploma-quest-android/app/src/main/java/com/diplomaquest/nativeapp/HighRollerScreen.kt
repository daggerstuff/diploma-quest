package com.diplomaquest.nativeapp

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
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.json.JSONArray
import org.json.JSONObject

private val hrCellShape = RoundedCornerShape(14.dp)
private val hrPill = RoundedCornerShape(50)
private val hrGold = Color(0xFFFFC600)
private val hrGoldDeep = Color(0xFFEB9B00)
private val hrPurple = Color(0xFF7B00B9)
private val hrPurpleDeep = Color(0xFF470369)
private val hrMagenta = Color(0xFFBA28C3)
private val hrLime = Color(0xFFBAFF00)
private val hrGreen = Color(0xFF00D97E)
private val hrInk = Color(0xFF1A0526)
private val hrWhite = Color(0xFFFFFFFF)
private val hrMuted = Color(0xFFE9D9FF)

@Composable fun HighRollerScreen(
    vm: QuestViewModel,
    onClose: () -> Unit
) {
    val hr = vm.highRoller
    val last = hr.optJSONObject("lastRound")
    var bet by remember { mutableIntStateOf(hr.optInt("betPerLine", 1)) }
    var lines by remember { mutableIntStateOf(hr.optInt("lines", 20)) }
    val freeSpins = hr.optInt("freeSpins")
    val wallet = vm.state.optJSONObject("player")
    val arcadeCoins = wallet?.optInt("arcadeCoins") ?: 0
    val totalBet = bet * lines
    val reels = last?.optJSONArray("reels") ?: JSONArray()
    val wins = last?.optJSONArray("wins") ?: JSONArray()
    val payout = last?.optInt("payout") ?: 0
    val result =
        when {
            vm.working -> "SPINNING…"
            payout > 0 -> "WIN $payout ARCADE"
            last?.optBoolean("free") == true -> "FREE SPIN — NO WIN"
            last != null -> "NO WIN THIS TIME"
            else -> "MATCH 3+ FROM THE LEFT ON ANY OF 20 LINES"
        }
    Box(
        Modifier.fillMaxSize().background(
            Brush.verticalGradient(listOf(Color(0xFFA11BD6), hrPurple, hrPurpleDeep))
        )
    ) {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text(
                    "HIGH ROLLER",
                    color = hrWhite,
                    fontFamily = FontFamily.SansSerif,
                    fontWeight = FontWeight.Black,
                    fontSize = 22.sp,
                    modifier = Modifier.weight(1f)
                )
                TextButton(onClick = onClose) { Text("Close", color = hrLime, fontWeight = FontWeight.Bold) }
            }
            Text("5 reels · 3 rows · 20 lines · 2× during free spins", color = hrMuted, fontFamily = FontFamily.SansSerif)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                Stat("$freeSpins", "FREE SPINS", Modifier.weight(1f))
                Stat("$arcadeCoins", "ARCADE", Modifier.weight(1f))
                Stat("$totalBet", "TOTAL BET", Modifier.weight(1f))
            }
            Box(Modifier.fillMaxWidth()) {
                Column(
                    Modifier
                        .fillMaxWidth()
                        .background(Brush.verticalGradient(listOf(Color(0xFF2A0A3D), hrInk)), RoundedCornerShape(18.dp))
                        .border(3.dp, hrGold, RoundedCornerShape(18.dp))
                        .padding(10.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    for (row in 0 until 3) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            for (reel in 0 until 5) {
                                val column = reels.optJSONArray(reel)
                                val symbol = column?.optString(row).orEmpty().ifEmpty { "diamond" }
                                Box(
                                    Modifier
                                        .weight(1f)
                                        .aspectRatio(1f)
                                        .background(Brush.verticalGradient(listOf(Color(0xFF3B0F57), Color(0xFF240533))), hrCellShape)
                                        .border(1.dp, hrMagenta, hrCellShape),
                                    contentAlignment = Alignment.Center
                                ) {
                                    HighRollerSymbol(symbol)
                                }
                            }
                        }
                    }
                }
                PaylineOverlay(wins, Modifier.matchParentSize())
            }
            if (freeSpins > 0) {
                Text(
                    "$freeSpins free spins left · every line pays 2×",
                    color = hrLime,
                    fontFamily = FontFamily.SansSerif,
                    fontWeight = FontWeight.Bold
                )
            }
            Text("BET PER LINE", color = hrMuted, fontFamily = FontFamily.SansSerif, fontWeight = FontWeight.Bold, fontSize = 12.sp)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf(1, 2, 5, 10).forEach { value -> Chip("$value", bet == value) { bet = value } }
            }
            Text("LINES", color = hrMuted, fontFamily = FontFamily.SansSerif, fontWeight = FontWeight.Bold, fontSize = 12.sp)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf(1, 5, 10, 20).forEach { value -> Chip("$value", lines == value) { lines = value } }
            }
            Button(
                onClick = { vm.spinHighRoller(bet, lines) },
                enabled = !vm.working && (freeSpins > 0 || arcadeCoins >= totalBet),
                shape = hrPill,
                colors = ButtonDefaults.buttonColors(containerColor = hrGreen, contentColor = Color(0xFF04220F)),
                modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp)
            ) {
                Text(
                    if (freeSpins > 0) "FREE SPIN" else "SPIN",
                    fontFamily = FontFamily.SansSerif,
                    fontWeight = FontWeight.Black,
                    fontSize = 17.sp
                )
            }
            Text(
                result,
                color = if (payout > 0) hrGold else hrMuted,
                fontFamily = FontFamily.SansSerif,
                fontWeight = FontWeight.Black,
                fontSize = 16.sp
            )
            if (vm.error.isNotEmpty()) Text(vm.error, color = Color(0xFFFF7A7A), fontFamily = FontFamily.SansSerif)
            Text(
                "The server owns the reels, paylines and wallet. Three or more stars anywhere on the board award 10 free spins; free spins never charge the arcade wallet.",
                color = hrMuted,
                fontFamily = FontFamily.SansSerif,
                fontSize = 12.sp
            )
        }
    }
}

@Composable private fun Stat(
    value: String,
    label: String,
    modifier: Modifier = Modifier
) {
    Column(
        modifier
            .background(Color(0xCC1A0526), RoundedCornerShape(14.dp))
            .border(1.dp, hrMagenta, RoundedCornerShape(14.dp))
            .padding(8.dp)
    ) {
        Text(value, color = hrGold, fontFamily = FontFamily.SansSerif, fontWeight = FontWeight.Black, fontSize = 18.sp)
        Text(label, color = hrMuted, fontFamily = FontFamily.SansSerif, fontSize = 10.sp, fontWeight = FontWeight.Bold)
    }
}

@Composable private fun Chip(
    label: String,
    active: Boolean,
    onClick: () -> Unit
) {
    Button(
        onClick = onClick,
        shape = hrPill,
        colors =
            ButtonDefaults.buttonColors(
                containerColor = if (active) hrGold else Color(0xFF2A0A3D),
                contentColor = if (active) hrInk else hrWhite
            ),
        modifier = Modifier.heightIn(min = 42.dp).border(2.dp, hrGold, hrPill)
    ) { Text(label, fontFamily = FontFamily.SansSerif, fontWeight = FontWeight.Bold) }
}

@Composable private fun PaylineOverlay(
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
                drawLine(hrLime, points[point], points[point + 1], strokeWidth = 5f)
            }
        }
    }
}

@Composable private fun HighRollerSymbol(name: String) {
    val blue = Color(0xFF5DC9FA)
    val red = Color(0xFFFF4D6D)
    val pink = Color(0xFFFF77A8)
    val green = Color(0xFF63C74D)
    val orange = Color(0xFFFFA300)
    when (name) {
        "diamond" -> {
            Canvas(Modifier.size(38.dp)) {
                val path =
                    Path().apply {
                        moveTo(size.width / 2, 0f)
                        lineTo(size.width, size.height / 2)
                        lineTo(size.width / 2, size.height)
                        lineTo(0f, size.height / 2)
                        close()
                    }
                drawPath(path, Brush.linearGradient(listOf(Color(0xFFC8F4FF), blue)))
                drawPath(path, Color.White.copy(alpha = 0.75f), style = Stroke(width = 3f))
            }
        }

        "star" -> {
            Canvas(Modifier.size(38.dp)) {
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
                drawPath(path, Brush.linearGradient(listOf(Color(0xFFFFF3A0), hrGold, hrGoldDeep)))
            }
        }

        "bell" -> {
            Canvas(Modifier.size(38.dp)) {
                drawCircle(Brush.radialGradient(listOf(Color(0xFFFFF3A0), hrGold, hrGoldDeep)), radius = size.minDimension * 0.38f, center = Offset(size.width / 2, size.height * 0.55f))
                drawRect(hrGoldDeep, topLeft = Offset(size.width * 0.45f, size.height * 0.82f), size = Size(size.width * 0.1f, size.height * 0.14f))
            }
        }

        "cherry" -> {
            Canvas(Modifier.size(38.dp)) {
                drawCircle(red, radius = size.minDimension * 0.24f, center = Offset(size.width * 0.32f, size.height * 0.66f))
                drawCircle(pink, radius = size.minDimension * 0.24f, center = Offset(size.width * 0.68f, size.height * 0.66f))
                drawLine(green, Offset(size.width * 0.5f, size.height * 0.42f), Offset(size.width * 0.7f, 0f), strokeWidth = 3f)
            }
        }

        "lemon" -> {
            Canvas(Modifier.size(38.dp)) {
                drawCircle(Brush.radialGradient(listOf(Color(0xFFFFFFB0), hrGold)), radius = size.minDimension * 0.32f, center = Offset(size.width / 2, size.height * 0.58f))
                drawRect(green, topLeft = Offset(size.width * 0.58f, size.height * 0.1f), size = Size(size.width * 0.2f, size.height * 0.12f))
            }
        }

        "orange" -> {
            Canvas(Modifier.size(38.dp)) {
                drawCircle(Brush.radialGradient(listOf(Color(0xFFFFD08A), orange)), radius = size.minDimension * 0.32f, center = Offset(size.width / 2, size.height * 0.58f))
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
                color = if (name == "wild") hrLime else hrWhite,
                fontFamily = FontFamily.SansSerif,
                fontWeight = FontWeight.Black,
                fontSize = if (name == "wild") 11.sp else 24.sp
            )
        }
    }
}
