package com.diplomaquest.nativeapp

import android.content.Intent
import android.graphics.BitmapFactory
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.diplomaquest.nativeapp.ui.theme.EllieClues
import com.diplomaquest.nativeapp.ui.theme.EllieMascot
import com.diplomaquest.nativeapp.ui.theme.Header
import com.diplomaquest.nativeapp.ui.theme.QuestCard
import com.diplomaquest.nativeapp.ui.theme.QuestColors
import com.diplomaquest.nativeapp.ui.theme.StatCard
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File

@Composable internal fun MasterScreen(vm: QuestViewModel) {
    var invite by remember { mutableStateOf("") }
    val evidence =
        vm.state
            .optJSONArray("evidence")
            .objects()
            .filter { it.string("state") == "pending" }
    val milestones = vm.state.optJSONArray("milestones").objects()
    val claims =
        vm.state
            .optJSONArray("claims")
            .objects()
            .filter { it.int("fulfilled") == 0 }
    var adminStatus by remember { mutableStateOf<JSONObject?>(null) }
    var adminUsers by remember { mutableStateOf<JSONObject?>(null) }
    var adminLoaded by remember { mutableStateOf(false) }
    var opsMetrics by remember { mutableStateOf<JSONObject?>(null) }
    var opsErrors by remember { mutableStateOf<JSONObject?>(null) }
    var opsFunnel by remember { mutableStateOf<JSONObject?>(null) }
    var powerKind by remember { mutableStateOf("focus-xp") }
    var powerHours by remember { mutableStateOf("24") }
    var powerNote by remember { mutableStateOf("") }
    var grantItem by remember { mutableStateOf("") }
    var grantOpen by remember { mutableStateOf(false) }
    var bossName by remember { mutableStateOf("") }
    var eventName by remember { mutableStateOf("") }
    var eventStartHours by remember { mutableStateOf("0") }
    var eventDurationHours by remember { mutableStateOf("48") }
    var eventMult by remember { mutableStateOf("1") }
    var eventBonus by remember { mutableStateOf("0") }
    var eventCosmetic by remember { mutableStateOf("") }
    var eventCosmeticOpen by remember { mutableStateOf(false) }
    var eventVaultMult by remember { mutableStateOf("1") }
    var eventJackpotFloor by remember { mutableStateOf("0") }
    var eventSpotlight by remember { mutableStateOf("") }
    var eventSpotlightOpen by remember { mutableStateOf(false) }
    var eventSpotlightXp by remember { mutableStateOf("0") }
    var eventCacheMult by remember { mutableStateOf("1") }
    val powerCatalog =
        remember(vm.state) {
            vm.state
                .optJSONObject("powers")
                ?.optJSONArray("catalog")
                ?.objects() ?: emptyList()
        }
    val powerMaxHours =
        powerCatalog
            .firstOrNull { it.string("kind") == powerKind }
            ?.optInt("maxHours")
            ?.takeIf { it > 0 } ?: 168
    val powerHoursValue = powerHours.toIntOrNull()
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item { TextButton(onClick = vm::previewBirthday) { Text("Preview birthday event") } }
        item { Header("GAME MASTER", "Fund rewards and review real academic evidence.") }
        item {
            QuestCard {
                Text("WEEKLY FUNDING", color = QuestColors.Gold, fontWeight = FontWeight.Black)
                Text("$25 total: $15 regular, $7.50 milestones, $2.50 mystery.", color = QuestColors.Muted)
                if (vm.state.optJSONObject("player")?.optBoolean("regularFunded", true) == false) {
                    Text("This week is not funded yet - the player earns XP but no coins until you fund it.", color = QuestColors.Gold)
                }
                Button(onClick = { vm.execute("fund", message = "Weekly budget funded") }) { Text("Fund current week") }
            }
        }
        item {
            QuestCard {
                Text("WORLD BOSS", color = QuestColors.Gold, fontWeight = FontWeight.Black)
                Text("Fund this week's encounter. 30 HP, 40-coin bounty; each strike costs 1 ticket and deals 3–5 damage. Payouts come from the weekly arcade vault.", color = QuestColors.Muted)
                vm.casino.optJSONObject("boss")?.let { boss ->
                    Text(
                        "${boss.string("name")} — ${boss.int("hp")}/${boss.int("maxHp")} HP · ${boss.int("bounty")}-coin bounty" +
                            if (boss.optBoolean("slain")) " · slain" else "",
                        fontWeight = FontWeight.SemiBold
                    )
                } ?: Text("No boss funded this week.", color = QuestColors.Muted)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    OutlinedTextField(
                        value = bossName,
                        onValueChange = { bossName = it.take(40) },
                        label = { Text("Name (optional)") },
                        singleLine = true,
                        modifier = Modifier.weight(1f)
                    )
                    Button(
                        enabled = !vm.working,
                        onClick = { vm.execute("boss/fund", payload("name" to bossName), "World boss funded") }
                    ) { Text("Fund boss") }
                }
            }
        }
        item {
            QuestCard {
                Text("CHEER THE PLAYER", color = QuestColors.Gold, fontWeight = FontWeight.Black)
                Text("One tap and Ellie sends the player a prewritten cheer. The server picks the line — no free text.", color = QuestColors.Muted)
                Button(enabled = vm.state.optJSONObject("player") != null && !vm.working, onClick = { vm.execute("cheer", message = "Cheer sent") }) { Text("Send a cheer") }
            }
        }
        item {
            QuestCard {
                Text("PLAYER INVITATION", color = QuestColors.Gold, fontWeight = FontWeight.Black)
                Button(onClick = { vm.request("invite") { invite = it.string("invite") } }) { Text("Generate invitation") }
                if (invite.isNotEmpty()) Text(invite, fontWeight = FontWeight.Bold, color = QuestColors.Muted)
            }
        }
        item {
            QuestCard {
                Text("ACCOUNT CONTROLS", color = QuestColors.Gold, fontWeight = FontWeight.Black)
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedButton(onClick = {
                        vm.request("admin/status", method = "GET") { result ->
                            adminStatus = result
                            adminLoaded = true
                        }
                    }) { Text("Player status") }
                    OutlinedButton(onClick = {
                        vm.request("admin/users", method = "GET") { result -> adminUsers = result }
                    }) { Text("Accounts") }
                }
                if (adminLoaded) {
                    val player = adminStatus?.optJSONObject("player")
                    if (player != null) {
                        Text("${player.optString("name")} (@${player.optString("username")})", fontWeight = FontWeight.Bold)
                        Text(
                            "Registered ${player.optString("registeredAt").take(10)} · " +
                                "intro ${if (player.optBoolean("onboardingComplete")) "completed" else "not completed"} · " +
                                "${player.optInt("activityCount")} activities · ${player.optInt("evidenceCount")} records",
                            color = QuestColors.Muted,
                            fontSize = 12.sp
                        )
                    } else {
                        Text("No player account has been registered yet.", color = QuestColors.Muted)
                    }
                }
                adminUsers?.optJSONArray("users")?.objects()?.forEach { user ->
                    Text("${user.optString("playerName").ifBlank { user.optString("username") }} · ${user.optString("role")}", color = QuestColors.Muted, fontSize = 12.sp)
                }
            }
        }
        item {
            QuestCard {
                Text("POWERS", color = QuestColors.Gold, fontWeight = FontWeight.Black)
                Text("Timed perks for the player. Every effect is enforced by the server until the power expires.", color = QuestColors.Muted)
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    powerCatalog.forEach { entry ->
                        val kind = entry.string("kind")
                        FilterChip(selected = powerKind == kind, onClick = { powerKind = kind }, label = { Text(entry.string("label"), fontSize = 11.sp) })
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    OutlinedTextField(
                        value = powerHours,
                        onValueChange = { powerHours = it.filter(Char::isDigit).take(3) },
                        label = { Text("Hours") },
                        singleLine = true,
                        modifier = Modifier.width(110.dp)
                    )
                    OutlinedTextField(
                        value = powerNote,
                        onValueChange = { powerNote = it.take(120) },
                        label = { Text("Note (optional)") },
                        singleLine = true,
                        modifier = Modifier.weight(1f)
                    )
                }
                Button(
                    enabled = !vm.working && powerHoursValue != null && powerHoursValue in 1..powerMaxHours,
                    onClick = {
                        vm.execute("powers", payload("kind" to powerKind, "hours" to (powerHoursValue ?: 0), "note" to powerNote), "Power granted")
                    }
                ) { Text("Grant power") }
                vm.state.optJSONObject("powers")?.optJSONArray("active")?.objects()?.forEach { power ->
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text("${power.string("label")} — until ${powerExpiryLabel(power.string("expiresAt"))}", fontSize = 12.sp)
                            if (power.string("note").isNotEmpty()) Text(power.string("note"), color = QuestColors.Muted, fontSize = 11.sp)
                        }
                        TextButton(enabled = !vm.working, onClick = { vm.execute("powers/revoke", payload("id" to power.string("id")), "Power revoked") }) { Text("Revoke") }
                    }
                }
            }
        }
        item {
            QuestCard {
                Text("GEAR GRANTS", color = QuestColors.Gold, fontWeight = FontWeight.Black)
                Text("Unlock a title or portrait frame for the player outside the milestone rules.", color = QuestColors.Muted)
                val gearItems =
                    remember(vm.state) {
                        vm.state
                            .optJSONObject("gear")
                            ?.optJSONArray("items")
                            ?.objects() ?: emptyList()
                    }
                Box {
                    OutlinedButton(onClick = { grantOpen = true }) {
                        Text(gearItems.firstOrNull { it.string("id") == grantItem }?.string("label") ?: "Choose gear")
                    }
                    DropdownMenu(expanded = grantOpen, onDismissRequest = { grantOpen = false }) {
                        gearItems.forEach { gear ->
                            DropdownMenuItem(
                                text = { Text("${gear.string("label")} (${gear.string("kind")})") },
                                onClick = {
                                    grantItem = gear.string("id")
                                    grantOpen = false
                                }
                            )
                        }
                    }
                }
                Button(enabled = !vm.working && grantItem.isNotEmpty(), onClick = { vm.execute("gear/grant", payload("item" to grantItem), "Gear granted") }) { Text("Grant gear") }
            }
        }
        item {
            QuestCard {
                Text("ELLIE EVENTS", color = QuestColors.Gold, fontWeight = FontWeight.Black)
                Text("Server-owned windows every client renders. Effects: casino multiplier, daily-quest bonus XP and one cosmetic unlock.", color = QuestColors.Muted)
                vm.state.optJSONObject("christmas")?.takeIf { it.optBoolean("active") }?.let { status ->
                    Text(
                        "Christmas Mode is active — clients show the seasonal theme and the daily cracker. " + status.optString("greeting").ifBlank { "Merry Christmas, Tay!" },
                        color = QuestColors.ChristmasFrost,
                        fontSize = 12.sp
                    )
                }
                vm.state.optJSONObject("event")?.let { event ->
                    Text(
                        "Active: ${event.string("name")} — ends ${powerExpiryLabel(event.string("endsAt"))}",
                        fontWeight = FontWeight.SemiBold
                    )
                    Text(
                        eventEffectText(event),
                        color = QuestColors.Muted,
                        fontSize = 12.sp
                    )
                    TextButton(enabled = !vm.working, onClick = { vm.execute("events/end", payload("id" to event.string("id")), "Event ended") }) { Text("End event now") }
                } ?: Text("No event is running.", color = QuestColors.Muted)
                val upcoming =
                    remember(vm.state) {
                        vm.state
                            .optJSONArray("upcomingEvents")
                            ?.objects() ?: emptyList()
                    }
                upcoming.forEach { scheduled ->
                    Text(
                        "Scheduled: ${scheduled.string("name")} — ${powerExpiryLabel(scheduled.string("startsAt"))} → ${powerExpiryLabel(scheduled.string("endsAt"))}",
                        color = QuestColors.Muted,
                        fontSize = 12.sp
                    )
                    Text(eventEffectText(scheduled), color = QuestColors.Muted, fontSize = 11.sp)
                    TextButton(enabled = !vm.working, onClick = { vm.execute("events/end", payload("id" to scheduled.string("id")), "Scheduled event cancelled") }) { Text("Cancel scheduled event") }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    OutlinedTextField(
                        value = eventName,
                        onValueChange = { eventName = it.take(60) },
                        label = { Text("Name") },
                        singleLine = true,
                        modifier = Modifier.weight(1f)
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    OutlinedTextField(value = eventStartHours, onValueChange = { eventStartHours = it.filter(Char::isDigit).take(3) }, label = { Text("Starts in h") }, singleLine = true, modifier = Modifier.weight(1f))
                    OutlinedTextField(value = eventDurationHours, onValueChange = { eventDurationHours = it.filter(Char::isDigit).take(4) }, label = { Text("Duration h") }, singleLine = true, modifier = Modifier.weight(1f))
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    OutlinedTextField(value = eventMult, onValueChange = { eventMult = it.filter(Char::isDigit).take(1) }, label = { Text("Casino ×") }, singleLine = true, modifier = Modifier.weight(1f))
                    OutlinedTextField(value = eventBonus, onValueChange = { eventBonus = it.filter(Char::isDigit).take(3) }, label = { Text("Quest +XP") }, singleLine = true, modifier = Modifier.weight(1f))
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    OutlinedTextField(value = eventVaultMult, onValueChange = { eventVaultMult = it.filter(Char::isDigit).take(1) }, label = { Text("Vault ×") }, singleLine = true, modifier = Modifier.weight(1f))
                    OutlinedTextField(value = eventJackpotFloor, onValueChange = { eventJackpotFloor = it.filter(Char::isDigit).take(5) }, label = { Text("Jackpot floor") }, singleLine = true, modifier = Modifier.weight(1f))
                }
                val machines =
                    remember(vm.state) {
                        vm.state
                            .optJSONObject("casino")
                            ?.optJSONArray("machines")
                            ?.objects()
                            ?: vm.state
                                .optJSONArray("casinoMachines")
                                ?.objects()
                            ?: emptyList()
                    }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.weight(1f)) {
                        OutlinedButton(onClick = { eventSpotlightOpen = true }) {
                            Text(machines.firstOrNull { it.string("id") == eventSpotlight }?.string("name") ?: "Spotlight (optional)")
                        }
                        DropdownMenu(expanded = eventSpotlightOpen, onDismissRequest = { eventSpotlightOpen = false }) {
                            DropdownMenuItem(text = { Text("None") }, onClick = {
                                eventSpotlight = ""
                                eventSpotlightOpen = false
                            })
                            machines.forEach { machine ->
                                DropdownMenuItem(
                                    text = { Text(machine.string("name")) },
                                    onClick = {
                                        eventSpotlight = machine.string("id")
                                        eventSpotlightOpen = false
                                    }
                                )
                            }
                        }
                    }
                    OutlinedTextField(value = eventSpotlightXp, onValueChange = { eventSpotlightXp = it.filter(Char::isDigit).take(3) }, label = { Text("Spot +XP") }, singleLine = true, modifier = Modifier.weight(1f))
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    OutlinedTextField(value = eventCacheMult, onValueChange = { eventCacheMult = it.filter(Char::isDigit).take(1) }, label = { Text("Cache ×") }, singleLine = true, modifier = Modifier.weight(1f))
                }
                val gearItems =
                    remember(vm.state) {
                        vm.state
                            .optJSONObject("gear")
                            ?.optJSONArray("items")
                            ?.objects() ?: emptyList()
                    }
                Box {
                    OutlinedButton(onClick = { eventCosmeticOpen = true }) {
                        Text(gearItems.firstOrNull { it.string("id") == eventCosmetic }?.let { "${it.string("kind")}: ${it.string("label")}" } ?: "Cosmetic (optional)")
                    }
                    DropdownMenu(expanded = eventCosmeticOpen, onDismissRequest = { eventCosmeticOpen = false }) {
                        DropdownMenuItem(text = { Text("None") }, onClick = {
                            eventCosmetic = ""
                            eventCosmeticOpen = false
                        })
                        gearItems.forEach { gear ->
                            DropdownMenuItem(
                                text = { Text("${gear.string("kind")}: ${gear.string("label")}") },
                                onClick = {
                                    eventCosmetic = gear.string("id")
                                    eventCosmeticOpen = false
                                }
                            )
                        }
                    }
                }
                Button(
                    enabled =
                        !vm.working && eventName.isNotBlank() &&
                            (eventStartHours.toIntOrNull() ?: -1) >= 0 && (eventDurationHours.toIntOrNull() ?: 0) in 1..336 &&
                            (eventMult.toIntOrNull() ?: 0) in 1..5 && (eventBonus.toIntOrNull() ?: -1) in 0..100 &&
                            (eventVaultMult.toIntOrNull() ?: 0) in 1..3 && (eventJackpotFloor.toIntOrNull() ?: -1) in 0..10000 &&
                            (eventSpotlightXp.toIntOrNull() ?: -1) in 0..100 && (eventSpotlightXp.toIntOrNull() == 0 || eventSpotlight.isNotEmpty()) &&
                            (eventCacheMult.toIntOrNull() ?: 0) in 1..4,
                    onClick = {
                        val start =
                            java.time.Instant
                                .now()
                                .plusSeconds((eventStartHours.toIntOrNull() ?: 0) * 3600L)
                        val end = start.plusSeconds((eventDurationHours.toIntOrNull() ?: 1) * 3600L)
                        vm.execute(
                            "events",
                            payload(
                                "name" to eventName,
                                "starts_at" to start.toString(),
                                "ends_at" to end.toString(),
                                "casino_mult" to (eventMult.toIntOrNull() ?: 1),
                                "quest_bonus" to (eventBonus.toIntOrNull() ?: 0),
                                "cosmetic" to eventCosmetic,
                                "vault_mult" to (eventVaultMult.toIntOrNull() ?: 1),
                                "jackpot_floor" to (eventJackpotFloor.toIntOrNull() ?: 0),
                                "spotlight_machine" to eventSpotlight,
                                "spotlight_xp" to (eventSpotlightXp.toIntOrNull() ?: 0),
                                "cache_mult" to (eventCacheMult.toIntOrNull() ?: 1)
                            ),
                            "Event opened"
                        )
                    }
                ) { Text("Open event") }
            }
        }
        item {
            QuestCard {
                Text("DAILY BATTLE BOARD", color = QuestColors.Gold, fontWeight = FontWeight.Black)
                val board = remember(vm.state) { vm.state.optJSONArray("dailyBattleBoard").objects() }
                if (board.isEmpty()) {
                    Text("No daily battles scored yet this week.", color = QuestColors.Muted)
                } else {
                    board.forEach { row ->
                        Text(
                            "${row.string("day")} · ${row.string("player")} — ${row.int("score")}/${row.int("total")} · +${row.int("xp")} XP",
                            fontSize = 12.sp,
                            color = QuestColors.Muted
                        )
                    }
                }
            }
        }
        item {
            QuestCard {
                Text("PROOF PORTFOLIO", color = QuestColors.Gold, fontWeight = FontWeight.Black)
                val proofCourses =
                    vm.state
                        .optJSONObject("proof")
                        ?.optJSONArray("courses")
                        ?.objects()
                        .orEmpty()
                if (proofCourses.isEmpty()) {
                    Text("No evidence-verified courses yet. Accepted evidence appears here traced to its stored artifact and audit.", color = QuestColors.Muted)
                } else {
                    Text(
                        "${proofCourses.size} verified courses · ${vm.state.optJSONObject("proof")?.optInt("totalXp") ?: 0} XP traced to stored artifacts.",
                        color = QuestColors.Muted,
                        fontSize = 12.sp
                    )
                    proofCourses.forEach { course ->
                        Column(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                            Text("${course.string("name")} · ${course.optInt("xp")} XP", fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                            Text(
                                buildList {
                                    course.optString("grade").takeIf { it.isNotEmpty() }?.let { add("grade $it") }
                                    if (!course.isNull("verdict")) course.optString("verdict").takeIf { it.isNotEmpty() }?.let { add(it) }
                                    course.optJSONArray("flags")?.let { flags ->
                                        val names = (0 until flags.length()).map { flags.optString(it) }
                                        if (names.isNotEmpty()) add(names.joinToString(", "))
                                    }
                                }.joinToString(" · "),
                                color = QuestColors.Muted,
                                fontSize = 11.sp
                            )
                            Text(
                                listOfNotNull(
                                    course.optString("state").takeIf { it.isNotEmpty() },
                                    course.optString("filename").takeIf { it.isNotEmpty() },
                                    course.optString("sha256").takeIf { it.length >= 12 }?.let { it.take(12) + "…" },
                                    if (course.isNull("confidence")) null else "confidence ${course.optInt("confidence")}"
                                ).joinToString(" · "),
                                color = QuestColors.Muted,
                                fontSize = 10.sp
                            )
                        }
                    }
                }
            }
        }
        item {
            QuestCard {
                Text("SYSTEM OPS", color = QuestColors.Gold, fontWeight = FontWeight.Black)
                Text("Read-only operations view: request counters, latency and the activation funnel. Counts only.", color = QuestColors.Muted)
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedButton(onClick = { vm.request("ops/metrics", method = "GET") { opsMetrics = it } }) { Text("Metrics") }
                    OutlinedButton(onClick = { vm.request("ops/errors", method = "GET") { opsErrors = it } }) { Text("Errors") }
                    OutlinedButton(onClick = { vm.request("ops/funnel", method = "GET") { opsFunnel = it } }) { Text("Funnel") }
                }
                opsMetrics?.optJSONObject("requests")?.let { requests ->
                    Text(
                        "${requests.optInt("lifetimeTotal")} requests lifetime · ${requests.optInt("lastMinute")} last minute · ${requests.optInt("errorsLastMinute")} errors",
                        color = QuestColors.Muted,
                        fontSize = 12.sp
                    )
                }
                opsMetrics?.optJSONObject("latency")?.let { latency ->
                    Text(
                        "Latency p50 ${latency.optDouble("p50", 0.0)}ms · p95 ${latency.optDouble("p95", 0.0)}ms · p99 ${latency.optDouble("p99", 0.0)}ms",
                        color = QuestColors.Muted,
                        fontSize = 12.sp
                    )
                }
                opsMetrics?.optInt("uptimeSec")?.takeIf { it > 0 }?.let { uptime ->
                    Text("Uptime ${uptime / 3600}h ${(uptime % 3600) / 60}m", color = QuestColors.Muted, fontSize = 12.sp)
                }
                opsFunnel?.optJSONArray("steps")?.objects()?.forEach { step ->
                    Text("${step.optString("label")} · ${step.optInt("count")}", color = QuestColors.Muted, fontSize = 12.sp)
                }
                opsFunnel?.optInt("weeklyActive")?.let { active ->
                    Text("$active accounts active this week", color = QuestColors.Muted, fontSize = 12.sp)
                }
                opsErrors?.let { errors ->
                    Text("RECENT ERRORS", color = QuestColors.Gold, fontWeight = FontWeight.Bold)
                    errors.optJSONArray("errors")?.objects()?.take(5)?.forEach { entry ->
                        Text(
                            "${entry.optInt("status")} ${entry.optString("method")} ${entry.optString("path")} — ${entry.optString("message")}",
                            color = QuestColors.Muted,
                            fontSize = 11.sp,
                            maxLines = 2
                        )
                    }
                }
            }
        }
        item { Text("EVIDENCE QUEUE (REQUIRES MANUAL INSPECTION)", color = QuestColors.Gold, fontWeight = FontWeight.Black) }
        if (evidence.isEmpty()) item { Text("Nothing waiting for review.", color = QuestColors.Muted) }
        items(evidence) { item ->
            var viewing by remember(item.string("id")) { mutableStateOf(false) }
            QuestCard {
                Text("${item.string("course_id")} • ${item.string("status")}")
                // The provenance the learner's file produced: a PDF export and a screenshot are
                // different evidence, so the reviewer sees which one arrived (DIP-184).
                Text("Source: ${item.string("source")}", color = QuestColors.Muted)
                Text(if (item.string("filename").isNotEmpty()) "Original file attached" else "No file attached", color = QuestColors.Muted)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(enabled = item.string("filename").isNotEmpty(), onClick = { viewing = true }) { Text("Inspect & decide") }
                    OutlinedButton(onClick = { vm.execute("evidence/review", payload("id" to item.string("id"), "decision" to "reject"), "Evidence rejected") }) { Text("Reject") }
                }
            }
            if (viewing) EvidenceReviewDialog(vm, item) { viewing = false }
        }
        item { Text("MILESTONE PRIZES", color = QuestColors.Gold, fontWeight = FontWeight.Black) }
        if (milestones.isEmpty()) item { Text("No milestone prizes configured on this server.", color = QuestColors.Muted) }
        items(milestones) { item ->
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text("${item.string("name")} • $${"%.2f".format(item.int("cents") / 100.0)}", modifier = Modifier.weight(1f), fontSize = 13.sp)
                TextButton(onClick = { vm.execute("milestone", payload("id" to item.string("id")), "Milestone recorded") }) { Text("Award") }
            }
        }
        item { Text("PENDING CLAIMS", color = QuestColors.Gold, fontWeight = FontWeight.Black) }
        if (claims.isEmpty()) item { Text("No rewards waiting to be fulfilled.", color = QuestColors.Muted) }
        items(claims) { claim ->
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(rewardClaimLabel(claim, vm.state.optJSONArray("rewards"), vm.state.optJSONArray("milestones")))
                    (claim.opt("birthday_wish") as? String)?.let { Text(it, color = QuestColors.Gold) }
                }
                TextButton(onClick = { vm.execute("fulfill", payload("id" to claim.string("id")), "Reward fulfilled") }) { Text("Fulfill") }
            }
        }
    }
}

