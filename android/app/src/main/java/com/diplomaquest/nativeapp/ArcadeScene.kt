package com.diplomaquest.nativeapp

import androidx.compose.animation.core.*
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.res.imageResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.diplomaquest.nativeapp.ui.theme.QuestColors
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.sin

internal object ArcadePalette {
    val ink = QuestColors.ArcadeInk
    val panel = QuestColors.Panel
    val gold = QuestColors.Gold
    val parchment = QuestColors.Muted
    val mint = QuestColors.Mint
    val sky = QuestColors.Sky
    val warning = QuestColors.ArcadeWarning
    val plum = QuestColors.ArcadePlum
    val brass = QuestColors.GoldDeep
    val soil = QuestColors.ArcadeSoil
    val roomDeep = QuestColors.InkBg
    val violetCrown = QuestColors.HeroPanel
    val feverPlum = Color(0xFFCF6AA6)
    val feverPanel = Color(0xEB2A1A4D)
    val goldBright = QuestColors.CreamTitle
    val goldBezel = QuestColors.Gold
    val grandTop = Color(0xFF5C3A1C)
    val grandBottom = Color(0xFF2A1A12)
    val majorTop = Color(0xFF6E2E62)
    val majorBottom = Color(0xFF2C1438)
    val minorTop = Color(0xFF183A5C)
    val minorBottom = Color(0xFF0F1C36)
    val miniTop = Color(0xFF1C4A40)
    val miniBottom = Color(0xFF0E2624)
}

internal fun Modifier.pigUpRoom(fever: Boolean): Modifier =
    drawWithCache {
        val base = ArcadePalette.roomDeep
        val crownColor = if (fever) ArcadePalette.feverPlum else QuestColors.BrightPurple
        val spot =
            Brush.radialGradient(
                listOf(crownColor.copy(alpha = if (fever) 0.36f else 0.26f), Color.Transparent),
                center = Offset(size.width * 0.5f, size.height * 0.14f),
                radius = maxOf(size.width, size.height) * 0.72f
            )
        val goldHalo =
            Brush.radialGradient(
                listOf(ArcadePalette.goldBezel.copy(alpha = if (fever) 0.22f else 0.12f), Color.Transparent),
                center = Offset(size.width * 0.5f, size.height * 0.12f),
                radius = size.width * 0.55f
            )
        onDrawBehind {
            drawRect(base)
            drawRect(spot)
            drawRect(goldHalo)
        }
    }

internal data class ArcadeSceneFrame(
    val camp: ArcadeCamp,
    val phase: ArcadePhase,
    val progress: Float,
    val celebration: Float,
    val jackpot: Boolean,
    val raid: Boolean,
    val treasureOpen: Float = 0f,
    val counterBlocked: Boolean = false,
    val emptyTreasure: Boolean = false
)

