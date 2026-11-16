package com.diplomaquest.nativeapp

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import org.json.JSONArray
import org.json.JSONObject

// File-level duplicates of the shared primitives, per the Android module convention.
private val panel = Color(0xFF272043)
private val gold = Color(0xFFFFD46C)
private val muted = Color(0xFFE4D6BC)
private val reelBg = Color(0xFF1B1736)
private val alert = Color(0xFFFFB199)
private val mint = Color(0xFF65D7AF)

private val reelIcons = mapOf(
    "bag" to "💰", "stack" to "🪙", "attack" to "🔨",
    "raid" to "🏴‍☠️", "shield" to "🛡️", "energy" to "⚡"
)
private val reelNames = mapOf(
    "bag" to "coin pouch", "stack" to "coin stack", "attack" to "hammer",
    "raid" to "raid flag", "shield" to "shield", "energy" to "energy capsule"
)

private val howToTitles = listOf("WELCOME TO THE MACHINE", "MATCH THE REELS", "RAID THE CAMPS", "STUDY IS THE FAST LANE")
private val howToMoods = listOf("welcome", "thinking", "guide", "encourage")
private val howToCopy = listOf(
    "Spin whenever you like! The machine refills one spin every 2 minutes, all on its own — no study session required.",
    "Three of a kind is a MEGA JACKPOT. Coin pouches and stacks pay instantly, energy capsules bank extra spins, and shields guard your wallet when rivals strike back.",
    "Hammer reels smash the rival camp squatting in one of your worlds, and raid reels open a dig site — pick three spots and haul the loot home.",
    "Real study is the fast lane: a finished focus session adds 10 spins, module practice adds 5, and weekly vaults and verified courses load even more."
)

private fun JSONArray?.reelList(): List<String> = (0 until (this?.length() ?: 0)).map { this?.optString(it) ?: "" }

/**
 * Ellie's fortune machine: the Coin Master-style slots embedded in the Quest Board.
 * The machine refills itself (+1 spin every 2 minutes, 50 max) and study is the fast
 * lane: focus +10, practice +5, weekly vault +10, accepted course +15. All coin math
 * stays on the server and pays from the weekly jackpot allowance, separate from the
 * funded study allowance.
 */
