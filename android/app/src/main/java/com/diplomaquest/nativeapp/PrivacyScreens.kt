package com.diplomaquest.nativeapp

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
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
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.diplomaquest.nativeapp.ui.theme.Header
import com.diplomaquest.nativeapp.ui.theme.QuestCard
import com.diplomaquest.nativeapp.ui.theme.QuestColors
import org.json.JSONObject

internal object PrivacyActions {
    const val CONFIRM_WORD = "DELETE"
    const val EXPORT_FILE = "diploma-quest-export.zip"

    fun confirmationReady(
        password: String,
        typed: String
    ): Boolean = password.isNotEmpty() && typed.trim() == CONFIRM_WORD

    fun deletePayload(password: String): JSONObject = JSONObject().put("confirm", CONFIRM_WORD).put("password", password)

    // Mirrors the server's validPass: 12 UTF-16 units minimum, 256 UTF-8 bytes maximum.
    fun passwordReady(
        current: String,
        next: String,
        confirm: String
    ): Boolean = current.isNotEmpty() && next.length >= 12 && next.toByteArray(Charsets.UTF_8).size <= 256 && next == confirm

    fun passwordPayload(
        current: String,
        next: String
    ): JSONObject = JSONObject().put("current", current).put("new", next)
}

@Composable
internal fun PrivacySettingsScreen(
    vm: QuestViewModel,
    onClose: () -> Unit
) {
    val context = LocalContext.current
    var pendingArchive by remember { mutableStateOf<ByteArray?>(null) }
    var confirmingDelete by remember { mutableStateOf(false) }
    val saver =
        rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/zip")) { uri ->
            val bytes = pendingArchive
            pendingArchive = null
            if (uri != null && bytes != null) {
                runCatching { context.contentResolver.openOutputStream(uri)?.use { it.write(bytes) } }
                    .onSuccess { vm.setNotice("Saved your archive") }
                    .onFailure { vm.setNotice("Could not save the archive: ${it.message ?: "unknown error"}") }
            }
        }
    val rows =
        vm.consent.let { array ->
            (0 until array.length()).mapNotNull { array.optJSONObject(it) }
        }
    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        item { Header("PROFILE & SETTINGS", "Your data, your call.") }
        item {
            QuestCard {
                Text("YOUR DATA", color = QuestColors.Gold, fontWeight = FontWeight.Black)
                Text(
                    "Take a copy of everything this server holds for you, or remove the account for good.",
                    color = QuestColors.Muted
                )
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Button(
                        enabled = !vm.privacyBusy,
                        onClick = {
                            vm.exportData { bytes ->
                                pendingArchive = bytes
                                saver.launch(PrivacyActions.EXPORT_FILE)
                            }
                        }
                    ) { Text("Export my data") }
                    OutlinedButton(enabled = !vm.privacyBusy, onClick = { confirmingDelete = true }) {
                        Text("Delete account")
                    }
                }
            }
        }
        // /api/password is player-only; a Game Master session can never succeed here.
        if (!vm.master) item { PasswordChangeCard(vm) }
        if (!vm.master) item { LoadoutCard(vm) }
        item {
            QuestCard {
                Text("CONSENT", color = QuestColors.Gold, fontWeight = FontWeight.Black)
                Text(
                    "Each choice is stored on the server and applies as soon as you change it. " +
                        "Withdrawing coursework consent never deletes drafts you already wrote.",
                    color = QuestColors.Muted
                )
            }
        }
        items(rows.size) { index -> ConsentRow(vm, rows[index]) }
        item { PolicyCard(vm) }
        item { TwoStepCard(vm) }
        item {
            TextButton(onClick = {
                vm.execute("logout", message = "Signed out")
                onClose()
            }) { Text("Sign out") }
        }
        item { TextButton(onClick = onClose) { Text("Back to the quest") } }
    }
    if (vm.mfaRecoveryCodes.isNotEmpty()) RecoveryCodesDialog(vm)
    if (confirmingDelete) {
        DeleteAccountDialog(
            vm = vm,
            onDismiss = { confirmingDelete = false },
            onDeleted = {
                confirmingDelete = false
                onClose()
            }
        )
    }
}