@Composable internal fun ArcadeStage(
    frame: ArcadeSceneFrame,
    animate: Boolean,
    modifier: Modifier
) {
    val valley = ImageBitmap.imageResource(R.drawable.arcade_valley)
    val atlas = ImageBitmap.imageResource(R.drawable.arcade_camp_atlas)
    val chest = ImageBitmap.imageResource(R.drawable.arcade_chest_atlas)
    val drift =
        if (animate) {
            val transition = rememberInfiniteTransition(label = "valley-life")
            val tick by transition.animateFloat(0f, 1f, infiniteRepeatable(tween(9000, easing = LinearEasing)), label = "fireflies")
            tick
        } else {
            0f
        }
    val condition =
        when {
            frame.phase == ArcadePhase.COLLAPSE -> CampCondition.RUBBLE
            else -> frame.camp.condition
        }
    Canvas(
        modifier.clipToBounds().semantics {
            contentDescription = if (frame.raid) "Moonlit treasure dig site" else "${condition.caption}: ${frame.camp.name}"
            stateDescription =
                if (frame.raid) {
                    "Treasure dig site"
                } else {
                    when (frame.phase) {
                        ArcadePhase.IMPACT -> "Hammer strike"
                        ArcadePhase.COLLAPSE -> "Camp collapsing"
                        ArcadePhase.NEXT_CAMP -> "Next camp arriving"
                        else -> condition.caption
                    }
                }
        }
    ) {
        val landscapeScale = maxOf(size.width / valley.width, size.height / valley.height)
        val landscapeWidth = valley.width * landscapeScale
        val landscapeHeight = valley.height * landscapeScale
        drawImage(
            valley,
            dstOffset = IntOffset(((size.width - landscapeWidth) / 2).toInt(), ((size.height - landscapeHeight) * .82f).toInt()),
            dstSize = IntSize(landscapeWidth.toInt(), landscapeHeight.toInt()),
            filterQuality = FilterQuality.Medium
        )
        val fever = frame.raid || frame.jackpot || frame.celebration < 1f
        if (fever) {
            drawRect(
                Brush.radialGradient(
                    listOf(
                        ArcadePalette.feverPlum.copy(alpha = 0.28f),
                        ArcadePalette.roomDeep.copy(alpha = 0.42f)
                    ),
                    center = Offset(size.width * 0.5f, size.height * 0.35f),
                    radius = maxOf(size.width, size.height) * 0.78f
                )
            )
        }
        drawCircle(
            ArcadePalette.goldBezel.copy(alpha = if (fever) 0.22f else 0.10f),
            radius = minOf(size.width, size.height) * 0.40f,
            center = Offset(size.width * 0.5f, size.height * 0.48f)
        )
        val accent = listOf(ArcadePalette.gold, ArcadePalette.mint, ArcadePalette.sky, ArcadePalette.feverPlum)[Math.floorMod(frame.camp.index, 4)]
        repeat(22) { i ->
            val angle = (drift * 2 * PI + i * 2.39996).toFloat()
            val x = size.width * ((i * .047f + .06f) % 1f) + sin(angle) * 7.dp.toPx()
            val y = size.height * (.14f + (i % 6) * .12f) + cos(angle) * 4.dp.toPx()
            drawCircle(accent.copy(alpha = .24f + .44f * (sin(angle) + 1) / 2), 2.5.dp.toPx(), Offset(x, y))
        }
        if (!frame.raid) {
            val shake = if (frame.phase == ArcadePhase.IMPACT) sin(frame.progress * 47) * (1 - frame.progress) * 9.dp.toPx() else 0f
            val cellW = atlas.width / 2
            val cellH = atlas.height / 2
            val height = minOf(size.height * .94f, size.width * .94f)
            val width = height
            val alpha = if (frame.phase == ArcadePhase.NEXT_CAMP) frame.progress else 1f
            val rise = if (frame.phase == ArcadePhase.NEXT_CAMP) (1 - frame.progress) * 12.dp.toPx() else 0f
            drawOval(Color.Black.copy(alpha = .26f * alpha), Offset(size.width * .22f, size.height * .88f), Size(size.width * .56f, size.height * .06f))
            drawImage(
                atlas,
                srcOffset = IntOffset((condition.cell % 2) * cellW, (condition.cell / 2) * cellH),
                srcSize = IntSize(cellW, cellH),
                dstOffset = IntOffset((size.width / 2 - width / 2 + shake).toInt(), (size.height * .04f + rise).toInt()),
                dstSize = IntSize(width.toInt(), height.toInt()),
                alpha = alpha,
                filterQuality = FilterQuality.Medium
            )
            if (frame.phase == ArcadePhase.IMPACT) drawHammerStrike(frame.progress)
            if (frame.phase == ArcadePhase.COLLAPSE) drawRubbleBurst(frame.progress)
        } else {
            drawTreasureChest(chest, frame.treasureOpen, frame.emptyTreasure)
        }
        if (frame.phase == ArcadePhase.COUNTER) {
            val colour = if (frame.counterBlocked) ArcadePalette.mint else ArcadePalette.warning
            drawCircle(
                colour.copy(alpha = (1 - frame.progress) * .8f),
                size.height * (.22f + frame.progress * .2f),
                Offset(size.width * .5f, size.height * .55f),
                style =
                    androidx.compose.ui.graphics.drawscope
                        .Stroke(5.dp.toPx())
            )
        }
        if (frame.celebration < 1f) drawCelebration(frame.celebration, frame.jackpot)
    }
}

