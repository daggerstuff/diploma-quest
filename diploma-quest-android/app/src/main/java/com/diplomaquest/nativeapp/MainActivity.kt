package com.diplomaquest.nativeapp

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import org.json.JSONObject
import kotlinx.coroutines.delay

private val bg = Color(0xFF11162C)
private val panel = Color(0xFF272043)
private val bright = Color(0xFFA984D8)
private val gold = Color(0xFFFFD46C)
private val muted = Color(0xFFE4D6BC)
private const val XP_PER_LEVEL = 300

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        AppUpdates.schedule(this)
        setContent {
            val vm: QuestViewModel = viewModel()
            MaterialTheme(colorScheme = darkColorScheme(primary = bright, onPrimary = bg, secondary = gold, onSecondary = bg, background = bg, surface = panel)) {
                QuestApp(vm)
            }
        }
    }
}

@Composable private fun QuestApp(vm: QuestViewModel) {
    val context = androidx.compose.ui.platform.LocalContext.current
    val notificationPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { }
    LaunchedEffect(vm.authenticated, vm.state.optBoolean("onboardingComplete")) {
        if (vm.authenticated && vm.state.optBoolean("onboardingComplete") && android.os.Build.VERSION.SDK_INT >= 33) {
            val prefs = context.getSharedPreferences("dq_updates", 0)
            if (!prefs.getBoolean("notification_prompted", false) && context.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                prefs.edit().putBoolean("notification_prompted", true).apply()
                notificationPermission.launch(android.Manifest.permission.POST_NOTIFICATIONS)
            }
        }
    }
    LaunchedEffect(vm) { while (true) { vm.checkForUpdate(); delay(300_000) } }
    var birthdayReentry by remember { mutableStateOf(false) }
    val event = vm.birthday
    val birthdayVisible = vm.authenticated && !vm.master && vm.state.optBoolean("onboardingComplete") &&
        event.optBoolean("eligible") && (event.optBoolean("shouldShow") || birthdayReentry)
    LaunchedEffect(vm.authenticated) {
        while (vm.authenticated) { vm.checkBirthday(); delay(30_000) }
    }
    LaunchedEffect(birthdayVisible, event.optString("eventId")) {
        if (birthdayVisible) vm.markBirthdayViewed()
    }
    val lifecycleOwner = androidx.lifecycle.compose.LocalLifecycleOwner.current
    DisposableEffect(lifecycleOwner, vm) {
        val observer = androidx.lifecycle.LifecycleEventObserver { _, lifecycleEvent ->
            if (lifecycleEvent == androidx.lifecycle.Lifecycle.Event.ON_RESUME) { vm.checkBirthday(); vm.checkForUpdate() }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }
    var tab by rememberSaveable { mutableStateOf("Home") }
    var showServerSettings by remember { mutableStateOf(false) }
    // Server settings is a layer over the main app: system back closes it instead of leaving the program.
    BackHandler(enabled = showServerSettings) { showServerSettings = false }
    var eggOpen by remember { mutableStateOf(false) }
    var tourStep by remember { mutableIntStateOf(0) }
    var tourClosedLocally by remember { mutableStateOf(false) }
    var selectedIntroAvatar by remember { mutableStateOf("🐘") }
    Column(Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(Color(0xFF211838), bg, Color(0xFF0F1329)))).safeDrawingPadding()) {
        if (vm.configured || showServerSettings) Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
            if (showServerSettings) {
                IconButton(onClick = { showServerSettings = false }) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                }
            }
            Text("✦ DIPLOMA QUEST", color = gold, fontWeight = FontWeight.Black, fontSize = 19.sp, modifier = Modifier.weight(1f))
            if (!showServerSettings && vm.authenticated && !vm.master && event.optBoolean("eligible")) {
                TextButton(onClick = { birthdayReentry = true }) { Text("Birthday") }
            }
            if (vm.configured && !showServerSettings) {
                TextButton(onClick = { showServerSettings = true }) { Text("Server") }
                TextButton(enabled = !vm.working, onClick = { vm.refresh() }) { Text("↻ Sync") }
            }
        }
        if (vm.error.isNotEmpty()) Text(vm.error, Modifier.fillMaxWidth().padding(horizontal = 16.dp).semantics { liveRegion = LiveRegionMode.Polite }, color = Color(0xFFFF9999))
        vm.appRelease?.let { release ->
            Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp).semantics { liveRegion = LiveRegionMode.Polite }, verticalAlignment = Alignment.CenterVertically) {
                Text("Update ${release.versionName} is ready", color = gold, modifier = Modifier.weight(1f))
                TextButton(onClick = { context.startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse(release.downloadUrl))) }) { Text("Download update") }
            }
        }
        if (vm.working) LinearProgressIndicator(Modifier.fillMaxWidth().semantics { stateDescription = "Syncing your quest" })
        if (!vm.configured && !showServerSettings) GiftLanding(onConnect = { showServerSettings = true })
        else if (!vm.configured || showServerSettings) Configure(vm) {
            context.startActivity(android.content.Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, context.packageName))
        }
        else if (!vm.authenticated) Login(vm)
        else {
            Box(Modifier.weight(1f)) {
                when(tab) {
                    "Home" -> HomeScreen(vm)
                    "Worlds" -> WorldsScreen(vm) { if (!vm.master) eggOpen = true }
                    "Quests" -> QuestsScreen(vm)
                    "Rewards" -> RewardsScreen(vm)
                    "Records" -> RecordsScreen(vm)
                    "Master" -> MasterScreen(vm)
                }
            }
            val tabs = if (vm.master) listOf("Home","Worlds","Rewards","Records","Master") else listOf("Home","Worlds","Quests","Rewards","Records")
            NavigationBar(containerColor = panel) {
                tabs.forEach { item -> NavigationBarItem(
                    selected = tab == item,
                    onClick = { tab = item },
                    icon = { Icon(when(item) {
                        "Home" -> Icons.Default.Home
                        "Worlds" -> Icons.Default.Map
                        "Quests" -> Icons.Default.Bolt
                        "Rewards" -> Icons.Default.CardGiftcard
                        "Records" -> Icons.Default.Verified
                        else -> Icons.Default.AdminPanelSettings
                    }, contentDescription = item) },
                    label = { Text(item, maxLines = 1) }) }
            }
        }
    }
    if (vm.authenticated && !vm.master && !vm.state.optBoolean("onboardingComplete") && !tourClosedLocally) {
        val tourTitles = listOf("CHOOSE YOUR HERO", "A LITTLE PROGRESS", "EVERY WIN COUNTS", "YOUR NEXT CHAPTER")
        val tourCopy = listOf(
            "I'm Ellie. Choose the character who will join you on your adventure.",
            "Your real lessons stay in the USCI portal. Study there, then record a finished session here.",
            "Study earns XP, and funded activities may earn coins. Academic credits require separate evidence review.",
            "Start with one real lesson and one focused session. You can explore everything else when you're ready."
        )
        val avatars = listOf("🐘" to "Ellie", "🦊" to "Fox", "🐉" to "Dragon", "🐈" to "Cat",
            "🦄" to "Unicorn", "🦉" to "Owl", "🐼" to "Panda", "🐺" to "Wolf", "🦋" to "Butterfly")
        AlertDialog(
            onDismissRequest = {},
            shape = RoundedCornerShape(4.dp),
            containerColor = panel,
            title = {
                Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.fillMaxWidth()) {
                    EllieMascot(mood = listOf("welcome", "guide", "thinking", "encourage")[tourStep], modifier = Modifier.size(116.dp), contentDescription = "Ellie the elephant, your adventure guide")
                    Spacer(Modifier.height(8.dp))
                    Text(tourTitles[tourStep], color = gold, fontWeight = FontWeight.Black, fontSize = 18.sp,
                        textAlign = TextAlign.Center)
                }
            },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text("Ellie's field guide · ${tourStep+1} of 4", color = gold, fontSize = 12.sp)
                    Text(tourCopy[tourStep], color = muted, fontSize = 15.sp)
                    if (tourStep == 0) {
                        androidx.compose.foundation.lazy.LazyRow(horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                            items(avatars.size) { i ->
                                val avatar = avatars[i]
                                FilterChip(
                                    selected = selectedIntroAvatar == avatar.first,
                                    onClick = { selectedIntroAvatar = avatar.first },
                                    label = { Text(avatar.second, fontSize = 12.sp) }
                                )
                            }
                        }
                    }
                    if (tourStep == 3) Text("This app is independent of USCI.", color = muted, fontSize = 12.sp)
                }
            },
            confirmButton = {
                Button(enabled = !vm.working, onClick = {
                    if (tourStep == 0) {
                        vm.execute("profile", payload(
                            "name" to vm.state.optJSONObject("player").string("name", "Player"),
                            "avatar" to selectedIntroAvatar
                        ), "")
                    }
                    if (tourStep < 3) tourStep++ else {
                        tourClosedLocally = true
                        vm.execute("onboarding/complete", message = "Your adventure is ready")
                    }
                }) { Text(if (tourStep == 3) "Begin my quest" else "Continue") }
            },
            dismissButton = {
                TextButton(enabled = !vm.working, onClick = {
                    tourClosedLocally = true
                    vm.execute("onboarding/complete", message = "Walkthrough skipped")
                }) { Text("Skip guide") }
            }
        )
    }
    if (!birthdayVisible && vm.birthdayPreview == null && vm.toast.isNotBlank() && !(vm.authenticated && !vm.master && !vm.state.optBoolean("onboardingComplete") && !tourClosedLocally)) AlertDialog(onDismissRequest = { vm.clearToast() }, title = { Text("Quest updated") }, text = { Text(vm.toast) }, confirmButton = { TextButton(onClick = vm::clearToast) { Text("Continue") } })
    val previewEvent = vm.birthdayPreview.takeIf { vm.master }
    if (birthdayVisible || (vm.master && previewEvent != null)) {
        BirthdayScreen(
            firstReveal = (previewEvent ?: event).optBoolean("firstReveal"),
            preview = previewEvent != null,
            saving = vm.birthdaySaving,
            error = if (previewEvent != null) "" else vm.birthdayError,
            onClose = {
                if (previewEvent != null) vm.closeBirthdayPreview()
                else { birthdayReentry = false; vm.dismissBirthday() }
            }
        )
    }
    if (eggOpen && !birthdayVisible) {
        val claimed = vm.state.optJSONArray("claims").objects().any { it.string("reward_id") == "birthday-wish-2026" }
        AlertDialog(onDismissRequest = { eggOpen = false }, title = { Text("A treasure just for you") },
            text = { Column(Modifier.verticalScroll(rememberScrollState())) {
                Text("I love you, Tailer", fontSize = 23.sp, fontWeight = FontWeight.Bold, color = gold)
                Text("Your present: a birthday wish voucher. The wish is entirely your choice, Tay. Choose anything you wish for, and your Game Master will help bring it to life. No coins to spend.")
                if (claimed) Text("Saved in your Reward Vault. This present is already yours.", color = gold)
            } }, confirmButton = { TextButton(enabled = !vm.working, onClick = {
                if (!claimed) vm.claimBirthdayPresent()
                eggOpen = false
            }) { Text(if (claimed) "Keep exploring" else "Claim my birthday present") } },
            dismissButton = { TextButton(onClick = { eggOpen = false }) { Text("Keep exploring") } })
    }
}