// DIP-183: the review step the Android queue used to hand to the web. The server's own copy of
// the file is fetched for this dialog only, an image is drawn here, and a PDF is handed to the
// device's viewer through a cache-backed content URI. Accept is offered only once the file has
// arrived, so the decision follows an actual look at it.
@Composable
private fun EvidenceReviewDialog(
    vm: QuestViewModel,
    item: JSONObject,
    onClose: () -> Unit
) {
    val context = LocalContext.current
    val uriHandler = LocalUriHandler.current
    val id = item.string("id")
    var mime by remember { mutableStateOf("") }
    var bytes by remember { mutableStateOf<ByteArray?>(null) }
    var failure by remember { mutableStateOf("") }
    var confirming by remember { mutableStateOf(false) }
    var pdfNote by remember { mutableStateOf("") }
    var preview by remember { mutableStateOf<android.graphics.Bitmap?>(null) }
    // Nothing this dialog wrote survives it: the cache copy of a school record is private and
    // only exists for the length of the inspection (DIP-183).
    DisposableEffect(Unit) {
        onDispose { File(context.cacheDir, "evidence").deleteRecursively() }
    }
    LaunchedEffect(id) {
        vm.loadEvidenceFile(id) { result ->
            result
                .onSuccess { (type, data) ->
                    mime = type
                    bytes = data
                }.onFailure { failure = it.message ?: "Could not open that file" }
        }
    }
    LaunchedEffect(bytes) {
        val data = bytes ?: return@LaunchedEffect
        if (!mime.startsWith("image/")) return@LaunchedEffect
        // A 5 MB upload can still be a 20000 px image; decode bounds first and downsample so the
        // reviewer cannot be handed an out-of-memory crash by opening a file.
        preview = withContext(Dispatchers.Default) { decodeBounded(data) }
    }
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text("${item.string("course_id")} evidence") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("${item.string("status")} • ${item.string("source")}", color = QuestColors.Muted)
                val loaded = bytes
                when {
                    failure.isNotEmpty() -> {
                        Text(failure, color = QuestColors.ErrorRose)
                    }

                    loaded == null -> {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
                            Spacer(Modifier.width(10.dp))
                            Text("Fetching the original file…", color = QuestColors.Muted)
                        }
                    }

                    mime.startsWith("image/") -> {
                        if (preview != null) {
                            val bitmap = preview!!
                            Image(
                                bitmap.asImageBitmap(),
                                contentDescription = "Evidence for ${item.string("course_id")}",
                                contentScale = ContentScale.Fit,
                                modifier = Modifier.fillMaxWidth().heightIn(max = 320.dp)
                            )
                        } else {
                            Text("The image could not be decoded.", color = QuestColors.ErrorRose)
                        }
                    }

                    else -> {
                        Text("PDF evidence opens in your device's viewer. Read it, then come back to accept or reject.", color = QuestColors.Muted)
                        Button(onClick = { pdfNote = openPdf(context, id, loaded) }) { Text("Open PDF") }
                        if (pdfNote.isNotEmpty()) Text(pdfNote, color = QuestColors.Muted, fontSize = 12.sp)
                    }
                }
                TextButton(onClick = { uriHandler.openUri(vm.api.baseUrl.trimEnd('/') + "/?web=1#evidence-" + id) }) { Text("Open the web row") }
            }
        },
        confirmButton = {
            TextButton(enabled = bytes != null, onClick = { confirming = true }) { Text("Accept") }
        },
        dismissButton = {
            TextButton(onClick = {
                vm.execute("evidence/review", payload("id" to id, "decision" to "reject"), "Evidence rejected")
                onClose()
            }) { Text("Reject") }
        }
    )
    if (confirming) {
        AlertDialog(
            onDismissRequest = { confirming = false },
            title = { Text("Accept this evidence?") },
            text = { Text("This records ${item.string("course_id")} as reviewed from the original you just inspected and awards its credit. It cannot be undone.") },
            confirmButton = {
                TextButton(onClick = {
                    vm.execute("evidence/review", payload("id" to id, "decision" to "accept"), "Evidence accepted")
                    confirming = false
                    onClose()
                }) { Text("Accept after inspection") }
            },
            dismissButton = { TextButton(onClick = { confirming = false }) { Text("Cancel") } }
        )
    }
}

