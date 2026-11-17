package com.diplomaquest.nativeapp

import android.os.SystemClock
import android.provider.Settings
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import org.json.JSONObject
import kotlin.math.floor
import kotlin.math.sin
import com.diplomaquest.nativeapp.ui.theme.EllieMascot

private val panel = Color(0xFF272043)
private val gold = Color(0xFFFFD46C)
private val muted = Color(0xFFE4D6BC)
private val ink = Color(0xFF17122C)
private val mint = Color(0xFF65D7AF)
private val symbols = listOf("bag", "stack", "attack", "raid", "shield", "energy")
private val names = listOf("coin pouch", "coin stack", "hammer", "raid flag", "shield", "energy capsule")

@Composable fun CasinoPortal(vm: QuestViewModel, open: () -> Unit) {
    ArcadeCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            EllieMascot("guide", Modifier.size(72.dp))
            Column(Modifier.weight(1f)) {
                Text("ELLIE'S ARCADE", color = gold, fontWeight = FontWeight.Black, fontSize = 21.sp)
                Text("Spin. Smash camps. Unearth treasure.", color = muted)
            }
        }
        Text("${vm.casino.optInt("spins")} spins ready · refills every 2 minutes", color = gold)
        Button(onClick = open, modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp)) { Text("Enter the arcade") }
    }
}

