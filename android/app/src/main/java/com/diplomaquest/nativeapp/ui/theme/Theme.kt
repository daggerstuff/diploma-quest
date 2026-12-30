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
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.imageResource
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.diplomaquest.nativeapp.R
import org.json.JSONArray
import kotlin.math.ceil
import kotlin.math.roundToInt

val LocalNewYearMode = compositionLocalOf { false }

@Composable
fun Modifier.newYearPattern(alpha: Float = 0.14f): Modifier {
    val tile = ImageBitmap.imageResource(R.drawable.newyear_pattern)
    return drawWithCache {
        val step = 180.dp.toPx()
        val cols = ceil(size.width / step).toInt()
        val rows = ceil(size.height / step).toInt()
        val tileSize = IntSize(step.roundToInt(), step.roundToInt())
        onDrawBehind {
            for (row in 0 until rows) {
                for (col in 0 until cols) {
                    drawImage(
                        image = tile,
                        dstOffset = IntOffset((col * step).roundToInt(), (row * step).roundToInt()),
                        dstSize = tileSize,
                        alpha = alpha,
                        filterQuality = FilterQuality.None
                    )
                }
            }
        }
    }
}

/**
 * The lock page's ambient room, drawn behind whatever the modifier is applied to: a violet
 * crown, a violet edge glow, a cool corner, a masked skyline and grain. Draw-only, so it adds
 * the atmosphere without changing any layout.
 */
fun Modifier.lockAmbientRoom(newyear: Boolean = false): Modifier =
    drawWithCache {
        val crown =
            Brush.radialGradient(
                listOf((if (newyear) QuestColors.NewYearIndigo else QuestColors.BrightPurple).copy(alpha = 0.42f), Color.Transparent),
                center = Offset(size.width * 0.5f, size.height * 0.02f),
                radius = size.width * 1.05f
            )
        val leftGlow =
            Brush.radialGradient(
                listOf(QuestColors.Panel.copy(alpha = 0.55f), Color.Transparent),
                center = Offset(size.width * 0.04f, size.height * 0.18f),
                radius = size.width * 0.70f
            )
        val rightGlow =
            Brush.radialGradient(
                listOf((if (newyear) QuestColors.NewYearPlum else QuestColors.RoomRight).copy(alpha = 0.55f), Color.Transparent),
                center = Offset(size.width * 0.98f, size.height * 0.84f),
                radius = size.width * 0.75f
            )
        val skyline = lockSkyline(size)
        val grain = lockGrain(size)
        onDrawBehind {
            drawRect(crown)
            drawRect(leftGlow)
            drawRect(rightGlow)
            drawPath(skyline, QuestColors.Panel.copy(alpha = 0.45f))
            drawPath(grain, Color.White.copy(alpha = 0.035f))
        }
    }

private fun lockSkyline(size: Size): Path {
    val path = Path()
    var state = 0x51CEL
    var x = 0f
    while (x < size.width) {
        state = state * 6364136223846793005L + 1442695040888963407L
        val width = 16f + (state ushr 33 and 0xFFFF).toFloat() / 0xFFFF * 44f
        state = state * 6364136223846793005L + 1442695040888963407L
        val height = 30f + (state ushr 33 and 0xFFFF).toFloat() / 0xFFFF * 140f
        path.addRect(Rect(x, size.height - height, x + width, size.height))
        x += width + 6f
    }
    return path
}

private fun lockGrain(size: Size): Path {
    val path = Path()
    var state = 0x5EEDL
    repeat(900) {
        state = state * 6364136223846793005L + 1442695040888963407L
        val x = (state ushr 33 and 0xFFFF).toFloat() / 0xFFFF * size.width
        state = state * 6364136223846793005L + 1442695040888963407L
        val y = (state ushr 33 and 0xFFFF).toFloat() / 0xFFFF * size.height
        path.addRect(Rect(x, y, x + 1f, y + 1f))
    }
    return path
}

