package com.diplomaquest.nativeapp.ui.theme

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.diplomaquest.nativeapp.R
import org.json.JSONArray

object QuestColors {
    val InkOled = Color(0xFF080614)
    val InkBg = Color(0xFF11162C)
    val InkDeep = Color(0xFF0B1025)
    val Panel = Color(0xFF272043)
    val HeroPanel = Color(0xFF33224D)
    val BrightPurple = Color(0xFFA984D8)
    val Gold = Color(0xFFFFD46C)
    val GoldBorder = Color(0xFFD9A256)
    val GoldDeep = Color(0xFFA66B28)
    val Cream = Color(0xFFFFF3D8)
    val CreamTitle = Color(0xFFFFF0CE)
    val Muted = Color(0xFFE4D6BC)
    val Subtitle = Color(0xFFE5D5E5)
    val Mint = Color(0xFF65D7AF)
    val MintGlow = Color(0xFF65D7AF)
    val Sky = Color(0xFF5FE0DB)
    val ErrorRose = Color(0xFFFF9999)
    val ArcadePlum = Color(0xFF8363AB)
    val ArcadeSoil = Color(0xFF59404B)
    val ArcadeInk = Color(0xFF17122C)
    val ArcadeWarning = Color(0xFFFFB199)
}

val PixelFontFamily =
    FontFamily(
        Font(R.font.press_start_2p, FontWeight.Normal)
    )

val BodyFontFamily =
    FontFamily(
        Font(R.font.pixelify_sans, FontWeight.Normal)
    )

private val QuestColorScheme =
    darkColorScheme(
        primary = QuestColors.BrightPurple,
        onPrimary = QuestColors.InkBg,
        secondary = QuestColors.Gold,
        onSecondary = QuestColors.InkBg,
        tertiary = QuestColors.Mint,
        onTertiary = QuestColors.InkBg,
        background = QuestColors.InkBg,
        onBackground = QuestColors.Cream,
        surface = QuestColors.Panel,
        onSurface = QuestColors.Cream,
        surfaceVariant = QuestColors.HeroPanel,
        onSurfaceVariant = QuestColors.Muted,
        outline = QuestColors.GoldDeep,
        error = QuestColors.ErrorRose
    )

private val QuestTypography =
    Typography(
        displaySmall = TextStyle(fontFamily = PixelFontFamily, fontSize = 20.sp, lineHeight = 28.sp),
        headlineSmall = TextStyle(fontFamily = PixelFontFamily, fontSize = 15.sp, lineHeight = 22.sp),
        titleLarge = TextStyle(fontFamily = BodyFontFamily, fontWeight = FontWeight.Bold, fontSize = 22.sp, lineHeight = 28.sp),
        titleMedium = TextStyle(fontFamily = BodyFontFamily, fontWeight = FontWeight.Bold, fontSize = 18.sp, lineHeight = 24.sp),
        bodyLarge = TextStyle(fontFamily = BodyFontFamily, fontSize = 16.sp, lineHeight = 22.sp),
        bodyMedium = TextStyle(fontFamily = BodyFontFamily, fontSize = 14.sp, lineHeight = 20.sp),
        labelLarge = TextStyle(fontFamily = BodyFontFamily, fontWeight = FontWeight.Bold, fontSize = 14.sp),
        labelSmall = TextStyle(fontFamily = PixelFontFamily, fontSize = 9.sp, lineHeight = 14.sp)
    )

private val QuestShapes =
    Shapes(
        extraSmall = RoundedCornerShape(4.dp),
        small = RoundedCornerShape(4.dp),
        medium = RoundedCornerShape(4.dp),
        large = RoundedCornerShape(4.dp),
        extraLarge = RoundedCornerShape(4.dp)
    )

@Composable
fun DiplomaQuestTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = QuestColorScheme, typography = QuestTypography, shapes = QuestShapes, content = content)
}

