package com.diplomaquest.nativeapp

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.json.JSONArray
import org.json.JSONObject

private val night = Color(0xFF0B1022)
private val purple = Color(0xFF9D81FF)
private val amber = Color(0xFFFFD37A)
private val soft = Color(0xFFC2CBE5)
private val worldNames = listOf(
    "Wordsmith Citadel", "Number Forge", "Discovery Wilds",
    "History Archives", "Skill Trials", "Horizon Isles", "Wildcard Realm"
)
private val worldGlyphs = listOf("📜", "⚙", "✧", "⌛", "⚔", "✦", "◆")

private fun territory(course: JSONObject): Int {
    val id = course.optString("id")
    return when {
        id in setOf("EL001", "EL002", "EL003", "EL004") -> 0
        id.startsWith("MT") -> 1
        id.startsWith("SN") -> 2
        id.startsWith("SS") -> 3
        id in setOf("HS002", "CT001") || id.startsWith("FT") -> 4
        id in setOf("EL008", "HU001", "AH001", "PS001", "SP001", "CO001") -> 5
        else -> 6
    }
}

@Composable
fun GiftLanding(onConnect: () -> Unit) {
    val context = LocalContext.current
    val courses = remember {
        runCatching {
            val json = context.assets.open("curriculum.json").bufferedReader().use { it.readText() }
            JSONArray(json).let { arr -> (0 until arr.length()).mapNotNull { arr.optJSONObject(it) } }
        }.getOrDefault(emptyList())
    }
    var exploring by remember { mutableStateOf(false) }
    var selectedWorld by remember { mutableIntStateOf(4) }
    var openCourse by remember { mutableStateOf("") }
    val gradient = Brush.verticalGradient(listOf(Color(0xFF242049), night, night))

    LazyColumn(
        modifier = Modifier.fillMaxSize().background(gradient),
        contentPadding = PaddingValues(horizontal = 20.dp, vertical = 22.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("✦ DIPLOMA QUEST", color = amber, fontSize = 19.sp, fontWeight = FontWeight.Black,
                    modifier = Modifier.weight(1f))
                if (exploring) TextButton(onClick = { exploring = false }) { Text("← Home") }
            }
        }
        if (!exploring) {
            item { Spacer(Modifier.height(12.dp)) }
            item {
                Column(
                    Modifier.fillMaxWidth().background(
                        Brush.linearGradient(listOf(Color(0xFF40346F), Color(0xFF1B2448))),
                        RoundedCornerShape(26.dp)
                    ).border(1.dp, purple.copy(alpha = .35f), RoundedCornerShape(26.dp))
                        .padding(26.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Text("✦  ✧  ✦", color = amber, fontSize = 36.sp)
                    Text("Happy Birthday, PLAYER_NAME_PLACEHOLDER", color = amber, fontWeight = FontWeight.Black,
                        fontSize = 25.sp, textAlign = TextAlign.Center)
                    Text("YOUR NEXT ADVENTURE", color = purple, fontSize = 13.sp, fontWeight = FontWeight.Black,
                        letterSpacing = 2.sp)
                    Text("The diploma is the destination. The adventure is yours.",
                        color = Color.White, fontSize = 23.sp, fontWeight = FontWeight.Bold,
                        textAlign = TextAlign.Center)
                    Text("Seven worlds, real lessons, quests, achievements, and rewards. Built around your journey, one chapter at a time.",
                        color = soft, fontSize = 15.sp, textAlign = TextAlign.Center)
                    Spacer(Modifier.height(4.dp))
                    Button(
                        onClick = { exploring = true },
                        modifier = Modifier.fillMaxWidth(),
                        colors = ButtonDefaults.buttonColors(containerColor = amber, contentColor = night)
                    ) { Text("Explore your worlds  →", fontWeight = FontWeight.Bold) }
                }
            }
            item {
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    PreviewStat("7", "Worlds", Modifier.weight(1f))
                    PreviewStat("${courses.size}", "Chapters", Modifier.weight(1f))
                    PreviewStat("24", "Credits", Modifier.weight(1f))
                }
            }
            item { PreviewPanel {
                Text("HOW YOUR QUEST WORKS", color = amber, fontWeight = FontWeight.Black)
                Text("Choose a course, study for 25 minutes, practice what you learn, and earn XP. Verified school progress unlocks major milestones.",
                    color = soft)
                Text("Your progress and coins will sync with your private account when it is connected.",
                    color = soft, fontSize = 13.sp)
            } }
            item {
                OutlinedButton(onClick = onConnect, modifier = Modifier.fillMaxWidth()) {
                    Text("Connect progress and rewards")
                }
            }
        } else {
            item {
                Text("THE WORLD MAP", fontSize = 28.sp, fontWeight = FontWeight.Black, color = Color.White)
                Text("Explore the actual diploma curriculum. Your school progress has not been imported yet.",
                    color = soft)
            }
            item {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(worldNames.size) { index ->
                        FilterChip(
                            selected = selectedWorld == index,
                            onClick = { selectedWorld = index; openCourse = "" },
                            label = { Text("${worldGlyphs[index]} ${worldNames[index]}") }
                        )
                    }
                }
            }
            item {
                PreviewPanel {
                    Text(worldGlyphs[selectedWorld], color = amber, fontSize = 28.sp)
                    Text(worldNames[selectedWorld], color = amber, fontSize = 23.sp,
                        fontWeight = FontWeight.Black)
                    Text("Companion curriculum · practice is saved once your account is connected",
                        color = soft, fontSize = 12.sp)
                }
            }
            val visible = courses.filter { territory(it) == selectedWorld }
            items(visible, key = { it.optString("id") }) { course ->
                val id = course.optString("id")
                val modules = course.optJSONArray("modules")
                PreviewPanel {
                    Column(Modifier.fillMaxWidth().clickable { openCourse = if(openCourse == id) "" else id }) {
                        Text(course.optString("name"), color = Color.White,
                            fontWeight = FontWeight.Bold, fontSize = 17.sp)
                        Text("$id · ${course.optDouble("credits")} credits · ${modules?.length() ?: 0} modules",
                            color = soft, fontSize = 12.sp)
                        Text(if (openCourse == id) "▲ Hide lesson map" else "▼ View lesson map",
                            color = amber, fontSize = 13.sp)
                    }
                    if (openCourse == id && modules != null) {
                        for (i in 0 until modules.length()) {
                            val module = modules.optJSONObject(i) ?: continue
                            HorizontalDivider(color = Color.White.copy(alpha = .12f))
                            Text("${i + 1}. ${module.optString("name")}",
                                color = Color.White, fontWeight = FontWeight.SemiBold)
                            Text(module.optString("learn"), color = soft, fontSize = 13.sp)
                            Text("Mastery: ${module.optString("mastery")}",
                                color = amber, fontSize = 12.sp)
                        }
                    }
                }
            }
            item {
                Button(onClick = onConnect, modifier = Modifier.fillMaxWidth()) {
                    Text("Connect to save real progress")
                }
            }
        }
        item { Spacer(Modifier.height(30.dp)) }
    }
}

@Composable
private fun PreviewStat(value: String, title: String, modifier: Modifier = Modifier) {
    Column(
        modifier.background(Color(0xFF1B2441), RoundedCornerShape(14.dp)).padding(14.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Text(value, color = amber, fontSize = 25.sp, fontWeight = FontWeight.Black)
        Text(title, color = soft, fontSize = 12.sp)
    }
}

@Composable
private fun PreviewPanel(content: @Composable ColumnScope.() -> Unit) {
    Column(
        Modifier.fillMaxWidth().background(Color(0xFF18213C), RoundedCornerShape(18.dp))
            .border(1.dp, Color.White.copy(alpha = .1f), RoundedCornerShape(18.dp))
            .padding(17.dp),
        verticalArrangement = Arrangement.spacedBy(9.dp),
        content = content
    )
}