internal fun decodeBounded(
    bytes: ByteArray,
    maxPx: Int = 1080
): android.graphics.Bitmap? {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
    var sample = 1
    while (bounds.outWidth / sample > maxPx || bounds.outHeight / sample > maxPx) sample *= 2
    val options = BitmapFactory.Options().apply { inSampleSize = sample }
    return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
}

// Android has no PDF renderer, so the inspected copy is written to the app cache and handed to
// whichever viewer the device has; the grant is per-URI and read-only.
private fun openPdf(
    context: android.content.Context,
    id: String,
    bytes: ByteArray
): String = openProofFile(context, "$id.pdf", "application/pdf", bytes).note

internal data class ProofOpenResult(
    val opened: Boolean,
    val note: String
)

// The schedule proof uses the same cache-backed hand-off, with the real content type and a
// snapshot-scoped name so two inspections cannot collide.
internal fun openProofFile(
    context: android.content.Context,
    fileName: String,
    mime: String,
    bytes: ByteArray
): ProofOpenResult {
    val dir = File(context.cacheDir, "evidence").apply { mkdirs() }
    val file = File(dir, fileName)
    file.writeBytes(bytes)
    val uri =
        androidx.core.content.FileProvider
            .getUriForFile(context, "${context.packageName}.evidence", file)
    val intent =
        Intent(Intent.ACTION_VIEW)
            .setDataAndType(uri, mime)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    return runCatching { context.startActivity(intent) }
        .fold(
            { ProofOpenResult(opened = true, note = "Opened in your device's viewer.") },
            { ProofOpenResult(opened = false, note = "No viewer answered. Try the web row instead.") }
        )
}