@Composable fun SlotsSection(vm: QuestViewModel, close: () -> Unit) {
    val context = LocalContext.current
    val prefs = remember { context.getSharedPreferences("dq_arcade", 0) }
    var calm by remember { mutableStateOf(prefs.getBoolean("calm", false)) }
    val systemCalm = Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
    val reduceMotion = calm || systemCalm
    var pending by remember { mutableStateOf(false) }
    var stopped by remember { mutableIntStateOf(3) }
    var started by remember { mutableLongStateOf(0) }
    var previous by remember { mutableStateOf(vm.lastSpin) }
    var shownSpin by remember { mutableStateOf(vm.lastSpin) }
    var camp by remember { mutableStateOf(JSONObject(vm.casino.toString())) }
    var burstKey by remember { mutableIntStateOf(0) }
    var help by remember { mutableStateOf(!vm.slotsHowToSeen) }
    val burst = remember { Animatable(1f) }
    val actionScene = remember { BringIntoViewRequester() }
    val gameScroll = rememberScrollState()
    LaunchedEffect(pending) { if (pending) gameScroll.scrollTo(0) }
    val casino = vm.casino
    val raid = casino.optJSONObject("raid")
    var nextIn by remember { mutableIntStateOf(casino.optInt("nextSpinInSec")) }
    LaunchedEffect(casino.optInt("spins"), casino.optInt("nextSpinInSec")) {
        val seconds = casino.optInt("nextSpinInSec")
        val until = SystemClock.elapsedRealtime() + seconds * 1000L
        do {
            nextIn = ((until - SystemClock.elapsedRealtime() + 999) / 1000).toInt().coerceAtLeast(0)
            if (nextIn == 0) break
            delay(1000)
        } while (true)
        if (seconds > 0) vm.refresh()
    }
    LaunchedEffect(vm.lastSpin, pending, reduceMotion) {
        val response = vm.lastSpin
        if (pending && response != null && response !== previous) {
            if (!reduceMotion) delay((1600 - (SystemClock.elapsedRealtime() - started)).coerceAtLeast(0))
            shownSpin = response
            repeat(3) { index ->
                stopped = index + 1
                if (!reduceMotion) delay(260)
            }
            if (!reduceMotion) delay(600)
            camp = JSONObject(vm.casino.toString())
            burstKey++
            pending = false
        }
    }
    LaunchedEffect(vm.error, vm.working) {
        if (pending && !vm.working && vm.error.isNotEmpty() && vm.lastSpin === previous) {
            stopped = 3; pending = false
        }
    }
    LaunchedEffect(casino, pending) { if (!pending) camp = JSONObject(casino.toString()) }
    LaunchedEffect(burstKey, reduceMotion) {
        if (burstKey > 0 && !reduceMotion) {
            if (shownSpin?.optJSONObject("result")?.optJSONObject("attack") != null) actionScene.bringIntoView()
            burst.snapTo(0f); burst.animateTo(1f, tween(1200))
        }
        else burst.snapTo(1f)
    }
    Column(Modifier.fillMaxSize().background(ink).safeDrawingPadding()) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 12.dp)) {
            Text("ELLIE'S ARCADE", color = gold, fontWeight = FontWeight.Black, fontSize = 21.sp, modifier = Modifier.padding(top = 8.dp))
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                TextButton(onClick = close) { Text("Back to quests") }
                TextButton(onClick = { help = true }) { Text("Help") }
            }
        }
        Column(Modifier.weight(1f).verticalScroll(gameScroll).padding(16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Text("THE FORTUNE MACHINE", color = gold, fontSize = 26.sp, fontWeight = FontWeight.Black)
            Text("${vm.state.optJSONObject("player")?.optInt("coins") ?: 0} COINS  ·  ${casino.optInt("shields")}/3 SHIELDS", color = mint, fontWeight = FontWeight.Bold)
            Box {
                ArcadeCard {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        repeat(3) { i ->
                            val symbol = shownSpin?.optJSONArray("reels")?.optString(i) ?: symbols[i]
                            FortuneReel(symbol, pending && stopped <= i, reduceMotion, i, Modifier.weight(1f))
                        }
                    }
                    Text(if (pending) { if (stopped == 0) "REELS ROLLING" else "LOCKING IN…" } else "READY FOR YOUR NEXT ADVENTURE", color = gold, fontWeight = FontWeight.Bold)
                }
                if (burst.value < 1f && shownSpin?.optJSONObject("result")?.optInt("coins", 0) != 0) CoinBurst(burst.value, Modifier.matchParentSize())
            }
            if (!pending) shownSpin?.let { spin ->
                val result = spin.optJSONObject("result") ?: JSONObject()
                ArcadeCard {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        EllieMascot(if (spin.optBoolean("jackpot")) "celebrate" else "encourage", Modifier.size(80.dp))
                        Column(Modifier.weight(1f)) {
                            Text(if (spin.optBoolean("jackpot")) "MEGA JACKPOT!" else "SPIN RESULT", color = gold, fontWeight = FontWeight.Black)
                            Text(result.optString("label"), fontSize = 20.sp, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
                        }
                    }
                    val prizes = buildList {
                        if (result.optInt("coins") > 0) add("+${result.optInt("coins")} coins")
                        if (result.optInt("spinsDelta") > 0) add("+${result.optInt("spinsDelta")} spins")
                        if (result.optInt("shieldDelta") > 0) add("+${result.optInt("shieldDelta")} shields")
                    }
                    if (prizes.isNotEmpty()) Text(prizes.joinToString(" · "), color = gold)
                    result.optJSONObject("counter")?.let { Text(it.optString("label"), color = mint) }
                }
            }
            ArcadeCard {
                Text("RIVAL CAMP · ${casino.optInt("trophies")} LEVELED", color = gold, fontWeight = FontWeight.Black)
                val attack = if (!pending && burstKey > 0) shownSpin?.optJSONObject("result")?.optJSONObject("attack") else null
                CampScene(burst.value, attack != null, Modifier.fillMaxWidth().height(130.dp).bringIntoViewRequester(actionScene))
                attack?.let { Text(if (it.optBoolean("destroyed")) "CAMP LEVELED!" else "${it.optInt("damage")} DAMAGE!", color = gold, fontWeight = FontWeight.Black) }
                Text(camp.optString("rivalName", "Procrastination Station"), fontSize = 20.sp, fontWeight = FontWeight.Bold)
                Text(camp.optString("rivalWorld", "Your next world"), color = muted)
                val hp = camp.optInt("rivalHp")
                val max = camp.optInt("rivalMaxHp", 1).coerceAtLeast(1)
                LinearProgressIndicator(progress = { hp.toFloat() / max }, modifier = Modifier.fillMaxWidth().semantics { stateDescription = "$hp of $max camp strength" })
                Text("$hp / $max strength · ${casino.optInt("rivalBonus")} coin camp bonus", color = muted)
            }
            if (!pending) raid?.let { board ->
                ArcadeCard {
                    Text("TREASURE RAID", color = gold, fontWeight = FontWeight.Black, fontSize = 22.sp)
                    Text("Choose your next dig. ${board.optInt("digs")} of 3 digs used.", color = muted)
                    val holes = board.optJSONArray("holes")
                    for (row in 0 until ((holes?.length() ?: 0) + 2) / 3) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            repeat(3) { col ->
                                val index = row * 3 + col
                                val hole = holes?.optJSONObject(index)
                                if (hole != null) DigTile(index, hole, !vm.working, reduceMotion, Modifier.weight(1f)) { vm.digSpot(index) }
                                else Spacer(Modifier.weight(1f))
                            }
                        }
                    }
                }
            }
            vm.lastDig?.let { dig ->
                Text(if (dig.optBoolean("done")) "RAID COMPLETE · +${dig.optInt("loot")} coins on the final dig" else "TREASURE FOUND · +${dig.optInt("loot")} coins", color = gold, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
            }
            if (vm.error.isNotEmpty()) {
                Text(vm.error, color = Color(0xFFFFB199))
                TextButton(onClick = vm::refresh, enabled = !vm.working) { Text("Sync arcade") }
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Checkbox(checked = calm, onCheckedChange = { calm = it; prefs.edit().putBoolean("calm", it).apply() })
                Text("Calm motion", color = muted, modifier = Modifier.weight(1f))
            }
            Text("${casino.optInt("room")} of ${casino.optInt("roomCap", 60)} jackpot coins left this week. Study rewards have their own allowance.", color = muted, fontSize = 12.sp)
        }
        Surface(color = panel) {
            Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("${casino.optInt("spins")}/${casino.optInt("spinsCap", 50)} SPINS · ${if (nextIn > 0) "+1 in %d:%02d".format(nextIn / 60, nextIn % 60) else "Ready"}", color = gold)
                Button(onClick = {
                    previous = vm.lastSpin; started = SystemClock.elapsedRealtime(); stopped = 0; pending = true; vm.spinSlots()
                }, enabled = !pending && !vm.working && raid == null && casino.optInt("spins") > 0,
                    colors = ButtonDefaults.buttonColors(containerColor = gold, contentColor = ink), modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp)) {
                    Text(when { pending -> "SPINNING…"; raid != null -> "FINISH YOUR RAID"; casino.optInt("spins") <= 0 -> "REFILLING"; else -> "SPIN!" }, fontSize = 22.sp, fontWeight = FontWeight.Black)
                }
            }
        }
    }
    if (help) AlertDialog(onDismissRequest = { help = false; vm.markSlotsHowToSeen() }, shape = RoundedCornerShape(4.dp), containerColor = panel, title = { Text("WELCOME TO ELLIE'S ARCADE") },
        text = { Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            EllieMascot("guide", Modifier.size(100.dp))
            Text("Match three reels for a jackpot. Hammers smash rival camps, flags open a three-dig treasure raid, and shields block counter-raids.")
            Text("One spin refills every 2 minutes, up to 50. A finished focus session adds 10 spins; module practice adds 5. All prizes are awarded by the game ledger.")
        } }, confirmButton = { Button(onClick = { help = false; vm.markSlotsHowToSeen() }) { Text("Let's play") } })
}