object QuestColors {
    val InkOled = Color(0xFF080614)
    val InkBg = Color(0xFF080612)
    val InkDeep = Color(0xFF0B1025)
    val Panel = Color(0xFF272043)
    val HeroPanel = Color(0xFF33224D)

    // Lock-theme room and glass: the same OLED night, ambient violet and 1px light line
    // the web client and lock.pixelthis.app use. Alpha lives in the colour so a card can
    // sit over the illustrated room without a second compositing layer.
    val RoomTop = Color(0xFF1A1230)
    val RoomMid = Color(0xFF100F24)
    val Glass = Color(0xCC2A234A)
    val GlassDeep = Color(0xD9120E22)
    val GlassLine = Color(0x24FFFFFF)
    val GlassLineGold = Color(0x4DFFD46C)
    val LockMuted = Color(0xFFA69EBD)
    val RoomRight = Color(0xFF183050)
    val LockFg = Color(0xFFF3EFFF)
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
    val NewYearIndigo = Color(0xFF3A2F7A)
    val NewYearPlum = Color(0xFF5B4CBE)
    val NewYearSky = Color(0xFF5FE0DB)
}

val PixelFontFamily =
    FontFamily(
        Font(R.font.press_start_2p, FontWeight.Normal)
    )

val DisplayFontFamily =
    FontFamily(
        Font(R.font.outfit_regular, FontWeight.Normal),
        Font(R.font.outfit_semibold, FontWeight.SemiBold),
        Font(R.font.outfit_bold, FontWeight.Bold),
        Font(R.font.outfit_extrabold, FontWeight.ExtraBold)
    )

val BodyFontFamily =
    FontFamily(
        Font(R.font.jakarta_regular, FontWeight.Normal),
        Font(R.font.jakarta_medium, FontWeight.Medium),
        Font(R.font.jakarta_semibold, FontWeight.SemiBold),
        Font(R.font.jakarta_bold, FontWeight.Bold),
        Font(R.font.jakarta_extrabold, FontWeight.ExtraBold)
    )

private val QuestColorScheme =
    darkColorScheme(
        primary = QuestColors.Gold,
        onPrimary = QuestColors.InkBg,
        secondary = QuestColors.Mint,
        onSecondary = QuestColors.InkBg,
        tertiary = QuestColors.Sky,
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
        displaySmall = TextStyle(fontFamily = DisplayFontFamily, fontWeight = FontWeight.ExtraBold, fontSize = 26.sp, lineHeight = 32.sp, letterSpacing = (-0.5).sp),
        headlineSmall = TextStyle(fontFamily = DisplayFontFamily, fontWeight = FontWeight.Bold, fontSize = 20.sp, lineHeight = 26.sp, letterSpacing = (-0.3).sp),
        titleLarge = TextStyle(fontFamily = DisplayFontFamily, fontWeight = FontWeight.Bold, fontSize = 22.sp, lineHeight = 28.sp),
        titleMedium = TextStyle(fontFamily = DisplayFontFamily, fontWeight = FontWeight.SemiBold, fontSize = 18.sp, lineHeight = 24.sp),
        bodyLarge = TextStyle(fontFamily = BodyFontFamily, fontSize = 16.sp, lineHeight = 24.sp),
        bodyMedium = TextStyle(fontFamily = BodyFontFamily, fontSize = 14.sp, lineHeight = 21.sp),
        labelLarge = TextStyle(fontFamily = BodyFontFamily, fontWeight = FontWeight.Bold, fontSize = 14.sp),
        labelSmall = TextStyle(fontFamily = PixelFontFamily, fontSize = 9.sp, lineHeight = 14.sp)
    )