@Composable
private fun LoadoutCard(vm: QuestViewModel) {
    val gear = vm.state.optJSONObject("gear")
    val items = gear?.optJSONArray("items")?.objects() ?: emptyList()
    val loadout = gear?.optJSONObject("loadout")
    QuestCard {
        Text("LOADOUT", color = QuestColors.Gold, fontWeight = FontWeight.Black)
        Text(
            "Titles and portrait frames earned from milestones, granted by your Game Master, or bought with arcade coins.",
            color = QuestColors.Muted
        )
        Spacer(Modifier.height(8.dp))
        listOf("title" to "TITLES", "frame" to "FRAMES").forEach { (kind, heading) ->
            Text(heading, color = QuestColors.Muted, fontSize = 11.sp, fontWeight = FontWeight.Bold)
            items.filter { it.string("kind") == kind }.forEach { item ->
                val equipped = loadout?.string(kind) == item.string("id")
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(item.string("label"), fontWeight = FontWeight.SemiBold)
                        Text(item.string("desc"), color = QuestColors.Muted, fontSize = 12.sp)
                    }
                    Spacer(Modifier.width(10.dp))
                    if (equipped) {
                        Text("Equipped", color = QuestColors.Mint, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                    } else if (!item.optBoolean("unlocked")) {
                        val price = item.optInt("price")
                        if (price > 0) {
                            val coins = vm.state.optJSONObject("player")?.optInt("arcadeCoins") ?: 0
                            OutlinedButton(
                                enabled = !vm.working && coins >= price,
                                onClick = {
                                    vm.execute(
                                        "gear/buy",
                                        payload("item" to item.string("id")),
                                        "Cosmetic unlocked"
                                    )
                                }
                            ) { Text("Buy · $price") }
                        } else {
                            Text("Locked", color = QuestColors.Muted, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                        }
                    } else {
                        OutlinedButton(
                            enabled = !vm.working,
                            onClick = {
                                vm.execute(
                                    "gear/equip",
                                    payload("kind" to kind, "item" to item.string("id")),
                                    "Loadout updated"
                                )
                            }
                        ) { Text("Equip") }
                    }
                }
            }
        }
    }
}

@Composable
private fun PasswordChangeCard(vm: QuestViewModel) {
    var current by remember { mutableStateOf("") }
    var next by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf("") }
    QuestCard {
        Text("CHANGE PASSWORD", color = QuestColors.Gold, fontWeight = FontWeight.Black)
        Text(
            "If your password is ever at risk, change it here. Every other signed-in device is signed out; this one stays signed in.",
            color = QuestColors.Muted
        )
        OutlinedTextField(
            current,
            { current = it },
            label = { Text("Current password") },
            singleLine = true,
            visualTransformation = PasswordVisualTransformation(),
            modifier = Modifier.fillMaxWidth()
        )
        OutlinedTextField(
            next,
            { next = it },
            label = { Text("New password") },
            singleLine = true,
            visualTransformation = PasswordVisualTransformation(),
            modifier = Modifier.fillMaxWidth()
        )
        OutlinedTextField(
            confirm,
            { confirm = it },
            label = { Text("Confirm new password") },
            singleLine = true,
            visualTransformation = PasswordVisualTransformation(),
            modifier = Modifier.fillMaxWidth()
        )
        Button(
            enabled = !vm.privacyBusy && !vm.working && PrivacyActions.passwordReady(current, next, confirm),
            onClick = {
                // Clear only after the server accepts; a refused change keeps the typed values.
                vm.request("password", PrivacyActions.passwordPayload(current, next)) {
                    current = ""
                    next = ""
                    confirm = ""
                    vm.setNotice("Password changed. Your other devices were signed out.")
                }
            }
        ) { Text("Change password") }
    }
}

@Composable
private fun ConsentRow(
    vm: QuestViewModel,
    row: JSONObject
) {
    val granted = row.optBoolean("granted")
    val enabled = !vm.consentBusy && !vm.working
    QuestCard {
        // The whole row is the switch: TalkBack announces the category with its state
        // instead of a bare "Off. Switch" next to a separate label (DIP-201).
        Row(
            verticalAlignment = Alignment.CenterVertically,
            modifier =
                Modifier
                    .fillMaxWidth()
                    .toggleable(value = granted, enabled = enabled, role = Role.Switch, onValueChange = { vm.setConsent(row.optString("key"), it) })
        ) {
            Column(Modifier.weight(1f)) {
                Text(row.optString("label", row.optString("key")), fontWeight = FontWeight.Bold)
                Text(row.optString("detail"), color = QuestColors.Muted, fontSize = 12.sp)
            }
            Switch(
                checked = granted,
                enabled = enabled,
                onCheckedChange = null
            )
        }
    }
}