@Composable private fun Configure(vm: QuestViewModel, enableUpdates: () -> Unit) {
    var url by remember { mutableStateOf(vm.api.baseUrl) }
    LazyColumn(Modifier.fillMaxSize().padding(20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        item { Header("CONNECT TO QUEST SERVER", "Enter the HTTPS address for your shared web + iOS + Android server.") }
        item { OutlinedTextField(url, { url = it }, label = { Text("HTTPS origin") }, singleLine = true, modifier = Modifier.fillMaxWidth(), placeholder = { Text("https://quest.example.com") }) }
        item { Button(enabled = !vm.working, onClick = { vm.changeServer(url) }, modifier = Modifier.fillMaxWidth()) { Text("Connect securely") } }
        if (vm.configured) item { Text("Tap the back arrow in the top bar, or your device back button, to return to your quest.", color = muted) }
        item { Text("Update checks run automatically. Allow notifications to receive background alerts.", color = muted) }
        item { TextButton(onClick = enableUpdates) { Text("Notification settings") } }
        item { Text("Android intentionally rejects plain HTTP, including emulator traffic. USCI credentials are never entered here.", color = muted) }
    }
}

@Composable private fun Login(vm: QuestViewModel) {
    var username by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var invite by remember { mutableStateOf("") }
    var nickname by remember { mutableStateOf("") }
    var register by remember { mutableStateOf(false) }
    LazyColumn(Modifier.fillMaxSize().padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item { Header(if (vm.initialized) "ENTER THE GUILD" else "CREATE GAME MASTER", "Your progress and rewards live on the shared server.") }
        item { OutlinedTextField(username, { username = it }, label = { Text("Username") }, modifier = Modifier.fillMaxWidth(), singleLine = true) }
        item { OutlinedTextField(password, { password = it }, label = { Text("Password (12+ characters)") }, modifier = Modifier.fillMaxWidth(), singleLine = true, visualTransformation = androidx.compose.ui.text.input.PasswordVisualTransformation()) }
        if (register && vm.initialized) {
            item { OutlinedTextField(nickname, { nickname = it }, label = { Text("Player nickname") }, modifier = Modifier.fillMaxWidth()) }
            item { OutlinedTextField(invite, { invite = it }, label = { Text("Invitation code") }, modifier = Modifier.fillMaxWidth()) }
        }
        item {
            Button(onClick = {
                val path = if (!vm.initialized) "setup" else if (register) "register" else "login"
                vm.execute(path, payload("username" to username, "password" to password, "name" to nickname, "invite" to invite), "Signed in")
            }, modifier = Modifier.fillMaxWidth()) { Text(if (!vm.initialized) "Create Game Master" else if (register) "Join game" else "Sign in") }
        }
        if (vm.initialized) item { TextButton(onClick = { register = !register }) { Text(if (register) "Already have an account? Sign in" else "Have an invitation? Register") } }
    }
}

@Composable private fun HomeScreen(vm: QuestViewModel) {
    val player = vm.state.optJSONObject("player")
    val xp = player.int("xp")
    val coins = player.int("coins")
    val credits = player?.optDouble("credits", 0.0) ?: 0.0
    val hints = vm.birthday.optJSONArray("hints")
    var hintIndex by rememberSaveable { mutableIntStateOf(0) }
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        item { Header("COMMAND CENTER", "Your next chapter starts here.") }
        if (!vm.master && vm.state.optBoolean("onboardingComplete") && hints != null && hints.length() > 0) {
            item { EllieClues(hints, hintIndex) { hintIndex = (hintIndex + 1) % hints.length() } }
        }
        item {
            QuestCard {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(player.string("avatar", "🦊"), fontSize = 62.sp)
                    Spacer(Modifier.width(14.dp))
                    Column { Text(player.string("name", "Quest Adventurer"), fontWeight = FontWeight.Bold, fontSize = 23.sp)
                        Text("LEVEL ${xp / XP_PER_LEVEL + 1}", color = gold)
                        Text("${xp % XP_PER_LEVEL}/$XP_PER_LEVEL XP to next level", color = muted, fontSize = 12.sp) }
                }
                Spacer(Modifier.height(12.dp))
                LinearProgressIndicator(progress = { (xp % XP_PER_LEVEL).toFloat() / XP_PER_LEVEL }, modifier = Modifier.fillMaxWidth().semantics { stateDescription = "${xp % XP_PER_LEVEL} of $XP_PER_LEVEL XP toward the next level" })
            }
        }
        item { Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Box(Modifier.weight(1f)) { StatCard("WALLET", "$coins", "coins") }
            Box(Modifier.weight(1f)) { StatCard("CREDITS", "$credits", "of 24 verified") }
        } }
        item { QuestCard { Text("MISSION BRIEF", color = gold, fontWeight = FontWeight.Black); Text("Finish 4 focused sessions on different days to unlock the weekly Mystery Vault."); Text("Finished sessions and module practice also load Ellie's fortune machine with spins on the Quest Board.", color = muted); Text("Practice in your course worlds. Academic credits require reviewed evidence from USCI.", color = muted) } }
        item { TextButton(onClick = { vm.execute("logout", message = "Signed out") }) { Text("Sign out") } }
    }
}