@Composable private fun FortuneReel(symbol: String, rolling: Boolean, calm: Boolean, index: Int, modifier: Modifier) {
    val target = symbols.indexOf(symbol).coerceAtLeast(0)
    val position = remember { Animatable(target.toFloat()) }
    LaunchedEffect(rolling, target, calm) {
        if (calm) position.snapTo(target.toFloat())
        else if (rolling) {
            while (true) position.animateTo(position.value + 1f, tween(90 + index * 12, easing = LinearEasing))
        } else {
            val cycle = floor(position.value / symbols.size).toInt() + 1
            position.animateTo((cycle * symbols.size + target).toFloat(), tween(560, easing = FastOutSlowInEasing))
        }
    }
    Canvas(modifier.height(140.dp).background(ink).border(4.dp, if (rolling) mint else gold).clipToBounds()
        .semantics { contentDescription = if (rolling) "Reel ${index + 1} rolling" else "Reel ${index + 1}: ${names[target]}" }) {
        val base = floor(position.value).toInt()
        val fraction = position.value - base
        for (step in -1..1) {
            val item = Math.floorMod(base + step, symbols.size)
            translate(size.width * .18f, size.height * (.22f + step - fraction)) { pixelSymbol(item, size.width * .64f) }
        }
    }
}

private fun DrawScope.pixelSymbol(symbol: Int, width: Float) {
    val pixel = width / 10f
    val patterns = listOf(
        listOf("...####...", "....##....", "..######..", ".########.", ".##.##.##.", ".########.", "..######.."),
        listOf("....#####.", "....#...#.", ".########.", ".#...#..#.", ".########.", ".#...#..#.", ".########."),
        listOf(".######...", ".######...", "...##.....", "...##.....", "...##.....", "...##.....", "...##....."),
        listOf("..#######.", "..#####...", "..#######.", "..#.......", "..#.......", "..#.......", ".###......"),
        listOf(".########.", ".##.##.##.", ".##.##.##.", "..######..", "...####...", "....##....", ".........."),
        listOf(".....###..", "....###...", "...###....", "..######..", "....###...", "...###....", "..###.....")
    )
    patterns[symbol].forEachIndexed { y, line -> line.forEachIndexed { x, cell ->
        if (cell == '#') drawRect(if (symbol == 4) mint else gold, Offset(x * pixel, y * pixel), Size(pixel, pixel))
    } }
}

