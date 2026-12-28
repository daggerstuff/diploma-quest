package com.diplomaquest.nativeapp

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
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
import androidx.compose.runtime.getValue
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.edit
import androidx.core.net.toUri
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.repeatOnLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.diplomaquest.nativeapp.ui.theme.DiplomaQuestTheme
import com.diplomaquest.nativeapp.ui.theme.DisplayFontFamily
import com.diplomaquest.nativeapp.ui.theme.EllieClues
import com.diplomaquest.nativeapp.ui.theme.EllieMascot
import com.diplomaquest.nativeapp.ui.theme.Header
import com.diplomaquest.nativeapp.ui.theme.LocalChristmasMode
import com.diplomaquest.nativeapp.ui.theme.PixelFontFamily
import com.diplomaquest.nativeapp.ui.theme.QuestCard
import com.diplomaquest.nativeapp.ui.theme.QuestColors
import com.diplomaquest.nativeapp.ui.theme.StatCard
import com.diplomaquest.nativeapp.ui.theme.christmasSnow
import com.diplomaquest.nativeapp.ui.theme.lockAmbientRoom
import kotlinx.coroutines.delay
import org.json.JSONObject

private val bg = QuestColors.InkBg
private val panel = QuestColors.Panel
private val bright = QuestColors.BrightPurple
private val gold = QuestColors.Gold
private val muted = QuestColors.Muted