@Composable private fun WorldsScreen(vm: QuestViewModel, treasure: () -> Unit) {
    val courses = remember(vm.state) { vm.state.optJSONArray("curriculum").objects() }
    val practiced = remember(vm.state) {
        vm.state.optJSONArray("activities").objects().filter { it.string("kind") == "module" }.map { it.string("ref") }.toSet()
    }
    val verified = remember(vm.state) {
        val entries = vm.state.optJSONObject("player")?.optJSONArray("verified")
        (0 until (entries?.length() ?: 0)).map { entries!!.optString(it) }.toSet()
    }
    var world by rememberSaveable { mutableIntStateOf(0) }
    val filtered = remember(courses, world) { courses.filter { Worlds.indexOf(it.string("id")) == world } }
    val total = filtered.sumOf { it.optJSONArray("modules")?.length() ?: 0 }
    val completed = filtered.sumOf { course ->
        val id = course.string("id")
        (0 until (course.optJSONArray("modules")?.length() ?: 0)).count { "$id::$it" in practiced }
    }
    val next = filtered.firstNotNullOfOrNull { course ->
        val modules = course.optJSONArray("modules").objects()
        val index = modules.indices.firstOrNull { "${course.string("id")}::$it" !in practiced }
        index?.let { modules[it].string("name") }
    }
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item { Header("WORLD MAP", "Seven territories. One diploma.") }
        item { androidx.compose.foundation.lazy.LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            items(Worlds.names.size) { i -> FilterChip(selected = world == i, onClick = { world = i }, label = { Text(Worlds.names[i]) }) }
        } }
        item { Text(Worlds.names[world], color = gold, fontSize = 24.sp, fontWeight = FontWeight.Black, modifier = Modifier.semantics { heading() }.then(if (world == 6) Modifier.combinedClickable(onClick = {}, onLongClick = treasure) else Modifier)) }
        item {
            QuestCard {
                Text("YOUR TRAIL", color = gold, fontWeight = FontWeight.Black)
                Text("$completed of $total modules practiced", color = muted)
                LinearProgressIndicator(progress = { if (total == 0) 0f else completed.toFloat() / total }, modifier = Modifier.fillMaxWidth().semantics { stateDescription = "$completed of $total modules practiced" })
                Text(when { total == 0 -> "No lessons in this territory yet."; next != null -> "Next lesson: $next"; else -> "Territory practiced! Revisit a lesson or explore another world." }, color = gold)
                Text("Practice builds your skills. School credits need separate evidence review.", color = muted, fontSize = 12.sp)
            }
        }
        items(filtered, key = { it.string("id") }) { course -> CourseCard(vm, course, practiced, course.string("id") in verified) }
    }
}