@Composable
fun SlotsSection(vm: QuestViewModel) {
    val casino = vm.casino
    val raid = casino.optJSONObject("raid")
    var tick by remember { mutableIntStateOf(0) }
    LaunchedEffect(casino.optInt("nextSpinInSec")) {
        tick = 0
        while (casino.optInt("nextSpinInSec") > 0) {
            delay(1000)
            tick++
        }
    }
    val nextIn = (casino.optInt("nextSpinInSec") - tick).coerceAtLeast(0)
    var spinning by remember { mutableStateOf(false) }
    var displayReels by remember { mutableStateOf(vm.lastSpin?.optJSONArray("reels").reelList().ifEmpty { listOf("bag", "stack", "energy") }) }
    LaunchedEffect(vm.lastSpin) {
        val reels = vm.lastSpin?.optJSONArray("reels").reelList()
        if (reels.isNotEmpty()) {
            displayReels = reels
            spinning = false
        }
    }
    LaunchedEffect(vm.error) { if (vm.error.isNotEmpty()) spinning = false }
    LaunchedEffect(spinning) {
        val bag = reelIcons.keys.toList()
        while (spinning) {
            displayReels = List(3) { bag.random() }
            delay(85)
        }
    }
    val spins = casino.optInt("spins")
    val spinsCap = casino.optInt("spinsCap", 20)
    var howToStep by remember { mutableStateOf(if (vm.slotsHowToSeen) -1 else 0) }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        QuestCard {
            Text("ELLIE'S FORTUNE MACHINE", color = gold, fontWeight = FontWeight.Black, fontSize = 13.sp)
            Text("Play anytime — no study session needed. The machine refills one spin every 2 minutes, and study is the fast lane: a finished focus session adds 10 spins, module practice adds 5.", color = muted, fontSize = 13.sp)
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                displayReels.forEachIndexed { i, symbol ->
                    Box(
                        Modifier.weight(1f).height(96.dp)
                            .background(reelBg, RoundedCornerShape(4.dp))
                            .border(3.dp, gold, RoundedCornerShape(4.dp))
                            .semantics { contentDescription = "Reel ${i + 1}: ${reelNames[symbol] ?: symbol}" },
                        contentAlignment = Alignment.Center
                    ) { Text(reelIcons[symbol] ?: "❓", fontSize = 42.sp) }
                }
            }
            Button(
                enabled = raid == null && spins > 0 && !vm.working && !spinning,
                onClick = { spinning = true; vm.spinSlots() },
                modifier = Modifier.fillMaxWidth().height(52.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = gold, contentColor = Color(0xFF211838),
                    disabledContainerColor = panel, disabledContentColor = muted
                )
            ) {
                Text(
                    if (raid != null) "FINISH THE RAID FIRST" else if (spins <= 0) "REFILLING" else "SPIN!",
                    fontWeight = FontWeight.Black, fontSize = 18.sp
                )
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Text("SPINS $spins/$spinsCap", color = gold, fontWeight = FontWeight.Bold)
                Text(
                    when {
                        spins >= spinsCap -> "Machine is full"
                        nextIn > 0 -> "+1 spin in %d:%02d".format(nextIn / 60, nextIn % 60)
                        else -> ""
                    },
                    color = muted, fontSize = 12.sp
                )
            }
            Text("Jackpot allowance left: ${casino.optInt("room")} of ${casino.optInt("roomCap", 60)} coins this week — separate from study rewards.", color = muted, fontSize = 12.sp)
            TextButton(onClick = { howToStep = 0 }, modifier = Modifier.align(Alignment.End)) { Text("How to play", fontSize = 12.sp) }
        }
        vm.lastSpin?.let { spin ->
            val result = spin.optJSONObject("result") ?: JSONObject()
            val attack = result.optJSONObject("attack")
            val big = spin.optBoolean("jackpot") || attack?.optBoolean("destroyed") == true
            QuestCard {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    EllieMascot(
                        mood = if (big) "celebrate" else "encourage",
                        modifier = Modifier.size(72.dp),
                        contentDescription = if (big) "Ellie celebrating a big win" else "Ellie cheering you on"
                    )
                    Spacer(Modifier.width(12.dp))
                    Column {
                        Text(if (spin.optBoolean("jackpot")) "MEGA JACKPOT!" else "LAST SPIN", color = gold, fontWeight = FontWeight.Black, fontSize = 13.sp)
                        Text(result.string("label"), fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
                    }
                }
                val effects = buildList {
                    if (result.optInt("coins") > 0) add("+${result.optInt("coins")} coins")
                    if (result.optInt("spinsDelta") > 0) add("+${result.optInt("spinsDelta")} spins")
                    if (result.optInt("shieldDelta") > 0) add("+${result.optInt("shieldDelta")} shield")
                    attack?.let {
                        if (it.optBoolean("destroyed")) add("Camp leveled!") else if (it.optInt("damage") > 0) add("${it.optInt("damage")} damage")
                    }
                }
                if (effects.isNotEmpty()) Text(effects.joinToString("   •   "), color = gold, fontSize = 13.sp)
                spin.optJSONObject("counter")?.let { Text(it.string("label"), color = alert, fontSize = 13.sp) }
            }
        }
        raid?.let { board ->
            QuestCard {
                Text("RAID IN PROGRESS", color = gold, fontWeight = FontWeight.Black)
                Text("The camp buried loot before you smashed in. Pick three dig spots.", color = muted)
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    board.optJSONArray("holes").objects().forEachIndexed { i, hole ->
                        val dug = hole.optBoolean("dug")
                        Box(
                            Modifier.weight(1f).height(72.dp)
                                .background(reelBg, RoundedCornerShape(4.dp))
                                .border(3.dp, if (dug) mint else gold, RoundedCornerShape(4.dp))
                                .clickable(enabled = !dug && !vm.working, role = Role.Button, onClickLabel = "Dig spot ${i + 1}") { vm.digSpot(i) }
                                .semantics { contentDescription = if (dug) "Dug spot ${i + 1}" else "Dig spot ${i + 1}, not dug yet" },
                            contentAlignment = Alignment.Center
                        ) {
                            Text(
                                if (dug) (if (hole.optInt("loot") > 0) "+${hole.optInt("loot")}" else "💤") else "❓",
                                fontSize = 22.sp, fontWeight = FontWeight.Black,
                                color = if (dug) gold else muted
                            )
                        }
                    }
                }
                Text("${board.optInt("digs")} of 3 digs used", color = gold, fontSize = 12.sp)
            }
        }
        vm.lastDig?.takeIf { it.optBoolean("done") && raid == null }?.let {
            QuestCard {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    EllieMascot(mood = "celebrate", modifier = Modifier.size(64.dp), contentDescription = "Ellie celebrating the raid")
                    Column(Modifier.weight(1f)) {
                        Text("RAID COMPLETE", color = gold, fontWeight = FontWeight.Black)
                        Text("Loot hauled home. Ellie is proud of you.", color = muted, fontSize = 13.sp)
                    }
                    TextButton(onClick = { vm.clearDig() }) { Text("Continue") }
                }
            }
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Box(Modifier.weight(1f)) { StatCard("SHIELDS", "${casino.optInt("shields")}/3", "block rival counter-raids") }
            Box(Modifier.weight(1f)) { StatCard("CAMPS LEVELED", "${casino.optInt("trophies")}", "each round gets tougher") }
        }
        QuestCard {
            Text("RIVAL CAMP", color = gold, fontWeight = FontWeight.Black)
            Text(casino.string("rivalName", "Procrastination Station"), fontWeight = FontWeight.Bold, fontSize = 19.sp)
            Text("Squatting in ${casino.string("rivalWorld", "your worlds")}", color = muted, fontSize = 13.sp)
            val hp = casino.optInt("rivalHp")
            val maxHp = casino.optInt("rivalMaxHp", if (hp > 0) hp else 1)
            LinearProgressIndicator(
                progress = { if (maxHp == 0) 0f else hp.toFloat() / maxHp },
                modifier = Modifier.fillMaxWidth().semantics { stateDescription = "$hp of $maxHp camp strength" }
            )
            Text("Hammer the camp down to level it and pocket a ${casino.optInt("rivalBonus")} coin bonus. Shields guard your wallet when camps strike back.", color = muted, fontSize = 12.sp)
        }
        Text("Slot coins come from their own ${casino.optInt("roomCap", 60)}-coin weekly jackpot allowance, separate from study rewards — the server keeps the ledger, the app never invents coins. XP and academic credits still come from real study and reviewed evidence.", color = muted, fontSize = 12.sp)
    }
    if (howToStep >= 0) {
        AlertDialog(
            onDismissRequest = { howToStep = -1; vm.markSlotsHowToSeen() },
            shape = RoundedCornerShape(4.dp),
            containerColor = panel,
            title = {
                Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.fillMaxWidth()) {
                    EllieMascot(mood = howToMoods[howToStep], modifier = Modifier.size(116.dp), contentDescription = "Ellie explaining the fortune machine")
                    Spacer(Modifier.height(8.dp))
                    Text(howToTitles[howToStep], color = gold, fontWeight = FontWeight.Black, fontSize = 18.sp, textAlign = TextAlign.Center)
                }
            },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text("Ellie's how-to · ${howToStep + 1} of 4", color = gold, fontSize = 12.sp)
                    Text(howToCopy[howToStep], color = muted, fontSize = 15.sp)
                }
            },
            confirmButton = {
                Button(onClick = { if (howToStep < 3) howToStep++ else { howToStep = -1; vm.markSlotsHowToSeen() } }) { Text(if (howToStep == 3) "Let's spin!" else "Continue") }
            },
            dismissButton = {
                TextButton(onClick = { howToStep = -1; vm.markSlotsHowToSeen() }) { Text("Skip") }
            }
        )
    }
}

@Composable private fun QuestCard(content: @Composable ColumnScope.() -> Unit) { Surface(color = panel, shape = RoundedCornerShape(4.dp), modifier = Modifier.fillMaxWidth().border(2.dp, Color(0xFFA66B28), RoundedCornerShape(4.dp))) {
    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(9.dp), content = content)
} }
@Composable private fun StatCard(label: String, value: String, sub: String) { Surface(color = panel, shape = RoundedCornerShape(4.dp), modifier = Modifier.fillMaxWidth().border(1.dp, Color(0xFFA66B28), RoundedCornerShape(4.dp))) {
    Column(Modifier.padding(16.dp)) { Text(label, color = muted, fontSize = 11.sp); Text(value, color = gold, fontWeight = FontWeight.Black, fontSize = 27.sp); Text(sub, color = muted, fontSize = 11.sp) }
} }