@Composable private fun CoinBurst(progress: Float, modifier: Modifier) {
    Canvas(modifier) {
        repeat(18) { i ->
            val angle = i * 2.39996f
            val distance = progress * size.width * .55f
            val x = size.width / 2 + kotlin.math.cos(angle) * distance
            val y = size.height / 2 + sin(angle) * distance + progress * progress * 70.dp.toPx()
            drawRect(gold.copy(alpha = 1f - progress), Offset(x, y), Size(8.dp.toPx(), 8.dp.toPx()))
        }
    }
}

@Composable private fun CampScene(progress: Float, hit: Boolean, modifier: Modifier) {
    Canvas(modifier.background(ink)) {
        val shake = if (hit && progress < .7f) sin(progress * 45f) * (1 - progress) * 12.dp.toPx() else 0f
        val unit = size.height / 12
        translate(size.width / 2 - unit * 5 + shake, unit * 2) {
            drawRect(Color(0xFF8363AB), Offset(unit, unit * 3), Size(unit * 8, unit * 5))
            drawRect(gold, Offset(0f, unit * 2), Size(unit * 10, unit))
            drawRect(gold, Offset(unit, unit), Size(unit * 8, unit))
            drawRect(mint, Offset(unit * 4, unit * 5), Size(unit * 2, unit * 3))
            if (hit && progress < 1f) {
                translate(unit * (8 - progress * 4), -unit + progress * unit * 4) { pixelSymbol(2, unit * 4) }
                repeat(8) { i -> drawRect(gold.copy(alpha = 1 - progress), Offset(unit * 5 + (i - 4) * unit * progress, unit * (4 - progress * 3)), Size(unit / 2, unit / 2)) }
            }
        }
    }
}

@Composable private fun DigTile(index: Int, hole: JSONObject, enabled: Boolean, calm: Boolean, modifier: Modifier, dig: () -> Unit) {
    val dug = hole.optBoolean("dug")
    val reveal = remember { Animatable(if (dug) 1f else 0f) }
    LaunchedEffect(dug, calm) { if (calm) reveal.snapTo(if (dug) 1f else 0f) else reveal.animateTo(if (dug) 1f else 0f, tween(650)) }
    Box(modifier.height(88.dp).background(ink).border(3.dp, if (dug) mint else gold)
        .clickable(enabled = enabled && !dug, role = Role.Button) { dig() }
        .semantics { contentDescription = if (dug) "Dug spot ${index + 1}" else "Dig spot ${index + 1}" }, contentAlignment = Alignment.Center) {
        Text(if (dug) "DUG" else "DIG ${index + 1}", color = gold, fontWeight = FontWeight.Black)
        if (dug && reveal.value < 1f) Canvas(Modifier.matchParentSize()) {
            val shift = size.width * reveal.value
            drawRect(panel, Offset(-shift, 0f), Size(size.width / 2, size.height))
            drawRect(panel, Offset(size.width / 2 + shift, 0f), Size(size.width / 2, size.height))
        }
    }
}

@Composable private fun ArcadeCard(content: @Composable ColumnScope.() -> Unit) {
    Surface(color = panel, shape = RoundedCornerShape(4.dp), modifier = Modifier.fillMaxWidth().border(3.dp, gold, RoundedCornerShape(4.dp))) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp), content = content)
    }
}