@Composable private fun CourseCard(vm: QuestViewModel, course: JSONObject, practiced: Set<String>, verified: Boolean) {
    val id = course.string("id")
    var expanded by rememberSaveable(id) { mutableStateOf(false) }
    val modules = course.optJSONArray("modules").objects()
    val practicedCount = modules.indices.count { "$id::$it" in practiced }
    QuestCard {
        Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).semantics { stateDescription = if (expanded) "Lessons expanded" else "Lessons collapsed" }.clickable(role = Role.Button, onClickLabel = if (expanded) "Hide lessons" else "Show lessons") { expanded = !expanded }, verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(course.string("name"), fontWeight = FontWeight.Bold, fontSize = 17.sp)
                Text("$id  •  ${course.optDouble("credits")} credits", color = muted, fontSize = 12.sp)
                Text("$practicedCount/${modules.size} modules practiced", color = gold, fontSize = 12.sp)
            }
            Text(if (verified) "✓ VERIFIED" else if (expanded) "CLOSE" else "OPEN", color = if(verified) Color(0xFF65D7AF) else bright, fontSize = 12.sp)
        }
        if(expanded) modules.forEachIndexed { index, module ->
            HorizontalDivider(color = Color.White.copy(alpha=.1f))
            Text("${index+1}. ${module.string("name")}", fontWeight = FontWeight.SemiBold)
            Text(module.string("learn"), color = muted, fontSize = 13.sp)
            Text("Target: ${module.string("mastery")}", color = gold, fontSize = 12.sp)
            val done = "$id::$index" in practiced
            Button(enabled = !done && !vm.master && !vm.working, onClick = { vm.execute("practice", payload("course_id" to id, "index" to index), "Practice recorded") }) { Text(if(done) "✓ Practiced" else "Mark practice (+40 XP)") }
        }
    }
}