private val QuestShapes =
    Shapes(
        extraSmall = RoundedCornerShape(10.dp),
        small = RoundedCornerShape(12.dp),
        medium = RoundedCornerShape(16.dp),
        large = RoundedCornerShape(20.dp),
        extraLarge = RoundedCornerShape(24.dp)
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
    val newyear = LocalNewYearMode.current
    val targetScale = if (mood == "celebrate" || mood == "jackpot") 1.08f else 1f
    val targetRotation =
        when (mood) {
            "guide" -> 1.5f
            "thinking" -> -2f
            "celebrate", "jackpot" -> 5f
            "encourage" -> -1f
            else -> 0f
        }
    val scale by animateFloatAsState(targetValue = if (motionEnabled) targetScale else 1f, animationSpec = tween(if (motionEnabled) 520 else 0), label = "ellie-scale")
    val rotation by animateFloatAsState(targetValue = if (motionEnabled) targetRotation else 0f, animationSpec = tween(if (motionEnabled) 520 else 0), label = "ellie-rotation")
    Image(
        painter =
            painterResource(
                when (mood) {
                    "guide" -> if (newyear) R.drawable.ellie_newyear_guide else R.drawable.ellie_guide
                    "thinking" -> if (newyear) R.drawable.ellie_newyear_thinking else R.drawable.ellie_thinking
                    "celebrate" -> if (newyear) R.drawable.ellie_newyear_celebrate else R.drawable.ellie_celebrate
                    "jackpot" -> if (newyear) R.drawable.ellie_newyear_celebrate else R.drawable.ellie_jackpot
                    "encourage" -> if (newyear) R.drawable.ellie_newyear_encourage else R.drawable.ellie_encourage
                    "master" -> if (newyear) R.drawable.ellie_newyear_master else R.drawable.ellie_master
                    else -> if (newyear) R.drawable.ellie_newyear_welcome else R.drawable.ellie_welcome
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
    val newyear = LocalNewYearMode.current
    val pattern = if (newyear) Modifier.newYearPattern(0.10f) else Modifier
    Row(
        modifier =
            Modifier
                .fillMaxWidth()
                .background(
                    Brush.verticalGradient(listOf(QuestColors.Glass, QuestColors.GlassDeep)),
                    RoundedCornerShape(20.dp)
                ).border(1.dp, QuestColors.GlassLineGold, RoundedCornerShape(20.dp))
                .clip(RoundedCornerShape(20.dp))
                .then(pattern)
                .padding(horizontal = 16.dp, vertical = 13.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(7.dp)) {
            Text(
                if (newyear) "DIPLOMA QUEST / NEW YEAR MODE" else "DIPLOMA QUEST / THE NEXT CHAPTER",
                fontFamily = PixelFontFamily,
                fontSize = 8.sp,
                color = QuestColors.Gold,
                letterSpacing = 1.sp
            )
            Text(
                title,
                fontFamily = DisplayFontFamily,
                fontWeight = FontWeight.ExtraBold,
                fontSize = 24.sp,
                lineHeight = 29.sp,
                letterSpacing = (-0.5).sp,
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
    val pattern = if (LocalNewYearMode.current) Modifier.newYearPattern(0.09f) else Modifier
    Surface(
        color = Color.Transparent,
        shape = RoundedCornerShape(16.dp),
        modifier =
            modifier
                .fillMaxWidth()
                .background(
                    Brush.verticalGradient(listOf(QuestColors.Glass, QuestColors.GlassDeep)),
                    RoundedCornerShape(16.dp)
                ).border(1.dp, QuestColors.GlassLine, RoundedCornerShape(16.dp))
                .clip(RoundedCornerShape(16.dp))
                .then(pattern)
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
    val pattern = if (LocalNewYearMode.current) Modifier.newYearPattern(0.09f) else Modifier
    Surface(
        color = Color.Transparent,
        shape = RoundedCornerShape(14.dp),
        modifier =
            Modifier
                .fillMaxWidth()
                .background(
                    Brush.verticalGradient(listOf(QuestColors.Glass, QuestColors.GlassDeep)),
                    RoundedCornerShape(14.dp)
                ).border(1.dp, QuestColors.GlassLine, RoundedCornerShape(14.dp))
                .clip(RoundedCornerShape(14.dp))
                .then(pattern)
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