// The shell keeps the lock page's room: a violet crown over the OLED ground, and the glass
// navigation surfaces carry the same 1px light line as the web client.
private val roomTop = Color(0xFF2A1F45)
private val navSurface = Color(0xCC160F2E)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        AppUpdates.schedule(this)
        // The countdown widget disables periodic updates, so its own alarm is the only refresh and
        // it can be lost to a reboot or a missed exact alarm. A launch re-syncs the snapshot and
        // re-arms the wake; without this nothing in the app touched `refreshAndSchedule`.
        CountdownSyncWorker.enqueue(this)
        QuestCountdownWidget.refreshAndSchedule(this)
        setContent {
            val vm: QuestViewModel = viewModel()
            DiplomaQuestTheme {
                val christmas = vm.state.optJSONObject("christmas")?.optBoolean("active") == true
                CompositionLocalProvider(LocalChristmasMode provides christmas) {
                    QuestApp(vm)
                }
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
                prefs.edit { putBoolean("notification_prompted", true) }
                notificationPermission.launch(android.Manifest.permission.POST_NOTIFICATIONS)
            }
        }
    }
    val pollingLifecycle = androidx.lifecycle.compose.LocalLifecycleOwner.current
    LaunchedEffect(vm, pollingLifecycle) {
        pollingLifecycle.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                vm.checkForUpdate()
                delay(300_000)
            }
        }
    }
    var birthdayReentry by remember { mutableStateOf(false) }
    val event = vm.birthday
    val birthdayVisible =
        vm.authenticated && !vm.master && vm.state.optBoolean("onboardingComplete") &&
            event.optBoolean("eligible") && (event.optBoolean("shouldShow") || birthdayReentry)
    LaunchedEffect(vm, pollingLifecycle, vm.authenticated) {
        pollingLifecycle.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (vm.authenticated) {
                vm.checkBirthday()
                delay(30_000)
            }
        }
    }
    LaunchedEffect(vm, pollingLifecycle) {
        pollingLifecycle.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                vm.checkChristmas()
                delay(60_000)
            }
        }
    }
    // Quest notes re-read on resume and every minute while on screen; repeatOnLifecycle stops
    // the loop at ON_STOP, so a backgrounded app never polls (this ticket ships no push).
    LaunchedEffect(vm, pollingLifecycle, vm.authenticated) {
        if (!vm.authenticated) return@LaunchedEffect
        pollingLifecycle.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (vm.authenticated) {
                vm.syncNotifications()
                delay(60_000)
            }
        }
    }
    LaunchedEffect(birthdayVisible, event.optString("eventId")) {
        if (birthdayVisible) vm.markBirthdayViewed()
    }
    val lifecycleOwner = androidx.lifecycle.compose.LocalLifecycleOwner.current
    DisposableEffect(lifecycleOwner, vm) {
        val observer =
            androidx.lifecycle.LifecycleEventObserver { _, lifecycleEvent ->
                if (lifecycleEvent == androidx.lifecycle.Lifecycle.Event.ON_RESUME) {
                    vm.checkBirthday()
                    vm.checkChristmas()
                    vm.checkForUpdate()
                }
                // A draft must not be lost to a task kill: leaving the foreground flushes it.
                if (lifecycleEvent == androidx.lifecycle.Lifecycle.Event.ON_STOP) vm.flushDraft()
            }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }
    var tab by rememberSaveable { mutableStateOf("Home") }
    // Coursework is a layer over the tab shell rather than a seventh destination: the phone
    // bar has no room for it, and it is reached from the Quest Board.
    var courseworkOpen by rememberSaveable { mutableStateOf(false) }
    // The coursework overlay is player-only; a logout or a different sign-in must
    // not leave the previous session's screen open.
    LaunchedEffect(vm.state.optJSONObject("user")?.optString("id")) { courseworkOpen = false }
    var showServerSettings by remember { mutableStateOf(false) }
    // Server settings is a layer over the main app: system back closes it instead of leaving the program.
    BackHandler(enabled = showServerSettings) { showServerSettings = false }
    BackHandler(enabled = courseworkOpen) {
        vm.closeDraft()
        courseworkOpen = false
    }
    // Profile & Settings is the second layer over the tab shell (DIP-238): export, deletion,
    // consent and the policy live there, and system back closes it like coursework.
    var privacyOpen by rememberSaveable { mutableStateOf(false) }
    BackHandler(enabled = privacyOpen) { privacyOpen = false }
    var eggOpen by remember { mutableStateOf(false) }
    var tourStep by remember { mutableIntStateOf(0) }
    var tourClosedLocally by remember { mutableStateOf(false) }
    var selectedIntroAvatar by remember { mutableStateOf("🐘") }
    val christmas = LocalChristmasMode.current
    val snow = if (christmas) Modifier.christmasSnow(0.14f) else Modifier
    Column(
        Modifier
            .fillMaxSize()
            .background(Brush.verticalGradient(listOf(roomTop, bg, QuestColors.InkOled)))
            .lockAmbientRoom(christmas)
            .then(snow)
            .safeDrawingPadding()
    ) {
        if (vm.configured || showServerSettings) {
            BoxWithConstraints {
                val compactHud = maxWidth < 400.dp
                Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                    if (showServerSettings) {
                        IconButton(onClick = { showServerSettings = false }) {
                            Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                        }
                    }
                    // Below ~400dp the brand line yields the header to the controls: at that width the
                    // actions alone exceed the space the title would occupy.
                    if (!compactHud) {
                        Text("✦ DIPLOMA QUEST", fontFamily = DisplayFontFamily, color = gold, fontWeight = FontWeight.Bold, fontSize = 18.sp, letterSpacing = (-0.2).sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                    }
                    if (!showServerSettings) {
                        if (vm.authenticated) {
                            QuestNotesBell(
                                unread = vm.notifications.optInt("unread"),
                                expanded = vm.notificationPanelOpen,
                                onClick = vm::toggleNotifications
                            )
                            Spacer(Modifier.width(8.dp))
                        }
                        // At a narrow width or the largest text the fixed actions are wider than the
                        // header, and a plain Row measured the last one at zero width: its label wrapped
                        // to one character per line and the header grew to a quarter of the screen,
                        // squeezing the arcade under its compact threshold. The actions keep their
                        // intrinsic size inside their own scroll so every control stays reachable and
                        // the header keeps one row at any scale.
                        Row(
                            Modifier.weight(1f).horizontalScroll(rememberScrollState()),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            if (vm.authenticated && !vm.master && event.optBoolean("eligible")) {
                                TextButton(onClick = { birthdayReentry = true }) { Text("Birthday", maxLines = 1) }
                            }
                            if (vm.authenticated) {
                                TextButton(onClick = { privacyOpen = true }) { Text("Settings", maxLines = 1) }
                            }
                            if (vm.configured) {
                                TextButton(onClick = { showServerSettings = true }) { Text("Server", maxLines = 1) }
                                TextButton(enabled = !vm.working, onClick = { vm.refresh() }) { Text("↻ Sync", maxLines = 1) }
                            }
                        }
                    }
                }
            }
        }
        // A dead network is not the same as a refusal: the last synced snapshot stays on screen
        // and says so, with the one action that can change it (DIP-185).
        if (vm.authenticated && vm.offline) {
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 2.dp).semantics { liveRegion = LiveRegionMode.Polite },
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("Offline — showing the last synced state.", color = gold, modifier = Modifier.weight(1f), fontSize = 12.sp)
                TextButton(onClick = vm::refresh) { Text("Retry", maxLines = 1) }
            }
        }
        if (vm.error.isNotEmpty()) Text(vm.error, Modifier.fillMaxWidth().padding(horizontal = 16.dp).semantics { liveRegion = LiveRegionMode.Polite }, color = Color(0xFFFF9999))
        vm.appRelease?.let { release ->
            Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp).semantics { liveRegion = LiveRegionMode.Polite }, verticalAlignment = Alignment.CenterVertically) {
                Text("Update ${release.versionName} is ready", color = gold, modifier = Modifier.weight(1f))
                TextButton(onClick = { context.startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW, release.downloadUrl.toUri())) }) { Text("Download update") }
            }
        }
        if (vm.working) LinearProgressIndicator(Modifier.fillMaxWidth().semantics { stateDescription = "Syncing your quest" })
        if (!vm.configured && !showServerSettings) {
            GiftLanding(onConnect = { showServerSettings = true })
        } else if (!vm.configured || showServerSettings) {
            Configure(vm) {
                context.startActivity(android.content.Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, context.packageName))
            }
        } else if (!vm.authenticated) {
            Login(vm)
        } else {
            val tabs = if (vm.master) listOf("Home", "Worlds", "Rewards", "Records", "Master") else listOf("Home", "Worlds", "Quests", "Arcade", "Rewards", "Records")
            val overflowTabs = if (vm.master) emptyList() else tabs.drop(4)
            val primaryTabs = if (vm.master) tabs else tabs.take(4)
            var moreExpanded by remember { mutableStateOf(false) }
            // Home can launch the focus timer from Ellie's recommendation; the shell follows that
            // request once so the running timer is on screen instead of on a tab nobody opened.
            val requestedTab = vm.requestedTab
            LaunchedEffect(requestedTab) {
                if (requestedTab != null && requestedTab in tabs) tab = requestedTab
                vm.consumeRequestedTab()
            }
            // Phones keep the bottom bar; wide screens (tablet, foldable, landscape) get a rail so the
            // content column is not squeezed under a full-width bar.
            BoxWithConstraints(Modifier.weight(1f)) {
                if (maxWidth >= 720.dp) {
                    Row(Modifier.fillMaxSize()) {
                        NavigationRail(containerColor = navSurface) {
                            tabs.forEach { item ->
                                NavigationRailItem(
                                    selected = tab == item,
                                    onClick = { tab = item },
                                    // The label already says the tab; a description on the icon
                                    // made TalkBack announce it twice (DIP-247).
                                    icon = { Icon(tabIcon(item), contentDescription = null) },
                                    label = { Text(item, maxLines = 1) }
                                )
                            }
                        }
                        Box(Modifier.weight(1f)) {
                            if (privacyOpen) {
                                PrivacySettingsScreen(vm) { privacyOpen = false }
                            } else if (courseworkOpen) {
                                CourseworkScreen(vm) { courseworkOpen = false }
                            } else {
                                TabContent(tab, vm, { tab = "Arcade" }, { tab = "Quests" }, { courseworkOpen = true }) { if (!vm.master) eggOpen = true }
                            }
                        }
                    }
                } else {
                    Column(Modifier.fillMaxSize()) {
                        Box(Modifier.weight(1f)) {
                            if (privacyOpen) {
                                PrivacySettingsScreen(vm) { privacyOpen = false }
                            } else if (courseworkOpen) {
                                CourseworkScreen(vm) { courseworkOpen = false }
                            } else {
                                TabContent(tab, vm, { tab = "Arcade" }, { tab = "Quests" }, { courseworkOpen = true }) { if (!vm.master) eggOpen = true }
                            }
                        }
                        Box {
                            NavigationBar(containerColor = navSurface) {
                                primaryTabs.forEach { item ->
                                    NavigationBarItem(
                                        selected = tab == item,
                                        onClick = { tab = item },
                                        icon = { Icon(tabIcon(item), contentDescription = null) },
                                        label = { Text(item, maxLines = 1) }
                                    )
                                }
                                if (overflowTabs.isNotEmpty()) {
                                    NavigationBarItem(
                                        selected = tab in overflowTabs,
                                        onClick = { moreExpanded = !moreExpanded },
                                        icon = { Icon(Icons.Default.MoreHoriz, contentDescription = null) },
                                        label = { Text("More", maxLines = 1) }
                                    )
                                }
                            }
                            DropdownMenu(expanded = moreExpanded, onDismissRequest = { moreExpanded = false }, modifier = Modifier.align(Alignment.BottomEnd)) {
                                overflowTabs.forEach { item ->
                                    DropdownMenuItem(
                                        text = { Text(item) },
                                        leadingIcon = { Icon(tabIcon(item), contentDescription = null) },
                                        onClick = {
                                            tab = item
                                            moreExpanded = false
                                        }
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    if (vm.authenticated && !vm.master && !vm.state.optBoolean("onboardingComplete") && !tourClosedLocally) {
        val tourTitles = listOf("CHOOSE YOUR HERO", "A LITTLE PROGRESS", "EVERY WIN COUNTS", "YOUR NEXT CHAPTER")
        val tourCopy =
            listOf(
                "I'm Ellie. Choose the character who will join you on your adventure.",
                "Your real lessons stay in the USCI portal. Study there, then record a finished session here.",
                "Study earns XP, and funded activities may earn coins. Academic credits require separate evidence review.",
                "Start with one real lesson and one focused session. You can explore everything else when you're ready."
            )
        val avatars =
            listOf(
                "🐘" to "Ellie",
                "🦊" to "Fox",
                "🐉" to "Dragon",
                "🐈" to "Cat",
                "🦄" to "Unicorn",
                "🦉" to "Owl",
                "🐼" to "Panda",
                "🐺" to "Wolf",
                "🦋" to "Butterfly"
            )
        AlertDialog(
            onDismissRequest = {},
            shape = RoundedCornerShape(22.dp),
            containerColor = QuestColors.RoomMid,
            title = {
                Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.fillMaxWidth()) {
                    EllieMascot(mood = listOf("welcome", "guide", "thinking", "encourage")[tourStep], modifier = Modifier.size(116.dp), contentDescription = "Ellie the elephant, your adventure guide")
                    Spacer(Modifier.height(8.dp))
                    Text(
                        tourTitles[tourStep],
                        fontFamily = DisplayFontFamily,
                        color = gold,
                        fontWeight = FontWeight.ExtraBold,
                        fontSize = 20.sp,
                        textAlign = TextAlign.Center
                    )
                }
            },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text("Ellie's field guide · ${tourStep + 1} of 4", color = gold, fontSize = 12.sp)
                    Text(tourCopy[tourStep], color = muted, fontSize = 15.sp)
                    if (tourStep == 0) {
                        androidx.compose.foundation.lazy.LazyRow(horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                            items(avatars.size) { i ->
                                val avatar = avatars[i]
                                FilterChip(
                                    selected = selectedIntroAvatar == avatar.first,
                                    onClick = { selectedIntroAvatar = avatar.first },
                                    label = {
                                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                            Text(avatar.first, fontSize = 18.sp)
                                            Text(avatar.second, fontSize = 12.sp)
                                        }
                                    }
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
                        vm.execute(
                            "profile",
                            payload(
                                "name" to vm.state.optJSONObject("player").string("name", "Player"),
                                "avatar" to selectedIntroAvatar
                            ),
                            ""
                        )
                    }
                    if (tourStep < 3) {
                        tourStep++
                    } else {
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
    if (!birthdayVisible && vm.birthdayPreview == null && vm.toast.isNotBlank() && vm.lastLevelUp == null && vm.focusCelebration == null && !(vm.authenticated && !vm.master && !vm.state.optBoolean("onboardingComplete") && !tourClosedLocally)) AlertDialog(onDismissRequest = { vm.clearToast() }, title = { Text("Ellie") }, text = { Text(vm.toast) }, confirmButton = { TextButton(onClick = vm::clearToast) { Text("Continue") } })
    vm.lastLevelUp?.let { outcome ->
        if (!vm.master && !birthdayVisible) LevelUpDialog(outcome = outcome, streak = vm.state.optJSONObject("streak"), onDismiss = vm::clearLevelUp)
    }
    vm.focusCelebration?.let { celebration ->
        if (!vm.master && !birthdayVisible && vm.lastLevelUp == null) FocusCelebrationDialog(celebration = celebration, onDismiss = vm::clearFocusCelebration)
    }
    val previewEvent = vm.birthdayPreview.takeIf { vm.master }
    if (birthdayVisible || (vm.master && previewEvent != null)) {
        BirthdayScreen(
            firstReveal = (previewEvent ?: event).optBoolean("firstReveal"),
            preview = previewEvent != null,
            saving = vm.birthdaySaving,
            error = if (previewEvent != null) "" else vm.birthdayError,
            onClose = {
                if (previewEvent != null) {
                    vm.closeBirthdayPreview()
                } else {
                    birthdayReentry = false
                    vm.dismissBirthday()
                }
            }
        )
    }
    if (eggOpen && !birthdayVisible) {
        val claimed =
            vm.state
                .optJSONArray("claims")
                .objects()
                .any { it.string("reward_id") == "birthday-wish-2026" }
        AlertDialog(
            onDismissRequest = { eggOpen = false },
            title = { Text("A treasure just for you") },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState())) {
                    Text("I love you, Tailer", fontSize = 23.sp, fontWeight = FontWeight.Bold, color = gold)
                    Text("Your present: a birthday wish voucher. The wish is entirely your choice, Tay. Choose anything you wish for, and your Game Master will help bring it to life. No coins to spend.")
                    if (claimed) Text("Saved in your Reward Vault. This present is already yours.", color = gold)
                }
            },
            confirmButton = {
                TextButton(enabled = !vm.working, onClick = {
                    if (!claimed) vm.claimBirthdayPresent()
                    eggOpen = false
                }) { Text(if (claimed) "Keep exploring" else "Claim my birthday present") }
            },
            dismissButton = { TextButton(onClick = { eggOpen = false }) { Text("Keep exploring") } }
        )
    }
    if (vm.companionDialogOpen) {
        EllieCompanionDialog(vm = vm, onDismiss = vm::dismissCompanionDialog)
    }
    // The lesson dialog belongs to the shell, not to one screen: Ellie recommends a lesson while
    // Home is visible, so hosting it inside Worlds meant the recommendation set state nobody drew.
    if (vm.studyModule != null) {
        EllieStudyDialog(vm)
    }
    // Quest notes ride over the tabs for the same reason: a note can arrive on any screen.
    if (vm.authenticated && vm.notificationPanelOpen) {
        QuestNotesPanel(vm)
    }
}

@Composable
internal fun EllieCompanionDialog(
    vm: QuestViewModel,
    onDismiss: () -> Unit
) {
    var userPrompt by rememberSaveable { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = onDismiss,
        shape = RoundedCornerShape(22.dp),
        containerColor = QuestColors.RoomMid,
        title = {
            Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.fillMaxWidth()) {
                EllieMascot(
                    mood = vm.companionMood,
                    modifier = Modifier.size(96.dp),
                    contentDescription = "Ellie the elephant, your quest companion"
                )
                Spacer(Modifier.height(8.dp))
                Text(
                    "ELLIE COMPANION",
                    color = QuestColors.Gold,
                    fontFamily = PixelFontFamily,
                    fontSize = 11.sp,
                    textAlign = TextAlign.Center
                )
            }
        },
        text = {
            Column(
                modifier = Modifier.verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                if (vm.companionBusy) {
                    LinearProgressIndicator(modifier = Modifier.fillMaxWidth(), color = QuestColors.Gold)
                    Text("Ellie is thinking…", color = QuestColors.Muted, fontSize = 13.sp)
                } else if (vm.companionMessage.isNotBlank()) {
                    Text(
                        vm.companionMessage,
                        color = QuestColors.Cream,
                        fontSize = 15.sp,
                        lineHeight = 21.sp
                    )
                }
                if (vm.companionError.isNotBlank()) {
                    Text(vm.companionError, color = QuestColors.ErrorRose, fontSize = 12.sp)
                }
                val rec = vm.companionRecommendation
                if (rec != null) {
                    val actionLabel = rec.optString("action_label", "Open Target")
                    val title = rec.optString("title", "Next Quest Goal")
                    val verdict = rec.optString("verdict").replace('_', ' ')
                    Button(
                        onClick = vm::executeCompanionRecommendation,
                        modifier = Modifier.fillMaxWidth(),
                        colors = ButtonDefaults.buttonColors(containerColor = QuestColors.Gold, contentColor = QuestColors.InkBg)
                    ) {
                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            Text(
                                "✦ $actionLabel: $title",
                                fontWeight = FontWeight.Bold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            if (verdict.isNotBlank()) {
                                Text(verdict, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                            }
                        }
                    }
                }
                if (vm.companionQuickPrompts.isNotEmpty()) {
                    androidx.compose.foundation.lazy.LazyRow(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        items(vm.companionQuickPrompts) { prompt ->
                            SuggestionChip(
                                onClick = { vm.askCompanion(prompt) },
                                label = { Text(prompt, fontSize = 11.sp, color = QuestColors.Gold) }
                            )
                        }
                    }
                }
                OutlinedTextField(
                    value = userPrompt,
                    onValueChange = { userPrompt = it },
                    placeholder = { Text("Ask Ellie anything about your quest…", color = QuestColors.Muted, fontSize = 13.sp) },
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = false,
                    maxLines = 3
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Button(
                        enabled = !vm.companionBusy && userPrompt.isNotBlank(),
                        onClick = {
                            val q = userPrompt
                            userPrompt = ""
                            vm.askCompanion(q)
                        },
                        modifier = Modifier.weight(1f)
                    ) {
                        Text("Ask")
                    }
                    OutlinedButton(
                        enabled = !vm.companionBusy,
                        onClick = { vm.askCompanion() }
                    ) {
                        Text("Check in")
                    }
                }
            }
        },
        confirmButton = {
            TextButton(onClick = onDismiss) {
                Text("Close")
            }
        }
    )
}

private fun tabIcon(item: String) =
    when (item) {
        "Home" -> Icons.Default.Home
        "Worlds" -> Icons.Default.Map
        "Quests" -> Icons.Default.Bolt
        "Arcade" -> Icons.Default.Star
        "Rewards" -> Icons.Default.CardGiftcard
        "Records" -> Icons.Default.Verified
        else -> Icons.Default.AdminPanelSettings
    }

@Composable private fun TabContent(
    tab: String,
    vm: QuestViewModel,
    openArcade: () -> Unit,
    closeArcade: () -> Unit,
    openCoursework: () -> Unit,
    treasure: () -> Unit
) {
    when (tab) {
        "Home" -> HomeScreen(vm)
        "Worlds" -> WorldsScreen(vm, treasure, openCoursework)
        "Quests" -> QuestsScreen(vm, openArcade, openCoursework)
        "Arcade" -> ArcadeScreen(vm, closeArcade)
        "Rewards" -> RewardsScreen(vm)
        "Records" -> RecordsScreen(vm)
        "Master" -> MasterScreen(vm)
    }
}