@Composable private fun EllieClues(hints: org.json.JSONArray, index: Int, next: () -> Unit) {
    QuestCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            EllieMascot("thinking", Modifier.size(60.dp), "Ellie has a thought for you")
            Text("A THOUGHT FROM ELLIE", color = gold, fontWeight = FontWeight.Black, modifier = Modifier.weight(1f))
        }
        Text(hints.optString(index % hints.length()), modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
        TextButton(onClick = next) { Text("Another thought from Ellie") }
    }
}

@Composable private fun QuestsScreen(vm: QuestViewModel) {
    var arcadeOpen by rememberSaveable { mutableStateOf(false) }
    var hintIndex by rememberSaveable { mutableIntStateOf(0) }
    var tick by remember { mutableIntStateOf(0) }
    LaunchedEffect(vm.focusStartElapsedMs) {
        while (vm.focusStartElapsedMs != null) {
            vm.updateFocus()
            tick++
            delay(1000)
        }
    }
    val remaining = remember(tick, vm.focusStartElapsedMs) { vm.focusRemainingMs() }
    val remainingLabel = "%02d:%02d".format((remaining / 60_000), (remaining / 1000) % 60)
    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        item { Header("QUEST BOARD", "One meaningful study session at a time.") }
        vm.birthday.optJSONArray("hints")?.takeIf { it.length() > 0 && vm.state.optBoolean("onboardingComplete") }?.let { hints ->
            item { EllieClues(hints, hintIndex) { hintIndex = (hintIndex + 1) % hints.length() } }
        }
        item {
            QuestCard {
                Text("TODAY'S QUEST", color = gold, fontSize = 13.sp, fontWeight = FontWeight.Black)
                Text("Focus on one lesson", fontSize = 22.sp, fontWeight = FontWeight.Bold)
                Text("Use your real USCI course. When you're ready, start a focused 25-minute session.", color = muted)
                Text(remainingLabel, color = gold, fontSize = 38.sp, fontWeight = FontWeight.Black)
                if (vm.focusStartElapsedMs == null) {
                    Button(enabled = !vm.working, onClick = vm::startFocus, modifier = Modifier.fillMaxWidth()) {
                        Text("Start my focus session")
                    }
                } else {
                    Button(enabled = vm.focusReady && !vm.working, onClick = vm::finishFocus, modifier = Modifier.fillMaxWidth()) {
                        Text(if (vm.focusReady) "Record completed session" else "Study in progress")
                    }
                    TextButton(onClick = vm::cancelFocus) { Text("Cancel session") }
                }
                Text("Session rewards are self-reported; official school credit requires separate evidence review.", color = muted, fontSize = 12.sp)
            }
        }
        item { CasinoPortal(vm) { arcadeOpen = true; vm.refresh() } }
        item {
            QuestCard {
                Text("WEEKLY MYSTERY VAULT", color = gold, fontWeight = FontWeight.Black)
                Text("Study on four different days during a funded week to unlock a surprise.", color = muted)
                OutlinedButton(enabled = !vm.working, onClick = { vm.execute("weekly") }) {
                    Text("Check weekly vault")
                }
            }
        }
        item {
            Text("Your chapter map, rewards and records are available in the tabs below.", color = muted, fontSize = 13.sp)
        }
    }
    if (arcadeOpen) {
        androidx.compose.ui.window.Dialog(
            onDismissRequest = { arcadeOpen = false },
            properties = androidx.compose.ui.window.DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)
        ) { SlotsSection(vm) { arcadeOpen = false } }
    }
}

