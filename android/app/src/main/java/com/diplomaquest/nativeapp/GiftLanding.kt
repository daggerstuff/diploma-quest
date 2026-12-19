package com.diplomaquest.nativeapp

import androidx.compose.foundation.Image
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
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.diplomaquest.nativeapp.ui.theme.DisplayFontFamily
import com.diplomaquest.nativeapp.ui.theme.EllieMascot
import com.diplomaquest.nativeapp.ui.theme.PixelFontFamily
import com.diplomaquest.nativeapp.ui.theme.QuestColors
import com.diplomaquest.nativeapp.ui.theme.lockAmbientRoom
import org.json.JSONArray

private val amber = QuestColors.Gold
private val soft = QuestColors.LockMuted
private val worldGlyphs = listOf("01", "02", "03", "04", "05", "06", "07")

@Composable
fun GiftLanding(onConnect: () -> Unit) {
    val context = LocalContext.current
    val courses =
        remember {
            runCatching {
                val json =
                    context.assets
                        .open("curriculum.json")
                        .bufferedReader()
                        .use { it.readText() }
                JSONArray(json).let { arr -> (0 until arr.length()).mapNotNull { arr.optJSONObject(it) } }
            }.getOrDefault(emptyList())
        }
    var exploring by remember { mutableStateOf(false) }
    var selectedWorld by remember { mutableIntStateOf(4) }
    var openCourse by remember { mutableStateOf("") }

    LazyColumn(
        modifier = Modifier.fillMaxSize().background(QuestColors.InkBg).lockAmbientRoom(),
        contentPadding = PaddingValues(horizontal = 20.dp, vertical = 22.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    "DIPLOMA QUEST",
                    fontFamily = PixelFontFamily,
                    color = QuestColors.Sky,
                    fontSize = 10.sp,
                    letterSpacing = 1.2.sp,
                    modifier = Modifier.weight(1f)
                )
                if (exploring) TextButton(onClick = { exploring = false }) { Text("← Home") }
            }
        }
        if (!exploring) {
            item {
                Column(
                    Modifier
                        .fillMaxWidth()
                        .background(
                            Brush.verticalGradient(listOf(QuestColors.Glass, QuestColors.GlassDeep)),
                            RoundedCornerShape(24.dp)
                        ).border(1.dp, QuestColors.GlassLineGold, RoundedCornerShape(24.dp))
                        .padding(24.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(14.dp)
                ) {
                    EllieMascot(
                        mood = "welcome",
                        contentDescription = "Ellie the elephant, your quest guide",
                        modifier = Modifier.size(180.dp)
                    )
                    Text(
                        "DIPLOMA QUEST",
                        fontFamily = PixelFontFamily,
                        color = amber,
                        fontSize = 10.sp,
                        letterSpacing = 1.4.sp,
                        textAlign = TextAlign.Center
                    )
                    Text(
                        "Your next chapter starts here",
                        fontFamily = DisplayFontFamily,
                        color = Color.White,
                        fontSize = 24.sp,
                        fontWeight = FontWeight.ExtraBold,
                        textAlign = TextAlign.Center
                    )
                    Text(
                        "I'm Ellie. I have a little adventure for you.",
                        color = QuestColors.LockFg,
                        fontSize = 16.sp,
                        textAlign = TextAlign.Center
                    )
                    Text(
                        "Real lessons in your school portal. Progress, worlds and rewards here. One chapter at a time.",
                        color = soft,
                        fontSize = 14.sp,
                        textAlign = TextAlign.Center
                    )
                    Spacer(Modifier.height(6.dp))
                    Button(
                        onClick = onConnect,
                        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = amber, contentColor = QuestColors.InkBg),
                        shape = RoundedCornerShape(999.dp)
                    ) { Text("Begin your adventure", fontWeight = FontWeight.Bold) }
                    OutlinedButton(
                        onClick = { exploring = true },
                        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                        shape = RoundedCornerShape(999.dp)
                    ) { Text("Preview the seven worlds") }
                }
            }
        } else {
            item {
                Text("THE WORLD MAP", fontFamily = DisplayFontFamily, fontSize = 26.sp, fontWeight = FontWeight.ExtraBold, color = Color.White)
                Text(
                    "Explore the actual diploma curriculum. Your school progress has not been imported yet.",
                    color = soft
                )
            }
            item {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(Worlds.names.size) { index ->
                        FilterChip(
                            selected = selectedWorld == index,
                            onClick = {
                                selectedWorld = index
                                openCourse = ""
                            },
                            label = { Text("${worldGlyphs[index]} ${Worlds.names[index]}") }
                        )
                    }
                }
            }
            item {
                PreviewPanel {
                    Text(worldGlyphs[selectedWorld], color = amber, fontSize = 28.sp)
                    Text(
                        Worlds.names[selectedWorld],
                        color = amber,
                        fontSize = 23.sp,
                        fontWeight = FontWeight.Black
                    )
                    Text(
                        "Companion curriculum · practice is saved once your account is connected",
                        color = soft,
                        fontSize = 12.sp
                    )
                }
            }
            val visible = courses.filter { Worlds.indexOf(it.optString("id")) == selectedWorld }
            items(visible, key = { it.optString("id") }) { course ->
                val id = course.optString("id")
                val modules = course.optJSONArray("modules")
                PreviewPanel {
                    Column(Modifier.fillMaxWidth().clickable(role = androidx.compose.ui.semantics.Role.Button, onClickLabel = if (openCourse == id) "Hide lesson map" else "View lesson map") { openCourse = if (openCourse == id) "" else id }) {
                        Text(
                            course.optString("name"),
                            color = Color.White,
                            fontWeight = FontWeight.Bold,
                            fontSize = 17.sp
                        )
                        Text(
                            "$id · ${course.optDouble("credits")} credits · ${modules?.length() ?: 0} modules",
                            color = soft,
                            fontSize = 12.sp
                        )
                        Text(
                            if (openCourse == id) "▲ Hide lesson map" else "▼ View lesson map",
                            color = amber,
                            fontSize = 13.sp
                        )
                    }
                    if (openCourse == id && modules != null) {
                        for (i in 0 until modules.length()) {
                            val module = modules.optJSONObject(i) ?: continue
                            HorizontalDivider(color = Color.White.copy(alpha = .12f))
                            Text(
                                "${i + 1}. ${module.optString("name")}",
                                color = Color.White,
                                fontWeight = FontWeight.SemiBold
                            )
                            Text(module.optString("learn"), color = soft, fontSize = 13.sp)
                            Text(
                                "Mastery: ${module.optString("mastery")}",
                                color = amber,
                                fontSize = 12.sp
                            )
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
private fun PreviewStat(
    value: String,
    title: String,
    modifier: Modifier = Modifier
) {
    Column(
        modifier
            .background(
                Brush.verticalGradient(listOf(QuestColors.Glass, QuestColors.GlassDeep)),
                RoundedCornerShape(16.dp)
            ).border(1.dp, QuestColors.GlassLine, RoundedCornerShape(16.dp))
            .padding(14.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Text(value, fontFamily = DisplayFontFamily, color = amber, fontSize = 25.sp, fontWeight = FontWeight.ExtraBold)
        Text(title, color = soft, fontSize = 12.sp)
    }
}

@Composable
private fun PreviewPanel(content: @Composable ColumnScope.() -> Unit) {
    Column(
        Modifier
            .fillMaxWidth()
            .background(
                Brush.verticalGradient(listOf(QuestColors.Glass, QuestColors.GlassDeep)),
                RoundedCornerShape(20.dp)
            ).border(1.dp, QuestColors.GlassLine, RoundedCornerShape(20.dp))
            .padding(17.dp),
        verticalArrangement = Arrangement.spacedBy(9.dp),
        content = content
    )
}