private fun DrawScope.drawHammerStrike(progress: Float) {
    val hit = (progress / .35f).coerceIn(0f, 1f)
    val pivot = Offset(size.width * .60f, size.height * .54f)
    rotate(-70f + 92f * hit, pivot) {
        val unit = size.width / 26
        drawRect(ArcadePalette.brass, Offset(pivot.x, pivot.y - unit * 8), Size(unit, unit * 11))
        drawRect(ArcadePalette.gold, Offset(pivot.x - unit * 3, pivot.y - unit * 10), Size(unit * 7, unit * 4))
        drawRect(ArcadePalette.parchment, Offset(pivot.x - unit * 3, pivot.y - unit * 10), Size(unit * 7, unit))
    }
    if (progress >= .32f) {
        val burst = ((progress - .32f) / .68f).coerceIn(0f, 1f)
        repeat(24) { i ->
            val angle = i * 2.39996f
            val radius = burst * size.width * .46f
            drawRect(
                (if (i % 3 == 0) ArcadePalette.plum else ArcadePalette.gold).copy(alpha = 1 - burst),
                Offset(pivot.x + cos(angle) * radius, pivot.y + sin(angle) * radius + burst * burst * size.height * .2f),
                Size(6.dp.toPx(), 6.dp.toPx())
            )
        }
        drawCircle(
            ArcadePalette.parchment.copy(alpha = (1 - burst) * .45f),
            burst * size.width * .30f,
            pivot,
            style =
                androidx.compose.ui.graphics.drawscope
                    .Stroke(3.dp.toPx())
        )
    }
}

private fun DrawScope.drawRubbleBurst(progress: Float) {
    repeat(30) { i ->
        val speed = .4f + (i % 5) * .16f
        val x = size.width * .5f + (i - 15) * size.width * .038f * progress
        val y = size.height * .69f - sin(progress * PI).toFloat() * size.height * .44f * speed + progress * size.height * .12f
        val stone = if (i % 3 == 0) ArcadePalette.brass else ArcadePalette.plum
        rotate(progress * 240 * (if (i % 2 == 0) 1 else -1), Offset(x, y)) {
            drawRect(stone.copy(alpha = 1 - progress), Offset(x, y), Size((4 + i % 5).dp.toPx(), (4 + i % 5).dp.toPx()))
        }
    }
    repeat(7) { i ->
        val radius = (12 + progress * 26).dp.toPx()
        drawCircle(
            ArcadePalette.parchment.copy(alpha = (1 - progress) * .18f),
            radius,
            Offset(size.width * (.32f + i * .06f), size.height * (.78f - progress * .18f))
        )
    }
}

private fun DrawScope.drawTreasureChest(
    atlas: ImageBitmap,
    open: Float,
    empty: Boolean
) {
    val unit = size.width / 30
    val centre = Offset(size.width * .5f, size.height * .58f)
    if (open > 0f) {
        repeat(12) { i ->
            val angle = (i * PI / 6).toFloat()
            val reach = unit * (5 + open * 6)
            drawLine(
                ArcadePalette.gold.copy(alpha = open * .35f),
                centre,
                Offset(centre.x + cos(angle) * reach, centre.y + sin(angle) * reach),
                unit / 3
            )
        }
    }
    val position = open.coerceIn(0f, 1f) * 2
    val from = floor(position).toInt().coerceAtMost(2)
    val to = (from + 1).coerceAtMost(2)
    val fraction = position - from
    val height = minOf(size.height * .82f, size.width * .82f)
    for ((stage, alpha) in listOf(from to (1 - fraction), to to fraction)) {
        if (alpha <= 0f) continue
        val cell = if (stage == 2 && empty) 3 else stage
        drawImage(
            atlas,
            srcOffset = IntOffset((cell % 2) * (atlas.width / 2), (cell / 2) * (atlas.height / 2)),
            srcSize = IntSize(atlas.width / 2, atlas.height / 2),
            dstOffset = IntOffset((size.width / 2 - height / 2).toInt(), (size.height * .19f).toInt()),
            dstSize = IntSize(height.toInt(), height.toInt()),
            alpha = alpha,
            filterQuality = FilterQuality.Medium
        )
    }
}