@Composable private fun RewardsScreen(vm: QuestViewModel) {
    val p = vm.state.optJSONObject("player")
    val rewards = vm.state.optJSONArray("rewards").objects()
    val claims = vm.state.optJSONArray("claims").objects()
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item { Header("REWARD SHOP", "Spend coins or save for bigger prizes.") }
        item { Text("${p.int("coins")} coins available", color = gold, fontSize = 20.sp, fontWeight = FontWeight.Bold) }
        claims.firstOrNull { it.string("reward_id") == "birthday-wish-2026" }?.let { claim ->
            item { BirthdayWishCard(vm, claim) }
        }
        items(rewards) { reward -> QuestCard {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) { Text(reward.string("name"), fontWeight = FontWeight.Bold); Text("${reward.int("coins")} coins", color = muted) }
                Button(enabled = !vm.master && p.int("coins") >= reward.int("coins") && !vm.working, onClick = { vm.execute("redeem",payload("id" to reward.string("id")),"Reward requested") }) { Text("Redeem") }
            }
        } }
        item { Text("REDEMPTION HISTORY", color = gold, fontWeight = FontWeight.Bold) }
        items(claims.take(20)) { claim -> Text("${if (claim.string("reward_id") == "birthday-wish-2026") "Birthday wish voucher" else claim.string("reward_id")} • ${if (claim.int("fulfilled") == 1) "Fulfilled" else "Pending"}", color = muted) }
    }
}

@Composable private fun BirthdayWishCard(vm: QuestViewModel, claim: JSONObject) {
    val saved = claim.opt("birthday_wish") as? String ?: ""
    var wish by remember(saved) { mutableStateOf(saved) }
    QuestCard {
        Text("YOUR BIRTHDAY WISH", color = gold, fontWeight = FontWeight.Bold)
        Text("The wish is entirely your choice, Tay. Choose anything you wish for. No coins to spend.", color = muted)
        if (!vm.master && claim.int("fulfilled") == 0) {
            OutlinedTextField(wish, { wish = it.take(500) }, label = { Text("What is your birthday wish?") }, modifier = Modifier.fillMaxWidth(), minLines = 2)
            Text("${wish.length}/500", color = muted)
            Button(enabled = !vm.working && wish.trim().isNotEmpty() && wish.trim() != saved, onClick = { vm.saveBirthdayWish(wish.trim()) }) { Text("Save my wish") }
        } else Text(saved.ifBlank { "Tay can choose her wish whenever she is ready." }, color = gold)
    }
}