@Composable
fun EllieMascot(
    mood: String,
    modifier: Modifier = Modifier,
    contentDescription: String = "Ellie, your Diploma Quest guide",
    motionEnabled: Boolean = true
) {
    val targetScale = if (mood == "celebrate") 1.08f else 1f
    val targetRotation =
        when (mood) {
            "guide" -> 1.5f
            "thinking" -> -2f
            "celebrate" -> 5f
            "encourage" -> -1f
            else -> 0f
        }
    val scale by animateFloatAsState(targetValue = if (motionEnabled) targetScale else 1f, animationSpec = tween(if (motionEnabled) 520 else 0), label = "ellie-scale")
    val rotation by animateFloatAsState(targetValue = if (motionEnabled) targetRotation else 0f, animationSpec = tween(if (motionEnabled) 520 else 0), label = "ellie-rotation")
    Image(
        painter =
            painterResource(
                when (mood) {
                    "guide" -> R.drawable.ellie_guide
                    "thinking" -> R.drawable.ellie_thinking
                    "celebrate" -> R.drawable.ellie_celebrate
                    "encourage" -> R.drawable.ellie_encourage
                    "master" -> R.drawable.ellie_master
                    else -> R.drawable.ellie_welcome
                }
            ),
        contentDescription = contentDescription,
        modifier =
            modifier.graphicsLayer {
                scaleX = scale
                scaleY = scale
                rotationZ = rotation
            }
    )
}

@Composable
fun Header(
    title: String,
    sub: String
) {
    Row(
        modifier =
            Modifier
                .fillMaxWidth()
                .background(QuestColors.HeroPanel, RoundedCornerShape(4.dp))
                .border(3.dp, QuestColors.GoldBorder, RoundedCornerShape(4.dp))
                .padding(horizontal = 15.dp, vertical = 11.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(7.dp)) {
            Text(
                "DIPLOMA QUEST / THE NEXT CHAPTER",
                fontFamily = PixelFontFamily,
                fontSize = 8.sp,
                color = QuestColors.Gold,
                letterSpacing = 1.sp
            )
            Text(
                title,
                fontFamily = PixelFontFamily,
                fontSize = 16.sp,
                lineHeight = 22.sp,
                color = QuestColors.CreamTitle,
                modifier = Modifier.semantics { heading() }
            )
            Text(sub, color = QuestColors.Subtitle, fontSize = 14.sp, lineHeight = 19.sp)
        }
        EllieMascot(
            mood =
                when (title.uppercase()) {
                    "COMMAND CENTER" -> "welcome"
                    "WORLD MAP" -> "thinking"
                    "QUEST BOARD" -> "guide"
                    "GAME MASTER" -> "master"
                    else -> "encourage"
                },
            contentDescription = "Ellie the elephant, your quest guide",
            modifier = Modifier.size(82.dp)
        )
    }
}

@Composable
fun QuestCard(
    modifier: Modifier = Modifier,
    content: @Composable ColumnScope.() -> Unit
) {
    Surface(
        color = QuestColors.Panel,
        shape = RoundedCornerShape(4.dp),
        modifier = modifier.fillMaxWidth().border(2.dp, QuestColors.GoldDeep, RoundedCornerShape(4.dp))
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(9.dp), content = content)
    }
}

@Composable
fun StatCard(
    label: String,
    value: String,
    sub: String
) {
    Surface(
        color = QuestColors.Panel,
        shape = RoundedCornerShape(4.dp),
        modifier = Modifier.fillMaxWidth().border(1.dp, QuestColors.GoldDeep, RoundedCornerShape(4.dp))
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(label, fontFamily = PixelFontFamily, color = QuestColors.Muted, fontSize = 9.sp)
            Text(value, fontFamily = PixelFontFamily, color = QuestColors.Gold, fontSize = 20.sp)
            Text(sub, color = QuestColors.Muted, fontSize = 12.sp)
        }
    }
}

@Composable
fun EllieClues(
    hints: JSONArray,
    index: Int,
    next: () -> Unit
) {
    QuestCard {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            EllieMascot("thinking", Modifier.size(60.dp), "Ellie has a thought for you")
            Text(
                "A THOUGHT FROM ELLIE",
                fontFamily = PixelFontFamily,
                fontSize = 10.sp,
                color = QuestColors.Gold,
                modifier = Modifier.weight(1f)
            )
        }
        Text(
            hints.optString(index % hints.length()),
            color = QuestColors.Cream,
            modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }
        )
        TextButton(onClick = next) { Text("Another thought from Ellie") }
    }
}