private fun DrawScope.drawCelebration(
    progress: Float,
    jackpot: Boolean
) {
    repeat(if (jackpot) 60 else 30) { i ->
        val angle = i * 2.39996f
        val radius = progress * size.width * .78f
        val x = size.width * .5f + cos(angle) * radius
        val y = size.height * .42f + sin(angle) * radius + progress * progress * size.height * .3f
        val colour = listOf(ArcadePalette.gold, ArcadePalette.mint, ArcadePalette.parchment)[i % 3]
        drawRect(colour.copy(alpha = 1 - progress), Offset(x, y), Size((4 + i % 5).dp.toPx(), (4 + i % 5).dp.toPx()))
        if (jackpot && i % 3 == 0) drawLine(colour.copy(alpha = (1 - progress) * .4f), Offset(x, y), Offset(x - cos(angle) * 18, y - sin(angle) * 18), 3.dp.toPx())
    }
}

@Composable internal fun ArcadeReel(
    symbol: String,
    rolling: Boolean,
    calm: Boolean,
    index: Int,
    modifier: Modifier,
    anticipating: Boolean = false,
    turbo: Boolean = false
) {
    val atlas = ImageBitmap.imageResource(R.drawable.arcade_symbol_atlas)
    val target = arcadeSymbols.indexOf(symbol).coerceAtLeast(0)
    val position = remember { Animatable(target.toFloat()) }
    LaunchedEffect(rolling, target, calm, turbo) {
        if (calm) {
            position.snapTo(target.toFloat())
        } else if (rolling) {
            val step = (if (turbo) 42 else 85) + index * (if (turbo) 7 else 13)
            while (true) position.animateTo(position.value + 1, tween(step, easing = LinearEasing))
        } else if (position.value != target.toFloat()) {
            val cycle = floor(position.value / arcadeSymbols.size).toInt() + 1
            position.animateTo(
                (cycle * arcadeSymbols.size + target).toFloat(),
                spring(
                    dampingRatio = Spring.DampingRatioMediumBouncy,
                    stiffness = if (turbo) Spring.StiffnessMedium else Spring.StiffnessLow
                )
            )
        }
    }
    val borderColor =
        when {
            anticipating -> ArcadePalette.feverPlum
            rolling -> ArcadePalette.sky
            else -> ArcadePalette.goldBezel
        }
    Canvas(
        modifier
            .background(
                Brush.verticalGradient(listOf(ArcadePalette.roomDeep, ArcadePalette.ink, ArcadePalette.roomDeep)),
                RoundedCornerShape(10.dp)
            ).border(
                if (anticipating) 3.5.dp else 3.dp,
                borderColor,
                RoundedCornerShape(10.dp)
            ).clipToBounds()
            .semantics { contentDescription = if (rolling && !calm) "Reel ${index + 1} rolling" else "Reel ${index + 1}: ${arcadeSymbolNames[target]}" }
    ) {
        val base = floor(position.value).toInt()
        val fraction = position.value - base
        // The symbols are drawn from one painted atlas, so a reel keeps the same art at every
        // cabinet height instead of the old fixed-size pixel grid.
        val cols = 3
        val cellW = atlas.width / cols
        val cellH = atlas.height / 2
        val side = minOf(size.width * .90f, size.height * .84f)
        for (step in -1..1) {
            val cell = Math.floorMod(base + step, arcadeSymbols.size)
            val cy = size.height / 2 + size.height * (step - fraction)
            drawCircle(
                (if (anticipating) ArcadePalette.feverPlum else ArcadePalette.goldBezel).copy(alpha = if (anticipating) 0.30f else 0.16f),
                radius = side * 0.50f,
                center = Offset(size.width / 2, cy)
            )
            translate((size.width - side) / 2, (size.height - side) / 2 + size.height * (step - fraction)) {
                drawImage(
                    atlas,
                    srcOffset = IntOffset((cell % cols) * cellW, (cell / cols) * cellH),
                    srcSize = IntSize(cellW, cellH),
                    dstOffset = IntOffset.Zero,
                    dstSize = IntSize(side.toInt(), side.toInt()),
                    filterQuality = FilterQuality.Medium
                )
            }
        }
        drawRect(ArcadePalette.goldBright.copy(alpha = .14f), Offset(0f, 0f), Size(size.width, 4.dp.toPx()))
    }
}