// Two-step sign-in (DIP-175). The secret is shown once to type into an authenticator app,
// the recovery codes are shown once after confirmation, and turning it off needs the
// password and a live code; the server signs the other devices out when it is disabled.
@Composable
private fun TwoStepCard(vm: QuestViewModel) {
    val mfa = vm.state.optJSONObject("user")?.optJSONObject("mfa")
    val enabled = mfa?.optBoolean("enabled") == true
    val remaining = mfa?.optInt("recoveryRemaining") ?: 0
    var password by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    val secret = vm.mfaEnrollSecret
    // The just-typed password and code must not carry into the next state, where the same
    // code would turn the factor straight back off.
    LaunchedEffect(enabled, secret) {
        password = ""
        code = ""
    }
    QuestCard {
        Text("TWO-STEP SIGN-IN", color = QuestColors.Gold, fontWeight = FontWeight.Black)
        when {
            secret != null -> {
                Text(
                    "Type this key into your authenticator app, then enter the six-digit code it shows. " +
                        "Nothing changes until the code is confirmed.",
                    color = QuestColors.Muted
                )
                SelectionContainer { Text(secret, color = QuestColors.CreamTitle, fontWeight = FontWeight.Bold) }
                OutlinedTextField(
                    code,
                    { code = it },
                    label = { Text("Code from the app") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Button(
                        enabled = !vm.working && code.isNotBlank(),
                        onClick = { vm.mfaConfirm(code.trim()) }
                    ) { Text("Turn on") }
                    TextButton(enabled = !vm.working, onClick = { vm.cancelMfaEnrollment() }) { Text("Cancel") }
                }
            }

            enabled -> {
                Text(
                    "On. Signing in needs your password and a code from your authenticator app. " +
                        "$remaining recovery code${if (remaining == 1) "" else "s"} left; each one works once.",
                    color = QuestColors.Muted
                )
                OutlinedTextField(
                    password,
                    { password = it },
                    label = { Text("Password") },
                    singleLine = true,
                    visualTransformation = PasswordVisualTransformation(),
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    code,
                    { code = it },
                    label = { Text("Current code") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedButton(
                    enabled = !vm.working && password.isNotEmpty() && code.isNotBlank(),
                    onClick = { vm.execute("mfa/disable", JSONObject().put("password", password).put("code", code.trim()), "Two-step sign-in is off") }
                ) { Text("Turn off two-step sign-in") }
            }

            else -> {
                Text(
                    "Off. A code from an authenticator app, on top of your password, keeps your record safe " +
                        "if the password is ever leaked. You will get ten recovery codes to save.",
                    color = QuestColors.Muted
                )
                OutlinedTextField(
                    password,
                    { password = it },
                    label = { Text("Your password") },
                    singleLine = true,
                    visualTransformation = PasswordVisualTransformation(),
                    modifier = Modifier.fillMaxWidth()
                )
                Button(
                    enabled = !vm.working && password.isNotEmpty(),
                    onClick = { vm.mfaEnroll(password) }
                ) { Text("Set up two-step sign-in") }
            }
        }
    }
}

@Composable
private fun RecoveryCodesDialog(vm: QuestViewModel) {
    val clipboard = LocalClipboardManager.current
    val codes = vm.mfaRecoveryCodes
    AlertDialog(
        containerColor = QuestColors.RoomMid,
        onDismissRequest = { vm.dismissMfaRecoveryCodes() },
        title = { Text("Save your recovery codes") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                Text(
                    "Each code signs you in once if you lose your phone. They are shown only now.",
                    color = QuestColors.Muted
                )
                SelectionContainer { Text(codes.joinToString("\n"), color = QuestColors.CreamTitle) }
            }
        },
        confirmButton = {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                TextButton(onClick = {
                    clipboard.setText(AnnotatedString(codes.joinToString("\n")))
                    vm.setNotice("Recovery codes copied")
                }) { Text("Copy") }
                TextButton(onClick = { vm.dismissMfaRecoveryCodes() }) { Text("Done") }
            }
        }
    )
}

@Composable
private fun PolicyCard(vm: QuestViewModel) {
    val policy = vm.policy
    val accepted = policy?.optBoolean("accepted") == true
    QuestCard {
        Text("POLICY", color = QuestColors.Gold, fontWeight = FontWeight.Black)
        Text(
            "Privacy policy version ${policy?.optInt("version") ?: 1}. " +
                if (accepted) "You accepted this version." else "You have not accepted this version yet.",
            color = QuestColors.Muted
        )
        if (!accepted) {
            Button(enabled = !vm.privacyBusy, onClick = { vm.acceptPolicy() }) {
                Text("Accept the current policy")
            }
        }
    }
}

@Composable
private fun DeleteAccountDialog(
    vm: QuestViewModel,
    onDismiss: () -> Unit,
    onDeleted: () -> Unit
) {
    var password by remember { mutableStateOf("") }
    var typed by remember { mutableStateOf("") }
    AlertDialog(
        containerColor = QuestColors.RoomMid,
        onDismissRequest = onDismiss,
        title = { Text("Delete this account?") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    "This removes your account, your progress, your drafts and your evidence files " +
                        "from this server. It cannot be undone."
                )
                OutlinedTextField(
                    value = password,
                    onValueChange = { password = it },
                    label = { Text("Password") },
                    visualTransformation = PasswordVisualTransformation(),
                    singleLine = true
                )
                OutlinedTextField(
                    value = typed,
                    onValueChange = { typed = it },
                    label = { Text("Type DELETE to confirm") },
                    singleLine = true
                )
            }
        },
        confirmButton = {
            TextButton(
                enabled = PrivacyActions.confirmationReady(password, typed) && !vm.privacyBusy,
                onClick = { vm.deleteAccount(password) { onDeleted() } }
            ) { Text("Delete forever") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } }
    )
}
