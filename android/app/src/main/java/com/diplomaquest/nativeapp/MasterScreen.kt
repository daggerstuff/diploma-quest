package com.diplomaquest.nativeapp

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import kotlinx.coroutines.delay
import org.json.JSONObject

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
                Text("PLAYER INVITATION", color = QuestColors.Gold, fontWeight = FontWeight.Black)
                Button(onClick = { vm.request("invite") { invite = it.string("invite") } }) { Text("Generate invitation") }
                if (invite.isNotEmpty()) Text(invite, fontWeight = FontWeight.Bold, color = QuestColors.Muted)
            }
        }
        item { Text("EVIDENCE QUEUE (REQUIRES MANUAL INSPECTION)", color = QuestColors.Gold, fontWeight = FontWeight.Black) }
        if (evidence.isEmpty()) item { Text("Nothing waiting for review.", color = QuestColors.Muted) }
        items(evidence) { item ->
            QuestCard {
                Text("${item.string("course_id")} • ${item.string("status")}")
                // The provenance the learner's file produced: a PDF export and a screenshot are
                // different evidence, so the reviewer sees which one arrived (DIP-184).
                Text("Source: ${item.string("source")}", color = QuestColors.Muted)
                Text(if (item.string("filename").isNotEmpty()) "Attached file: review on the secured web Game Master portal" else "No file attached", color = QuestColors.Muted)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = { vm.execute("evidence/review", payload("id" to item.string("id"), "decision" to "reject"), "Evidence rejected") }) { Text("Reject") }
                    Text("Accept on web after inspecting source", color = QuestColors.Muted, fontSize = 11.sp, modifier = Modifier.weight(1f))
                }
            }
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
                    Text(if (claim.string("reward_id") == "birthday-wish-2026") "Birthday wish voucher — Tay's choice" else claim.string("reward_id"))
                    (claim.opt("birthday_wish") as? String)?.let { Text(it, color = QuestColors.Gold) }
                }
                TextButton(onClick = { vm.execute("fulfill", payload("id" to claim.string("id")), "Reward fulfilled") }) { Text("Fulfill") }
            }
        }
    }
}