@Composable private fun RecordsScreen(vm: QuestViewModel) {
    val evidence = vm.state.optJSONArray("evidence").objects()
    val courses = vm.state.optJSONArray("curriculum").objects()
    var selectedCourse by remember { mutableStateOf("") }
    var grade by remember { mutableStateOf("") }
    var completed by remember { mutableStateOf(true) }
    var csv by remember { mutableStateOf("") }
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null && selectedCourse.isNotEmpty()) vm.upload(uri, selectedCourse, if (completed) "completed" else "in_progress", grade)
    }
    val csvLauncher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) vm.importCsv(uri) { csv = it }
    }
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item { Header("USCI SYNC LAB", "Academic records remain unverified until reviewed.") }
        item { QuestCard { Text("IMPORT RECORD", color = gold, fontWeight = FontWeight.Black)
            Text("Choose a school progress CSV. Imported rows are staged, not automatically approved.", color = muted)
            OutlinedButton(onClick = { csvLauncher.launch(arrayOf("text/*","text/csv","application/vnd.ms-excel")) }) { Text("Select CSV") }
            if(csv.isNotEmpty()) { Text("CSV loaded (${csv.length} characters)", color = muted)
                Button(enabled = !vm.working, onClick = { vm.request("import/preview", payload("csv" to csv)) { result -> vm.setNotice("Matched ${result.optJSONArray("matched")?.length() ?: 0}; unknown ${result.optJSONArray("unknown")?.length() ?: 0}") } }) { Text("Preview mapping") }
                Button(enabled = !vm.working, onClick = { vm.execute("import/stage", payload("csv" to csv), "Rows staged for review") }) { Text("Stage import") }
            }
        } }
        item { QuestCard { Text("UPLOAD OFFICIAL EVIDENCE", color = gold, fontWeight = FontWeight.Black)
            Text("Select the course and attach an actual school screenshot or PDF. Do not include unrelated personal information.", color = muted)
            var dropdown by remember { mutableStateOf(false) }
            Box { OutlinedButton(onClick = { dropdown = true }) { Text(courses.firstOrNull { it.string("id") == selectedCourse }?.string("name") ?: "Choose course") }
                DropdownMenu(expanded = dropdown, onDismissRequest = { dropdown = false }) { courses.forEach { course -> DropdownMenuItem(text = { Text(course.string("name")) }, onClick = { selectedCourse=course.string("id"); dropdown=false }) } }
            }
            OutlinedTextField(grade, { grade = it }, label = { Text("Grade, if available") })
            Row(verticalAlignment = Alignment.CenterVertically) { Checkbox(completed, { completed = it }); Text("Course completed") }
            Button(enabled = selectedCourse.isNotEmpty() && !vm.working, onClick = { launcher.launch(arrayOf("image/png","image/jpeg","application/pdf")) }) { Text("Attach proof for review") }
        } }
        item { Text("EVIDENCE HISTORY", color = gold, fontWeight = FontWeight.Bold) }
        items(evidence.take(40)) { e -> QuestCard { Text("${e.string("course_id")} • ${e.string("status")}")
            Text("${e.string("state")}  •  ${e.string("source")}", color = muted) } }
    }
}

@Composable private fun MasterScreen(vm: QuestViewModel) {
    var invite by remember { mutableStateOf("") }
    val evidence = vm.state.optJSONArray("evidence").objects().filter { it.string("state") == "pending" }
    val milestones = vm.state.optJSONArray("milestones").objects()
    val claims = vm.state.optJSONArray("claims").objects().filter { it.int("fulfilled") == 0 }
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item { TextButton(onClick = vm::previewBirthday) { Text("Preview birthday event") } }
        item { Header("GAME MASTER", "Fund rewards and review real academic evidence.") }
        item { QuestCard {
            Text("WEEKLY FUNDING", color = gold, fontWeight = FontWeight.Black)
            Text("$25 total: $15 regular, $7.50 milestones, $2.50 mystery.", color = muted)
            Button(onClick = { vm.execute("fund", message = "Weekly budget funded") }) { Text("Fund current week") }
        } }
        item { QuestCard { Text("PLAYER INVITATION", color = gold, fontWeight = FontWeight.Black)
            Button(onClick = { vm.request("invite") { invite = it.string("invite") } }) { Text("Generate invitation") }
            if(invite.isNotEmpty()) Text(invite, fontWeight = FontWeight.Bold, color = muted)
        } }
        item { Text("EVIDENCE QUEUE (REQUIRES MANUAL INSPECTION)", color = gold, fontWeight = FontWeight.Black) }
        items(evidence) { item -> QuestCard {
            Text("${item.string("course_id")} • ${item.string("status")}")
            Text(if(item.string("filename").isNotEmpty()) "Attached file: review on the secured web Game Master portal" else "No file attached", color = muted)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = { vm.execute("evidence/review", payload("id" to item.string("id"), "decision" to "reject"), "Evidence rejected") }) { Text("Reject") }
                Text("Accept on web after inspecting source", color = muted, fontSize = 11.sp, modifier = Modifier.weight(1f))
            }
        } }
        item { Text("MILESTONE PRIZES", color = gold, fontWeight = FontWeight.Black) }
        items(milestones) { item -> Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text("${item.string("name")} • $${"%.2f".format(item.int("cents") / 100.0)}", modifier = Modifier.weight(1f), fontSize = 13.sp)
            TextButton(onClick = { vm.execute("milestone", payload("id" to item.string("id")), "Milestone recorded") }) { Text("Award") }
        } }
        item { Text("PENDING CLAIMS", color = gold, fontWeight = FontWeight.Black) }
        items(claims) { claim -> Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(if (claim.string("reward_id") == "birthday-wish-2026") "Birthday wish voucher — Tay's choice" else claim.string("reward_id"))
                (claim.opt("birthday_wish") as? String)?.let { Text(it, color = gold) }
            }
            TextButton(onClick = { vm.execute("fulfill", payload("id" to claim.string("id")), "Reward fulfilled") }) { Text("Fulfill") }
        } }
    }
}

