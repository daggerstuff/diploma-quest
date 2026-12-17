package com.diplomaquest.nativeapp

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.diplomaquest.nativeapp.ui.theme.Header
import com.diplomaquest.nativeapp.ui.theme.PixelFontFamily
import com.diplomaquest.nativeapp.ui.theme.QuestCard
import com.diplomaquest.nativeapp.ui.theme.QuestColors
import kotlinx.coroutines.delay

// The Android half of coursework drafts (DIP-53). The draft is the player's own work: it
// never implies a submission, a grade or USCI state, and the revision the server returns is
// what decides whether this device may write over what it last saw.

data class DraftEdit(
    val id: String,
    val assignmentRef: String,
    val title: String,
    val body: String,
    val revision: Int,
    val dirty: Boolean
)

data class DraftConflict(
    val revision: Int,
    val body: String
)

@Composable
internal fun CourseworkScreen(
    vm: QuestViewModel,
    onBack: () -> Unit
) {
    LaunchedEffect(Unit) { if (!vm.draftsLoaded) vm.loadDrafts() }
    val edit = vm.draftEdit
    Column(Modifier.fillMaxSize().padding(16.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            TextButton(onClick = {
                vm.closeDraft()
                onBack()
            }) { Text("← Quests", color = QuestColors.Gold) }
            Spacer(Modifier.weight(1f))
            if (edit != null) Text("REVISION ${edit.revision}", fontFamily = PixelFontFamily, fontSize = 8.sp, color = QuestColors.Muted)
        }
        Spacer(Modifier.height(8.dp))
        if (edit == null) DraftList(vm) else DraftEditor(vm, edit)
    }
}

@Composable
private fun DraftList(vm: QuestViewModel) {
    var newRef by remember { mutableStateOf("") }
    var newTitle by remember { mutableStateOf("") }
    var creating by remember { mutableStateOf(false) }
    val drafts = (0 until vm.drafts.length()).mapNotNull { vm.drafts.optJSONObject(it) }
    LazyColumn(Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item { Header("COURSEWORK", "Your own work, saved on every device.") }
        item { CourseworkConsentCard(vm) }
        item {
            QuestCard {
                Text("A draft is work-in-progress. Nothing here is submitted to USCI, and no grade or credit comes from it.", color = QuestColors.Muted, fontSize = 13.sp)
                if (creating) {
                    OutlinedTextField(newRef, { newRef = it }, label = { Text("Assignment reference") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(newTitle, { newTitle = it }, label = { Text("Title") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(onClick = {
                            vm.startDraft(newRef, newTitle)
                            creating = false
                        }) { Text("Start draft") }
                        TextButton(onClick = { creating = false }) { Text("Cancel") }
                    }
                } else {
                    Button(onClick = { creating = true }) { Text("Start a new draft") }
                }
            }
        }
        if (vm.draftsError.isNotEmpty()) {
            // A failed load used to leave "Loading your drafts…" up forever, which reads as an
            // empty account instead of a request that did not answer (DIP-185).
            item {
                QuestCard {
                    Text("Could not load your drafts.", color = QuestColors.ErrorRose, fontWeight = FontWeight.Bold)
                    Text(vm.draftsError, color = QuestColors.Muted, fontSize = 12.sp)
                    Button(onClick = vm::loadDrafts) { Text("Retry") }
                }
            }
        } else if (!vm.draftsLoaded) {
            item { Text("Loading your drafts…", color = QuestColors.Muted) }
        } else if (drafts.isEmpty()) {
            item { Text("No drafts yet.", color = QuestColors.Muted) }
        }
        items(drafts, key = { it.optString("id") }) { draft ->
            QuestCard {
                Text(draft.optString("title").ifBlank { draft.optString("assignment_ref") }, color = QuestColors.CreamTitle, fontWeight = FontWeight.Bold)
                Text("${draft.optString("assignment_ref")} · r${draft.optInt("revision")}", color = QuestColors.Muted, fontSize = 12.sp)
                Text(draft.optString("excerpt").ifBlank { "Empty draft" }, color = QuestColors.Cream, fontSize = 13.sp)
                Button(onClick = { vm.openDraft(draft.optString("id")) }) { Text("Open") }
            }
        }
    }
}

@Composable
private fun CourseworkConsentCard(vm: QuestViewModel) {
    // An empty row means this server predates the gate (or the player is not a
    // learner), in which case the drafts route cannot refuse a save either.
    val consent = vm.courseworkConsent ?: return
    QuestCard {
        Text(consent.optString("label").ifBlank { "Coursework drafts" }, color = QuestColors.CreamTitle, fontWeight = FontWeight.Bold)
        Text(consent.optString("detail"), color = QuestColors.Cream, fontSize = 13.sp)
        if (vm.courseworkConsentGranted) {
            TextButton(onClick = { vm.setCourseworkConsent(false) }, enabled = !vm.consentBusy) {
                Text("Withdraw consent", color = QuestColors.ErrorRose)
            }
        } else {
            Text("Saving a draft needs this consent. Drafts you already have stay open to read and discard.", color = QuestColors.Muted, fontSize = 13.sp)
            Button(onClick = { vm.setCourseworkConsent(true) }, enabled = !vm.consentBusy) {
                Text("Grant coursework consent")
            }
        }
    }
}

@Composable
private fun DraftEditor(
    vm: QuestViewModel,
    edit: DraftEdit
) {
    // Autosave: typing alone persists, one and a bit seconds after the last keystroke.
    LaunchedEffect(edit.body, edit.title) {
        if (!edit.dirty) return@LaunchedEffect
        delay(1200)
        vm.saveDraft()
    }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(edit.assignmentRef, color = QuestColors.Muted, fontSize = 12.sp)
        OutlinedTextField(edit.title, vm::updateDraftTitle, label = { Text("Title") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        OutlinedTextField(
            edit.body,
            vm::updateDraftBody,
            label = { Text("Draft") },
            modifier = Modifier.fillMaxWidth().height(260.dp)
        )
        vm.draftConflict?.let { conflict ->
            QuestCard {
                Text("This draft changed on another device.", color = QuestColors.Gold, fontWeight = FontWeight.Bold)
                Text("The server holds revision ${conflict.revision}. Loading it replaces what is here; keeping yours writes over it.", color = QuestColors.Muted, fontSize = 13.sp)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(onClick = vm::resolveDraftTakeTheirs) { Text("Load r${conflict.revision}") }
                    Button(onClick = vm::resolveDraftKeepMine) { Text("Keep mine") }
                }
            }
        }
        // The consent gate refused a save: show the server's own words and the one-tap
        // grant. The text above is left exactly as written - granting re-saves it.
        if (vm.draftConsentBlocked) {
            QuestCard {
                Text(vm.draftConsentMessage.ifBlank { "Saving a draft needs coursework consent" }, color = QuestColors.Gold, fontWeight = FontWeight.Bold)
                Text("Your text stays in this editor. Granting saves it as it is.", color = QuestColors.Muted, fontSize = 13.sp)
                Button(onClick = { vm.setCourseworkConsent(true) }, enabled = !vm.consentBusy) {
                    Text("Grant coursework consent")
                }
            }
        }
        Text(vm.draftStatus, color = if (vm.draftStatus.startsWith("Not saved")) QuestColors.Gold else QuestColors.Muted, fontSize = 12.sp)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(onClick = { vm.saveDraft() }) { Text("Save now") }
            TextButton(onClick = vm::discardDraft) { Text("Discard", color = QuestColors.ErrorRose) }
        }
        Text("Local draft only. USCI remains the authority for submissions and grades.", color = QuestColors.Muted, fontSize = 12.sp)
    }
}
