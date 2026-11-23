package com.diplomaquest.nativeapp

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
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

@Composable internal fun Configure(
    vm: QuestViewModel,
    enableUpdates: () -> Unit
) {
    var url by remember { mutableStateOf(vm.api.baseUrl) }
    LazyColumn(Modifier.fillMaxSize().padding(20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        item { Header("CONNECT TO QUEST SERVER", "Enter the HTTPS address for your shared web + iOS + Android server.") }
        item { OutlinedTextField(url, { url = it }, label = { Text("HTTPS origin") }, singleLine = true, modifier = Modifier.fillMaxWidth(), placeholder = { Text("https://quest.example.com") }) }
        item { Button(enabled = !vm.working, onClick = { vm.changeServer(url) }, modifier = Modifier.fillMaxWidth()) { Text("Connect securely") } }
        if (vm.configured) item { Text("Tap the back arrow in the top bar, or your device back button, to return to your quest.", color = QuestColors.Muted) }
        item { Text("Update checks run automatically. Allow notifications to receive background alerts.", color = QuestColors.Muted) }
        item { TextButton(onClick = enableUpdates) { Text("Notification settings") } }
        item { Text("Android intentionally rejects plain HTTP, including emulator traffic. USCI credentials are never entered here.", color = QuestColors.Muted) }
    }
}

@Composable internal fun Login(vm: QuestViewModel) {
    var username by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var invite by remember { mutableStateOf("") }
    var nickname by remember { mutableStateOf("") }
    var register by remember { mutableStateOf(false) }
    Column(
        Modifier
            .fillMaxSize()
            .imePadding()
            .verticalScroll(rememberScrollState())
            .padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Header(if (vm.initialized) "ENTER THE GUILD" else "CREATE GAME MASTER", "Your progress and rewards live on the shared server.")
        OutlinedTextField(username, { username = it }, label = { Text("Username") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
        OutlinedTextField(
            password,
            { password = it },
            label = { Text("Password (12+ characters)") },
            modifier = Modifier.fillMaxWidth(),
            singleLine = true,
            visualTransformation =
                androidx.compose.ui.text.input
                    .PasswordVisualTransformation()
        )
        if (register && vm.initialized) {
            OutlinedTextField(nickname, { nickname = it }, label = { Text("Player nickname") }, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(invite, { invite = it }, label = { Text("Invitation code") }, modifier = Modifier.fillMaxWidth())
        }
        Button(onClick = {
            val path =
                if (!vm.initialized) {
                    "setup"
                } else if (register) {
                    "register"
                } else {
                    "login"
                }
            vm.execute(path, payload("username" to username, "password" to password, "name" to nickname, "invite" to invite), "Signed in")
        }, modifier = Modifier.fillMaxWidth()) {
            Text(
                if (!vm.initialized) {
                    "Create Game Master"
                } else if (register) {
                    "Join game"
                } else {
                    "Sign in"
                }
            )
        }
        if (vm.initialized) TextButton(onClick = { register = !register }) { Text(if (register) "Already have an account? Sign in" else "Have an invitation? Register") }
    }
}