@Composable internal fun ArcadeSymbolIcon(
    symbol: String,
    modifier: Modifier = Modifier
) {
    val atlas = ImageBitmap.imageResource(R.drawable.arcade_symbol_atlas)
    val index = arcadeSymbols.indexOf(symbol).coerceAtLeast(0)
    Canvas(modifier) {
        val cellW = atlas.width / 3
        val cellH = atlas.height / 2
        val side = minOf(size.width, size.height)
        drawImage(
            atlas,
            srcOffset = IntOffset((index % 3) * cellW, (index / 3) * cellH),
            srcSize = IntSize(cellW, cellH),
            dstOffset = IntOffset(((size.width - side) / 2).toInt(), ((size.height - side) / 2).toInt()),
            dstSize = IntSize(side.toInt(), side.toInt()),
            filterQuality = FilterQuality.Medium
        )
    }
}

@Composable internal fun ArcadeDigTile(
    index: Int,
    spot: ArcadeDig,
    enabled: Boolean,
    calm: Boolean,
    modifier: Modifier,
    safe: Boolean = false,
    pending: Boolean = false,
    dig: () -> Unit
) {
    val reveal = remember { Animatable(if (spot.dug) 1f else 0f) }
    LaunchedEffect(spot.dug, calm) {
        if (calm) {
            reveal.snapTo(if (spot.dug) 1f else 0f)
        } else {
            reveal.animateTo(if (spot.dug) 1f else 0f, tween(650))
        }
    }
    Box(
        modifier
            .heightIn(min = 64.dp)
            .background(ArcadePalette.soil, RoundedCornerShape(4.dp))
            .border(
                2.dp,
                when {
                    spot.dug -> ArcadePalette.mint
                    pending -> ArcadePalette.warning
                    safe -> ArcadePalette.parchment
                    else -> ArcadePalette.brass
                },
                RoundedCornerShape(4.dp)
            ).clickable(enabled = enabled && !spot.dug && !pending, role = Role.Button, onClickLabel = "Dig spot ${index + 1}") { dig() }
            .semantics {
                contentDescription = if (spot.dug) "Dug spot ${index + 1}" else "Dig spot ${index + 1}"
                if (safe && !spot.dug) stateDescription = "Ellie says no trap"
            },
        contentAlignment = Alignment.Center
    ) {
        Text(
            when {
                spot.dug -> spot.awarded?.let { "+$it" } ?: "DUG"
                pending -> "DIGGING…"
                safe -> "SAFE"
                else -> "DIG ${index + 1}"
            },
            color = ArcadePalette.gold,
            fontWeight = FontWeight.Black,
            fontSize = 18.sp,
            modifier = Modifier.padding(10.dp)
        )
        if (spot.dug && reveal.value < 1) {
            Canvas(Modifier.matchParentSize()) {
                val shift = size.width * reveal.value
                drawRect(ArcadePalette.soil, Offset(-shift, 0f), Size(size.width / 2, size.height))
                drawRect(ArcadePalette.soil, Offset(size.width / 2 + shift, 0f), Size(size.width / 2, size.height))
                repeat(8) { i ->
                    drawRect(ArcadePalette.brass.copy(alpha = 1 - reveal.value), Offset(size.width * (i + 1) / 9, size.height * .4f + sin(i.toFloat()) * reveal.value * size.height), Size(3.dp.toPx(), 3.dp.toPx()))
                }
            }
        }
    }
}