@Composable fun EllieMascot(
    mood: String,
    modifier: Modifier = Modifier,
    contentDescription: String = "Ellie, your Diploma Quest guide"
) {
    val targetScale = if (mood == "celebrate") 1.08f else 1f
    val targetRotation = when (mood) {
        "guide" -> 1.5f
        "thinking" -> -2f
        "celebrate" -> 5f
        "encourage" -> -1f
        else -> 0f
    }
    val scale by animateFloatAsState(targetValue = targetScale, animationSpec = tween(520), label = "ellie-scale")
    val rotation by animateFloatAsState(targetValue = targetRotation, animationSpec = tween(520), label = "ellie-rotation")
    Image(
        painter = painterResource(when (mood) {
            "guide" -> R.drawable.ellie_guide
            "thinking" -> R.drawable.ellie_thinking
            "celebrate" -> R.drawable.ellie_celebrate
            "encourage" -> R.drawable.ellie_encourage
            else -> R.drawable.ellie_welcome
        }),
        contentDescription = contentDescription,
        modifier = modifier.graphicsLayer {
            scaleX = scale
            scaleY = scale
            rotationZ = rotation
        }
    )
}

@Composable private fun Header(title: String, sub: String) {
    Row(
        modifier = Modifier.fillMaxWidth()
            .background(Color(0xFF33224D), RoundedCornerShape(4.dp))
            .border(3.dp, Color(0xFFD9A256), RoundedCornerShape(4.dp))
            .padding(horizontal = 15.dp, vertical = 11.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(7.dp)) {
            Text("DIPLOMA QUEST / THE NEXT CHAPTER",
                fontSize = 9.sp, color = gold, letterSpacing = 1.sp,
                fontWeight = FontWeight.Bold)
            Text(title, fontSize = 24.sp, color = Color(0xFFFFF0CE),
                fontWeight = FontWeight.Black, fontFamily = FontFamily.Serif, modifier = Modifier.semantics { heading() })
            Text(sub, color = Color(0xFFE5D5E5), fontSize = 13.sp,
                lineHeight = 19.sp)
        }
        EllieMascot(
            mood = when (title.uppercase()) {
                "COMMAND CENTER" -> "welcome"
                "WORLD MAP" -> "thinking"
                "QUEST BOARD" -> "guide"
                else -> "encourage"
            },
            contentDescription = "Ellie the elephant, your quest guide",
            modifier = Modifier.size(82.dp)
        )
    }
}
@Composable private fun QuestCard(content: @Composable ColumnScope.() -> Unit) { Surface(color = panel, shape = RoundedCornerShape(4.dp), modifier = Modifier.fillMaxWidth().border(2.dp, Color(0xFFA66B28), RoundedCornerShape(4.dp))) {
    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(9.dp), content = content)
} }
@Composable private fun StatCard(label: String, value: String, sub: String) { Surface(color = panel, shape = RoundedCornerShape(4.dp), modifier = Modifier.fillMaxWidth().border(1.dp, Color(0xFFA66B28), RoundedCornerShape(4.dp))) {
    Column(Modifier.padding(16.dp)) { Text(label, color = muted, fontSize = 11.sp); Text(value, color = gold, fontWeight = FontWeight.Black, fontSize = 27.sp); Text(sub, color = muted, fontSize = 11.sp) }
} }