// The Game Master's read of a pasted schedule's proof attachment. Images draw here; a PDF is
// handed to the device viewer. The verify/flag decision stays on the Records card.
@Composable
internal fun ScheduleProofDialog(
    vm: QuestViewModel,
    snapshotId: String,
    onLoaded: () -> Unit = {},
    onClose: () -> Unit
) {
    val context = LocalContext.current
    var mime by remember { mutableStateOf("") }
    var bytes by remember { mutableStateOf<ByteArray?>(null) }
    var failure by remember { mutableStateOf("") }
    var note by remember { mutableStateOf("") }
    var preview by remember { mutableStateOf<android.graphics.Bitmap?>(null) }
    DisposableEffect(Unit) {
        onDispose { File(context.cacheDir, "evidence").deleteRecursively() }
    }
    LaunchedEffect(snapshotId) {
        vm.loadScheduleFile(snapshotId) { result ->
            result
                .onSuccess { (type, data) ->
                    mime = type
                    bytes = data
                }.onFailure { failure = it.message ?: "Could not open that file" }
        }
    }
    LaunchedEffect(bytes) {
        val data = bytes ?: return@LaunchedEffect
        if (!mime.startsWith("image/")) return@LaunchedEffect
        preview = withContext(Dispatchers.Default) { decodeBounded(data) }
        // Inspection counts only once the image actually decoded and is on screen.
        if (preview != null) onLoaded()
    }
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text("Schedule proof") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                when {
                    failure.isNotEmpty() -> {
                        Text(failure, color = QuestColors.ErrorRose)
                    }

                    bytes == null -> {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
                            Spacer(Modifier.width(10.dp))
                            Text("Fetching the proof file…", color = QuestColors.Muted)
                        }
                    }

                    mime.startsWith("image/") -> {
                        if (preview != null) {
                            Image(
                                preview!!.asImageBitmap(),
                                contentDescription = "Schedule proof",
                                contentScale = ContentScale.Fit,
                                modifier = Modifier.fillMaxWidth().heightIn(max = 320.dp)
                            )
                        } else {
                            Text("The image could not be decoded.", color = QuestColors.ErrorRose)
                        }
                    }

                    else -> {
                        Text("This proof opens in your device's viewer. Read it, then verify or flag the snapshot.", color = QuestColors.Muted)
                        Button(onClick = {
                            val ext =
                                when {
                                    mime == "application/pdf" -> "pdf"
                                    mime == "image/png" -> "png"
                                    else -> "jpg"
                                }
                            val result = openProofFile(context, "schedule-proof-$snapshotId.$ext", mime, bytes!!)
                            note = result.note
                            // A PDF counts as inspected only once a viewer actually accepted it.
                            if (result.opened) onLoaded()
                        }) { Text("Open proof") }
                        if (note.isNotEmpty()) Text(note, color = QuestColors.Muted, fontSize = 12.sp)
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = onClose) { Text("Done") } }
    )
}
