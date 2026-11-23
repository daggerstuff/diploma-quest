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
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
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
    val warning = QuestColors.ArcadeWarning
    val plum = QuestColors.ArcadePlum
    val brass = QuestColors.GoldDeep
    val soil = QuestColors.ArcadeSoil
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
            filterQuality = FilterQuality.None
        )
        val accent = listOf(ArcadePalette.gold, ArcadePalette.mint, Color(0xFFB9A4ED), Color(0xFFEDB1A3))[Math.floorMod(frame.camp.index, 4)]
        repeat(14) { i ->
            val angle = (drift * 2 * PI + i * 2.39996).toFloat()
            val x = size.width * ((i * .073f + .08f) % 1f) + sin(angle) * 5.dp.toPx()
            val y = size.height * (.18f + (i % 5) * .13f) + cos(angle) * 3.dp.toPx()
            drawRect(accent.copy(alpha = .22f + .38f * (sin(angle) + 1) / 2), Offset(x, y), Size(2.dp.toPx(), 2.dp.toPx()))
        }
        if (!frame.raid) {
            val shake = if (frame.phase == ArcadePhase.IMPACT) sin(frame.progress * 47) * (1 - frame.progress) * 4.dp.toPx() else 0f
            val cellW = atlas.width / 2
            val cellH = atlas.height / 2
            val height = size.height * .83f
            val width = height
            val alpha = if (frame.phase == ArcadePhase.NEXT_CAMP) frame.progress else 1f
            val rise = if (frame.phase == ArcadePhase.NEXT_CAMP) (1 - frame.progress) * 12.dp.toPx() else 0f
            drawOval(Color.Black.copy(alpha = .26f * alpha), Offset(size.width * .27f, size.height * .79f), Size(size.width * .46f, size.height * .055f))
            drawImage(
                atlas,
                srcOffset = IntOffset((condition.cell % 2) * cellW, (condition.cell / 2) * cellH),
                srcSize = IntSize(cellW, cellH),
                dstOffset = IntOffset((size.width / 2 - width / 2 + shake).toInt(), (size.height * .14f + rise).toInt()),
                dstSize = IntSize(width.toInt(), height.toInt()),
                alpha = alpha,
                filterQuality = FilterQuality.None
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
        val unit = size.width / 40
        drawRect(ArcadePalette.brass, Offset(pivot.x, pivot.y - unit * 8), Size(unit, unit * 11))
        drawRect(ArcadePalette.gold, Offset(pivot.x - unit * 3, pivot.y - unit * 10), Size(unit * 7, unit * 4))
        drawRect(ArcadePalette.parchment, Offset(pivot.x - unit * 3, pivot.y - unit * 10), Size(unit * 7, unit))
    }
    if (progress >= .32f) {
        val burst = ((progress - .32f) / .68f).coerceIn(0f, 1f)
        repeat(16) { i ->
            val angle = i * 2.39996f
            val radius = burst * size.width * .32f
            drawRect(
                (if (i % 3 == 0) ArcadePalette.plum else ArcadePalette.gold).copy(alpha = 1 - burst),
                Offset(pivot.x + cos(angle) * radius, pivot.y + sin(angle) * radius + burst * burst * size.height * .16f),
                Size(4.dp.toPx(), 4.dp.toPx())
            )
        }
        drawCircle(
            ArcadePalette.parchment.copy(alpha = (1 - burst) * .45f),
            burst * size.width * .20f,
            pivot,
            style =
                androidx.compose.ui.graphics.drawscope
                    .Stroke(2.dp.toPx())
        )
    }
}

private fun DrawScope.drawRubbleBurst(progress: Float) {
    repeat(18) { i ->
        val speed = .4f + (i % 5) * .16f
        val x = size.width * .5f + (i - 9) * size.width * .045f * progress
        val y = size.height * .69f - sin(progress * PI).toFloat() * size.height * .35f * speed + progress * size.height * .12f
        val stone = if (i % 3 == 0) ArcadePalette.brass else ArcadePalette.plum
        rotate(progress * 240 * (if (i % 2 == 0) 1 else -1), Offset(x, y)) {
            drawRect(stone.copy(alpha = 1 - progress), Offset(x, y), Size((3 + i % 4).dp.toPx(), (3 + i % 4).dp.toPx()))
        }
    }
    repeat(5) { i ->
        val radius = (10 + progress * 20).dp.toPx()
        drawCircle(
            ArcadePalette.parchment.copy(alpha = (1 - progress) * .16f),
            radius,
            Offset(size.width * (.36f + i * .07f), size.height * (.76f - progress * .17f))
        )
    }
}

private fun DrawScope.drawTreasureChest(
    atlas: ImageBitmap,
    open: Float,
    empty: Boolean
) {
    val unit = size.width / 34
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
    val height = size.height * .62f
    for ((stage, alpha) in listOf(from to (1 - fraction), to to fraction)) {
        if (alpha <= 0f) continue
        val cell = if (stage == 2 && empty) 3 else stage
        drawImage(
            atlas,
            srcOffset = IntOffset((cell % 2) * (atlas.width / 2), (cell / 2) * (atlas.height / 2)),
            srcSize = IntSize(atlas.width / 2, atlas.height / 2),
            dstOffset = IntOffset((size.width / 2 - height / 2).toInt(), (size.height * .29f).toInt()),
            dstSize = IntSize(height.toInt(), height.toInt()),
            alpha = alpha,
            filterQuality = FilterQuality.None
        )
    }
}

private fun DrawScope.drawCelebration(
    progress: Float,
    jackpot: Boolean
) {
    repeat(if (jackpot) 36 else 18) { i ->
        val angle = i * 2.39996f
        val radius = progress * size.width * .58f
        val x = size.width * .5f + cos(angle) * radius
        val y = size.height * .42f + sin(angle) * radius + progress * progress * size.height * .3f
        val colour = listOf(ArcadePalette.gold, ArcadePalette.mint, ArcadePalette.parchment)[i % 3]
        drawRect(colour.copy(alpha = 1 - progress), Offset(x, y), Size((3 + i % 4).dp.toPx(), (3 + i % 4).dp.toPx()))
        if (jackpot && i % 3 == 0) drawLine(colour.copy(alpha = (1 - progress) * .4f), Offset(x, y), Offset(x - cos(angle) * 12, y - sin(angle) * 12), 2.dp.toPx())
    }
}

private val symbolPixels =
    listOf(
        listOf("...####...", "....##....", "..######..", ".########.", ".##.##.##.", ".########.", "..######.."),
        listOf("....#####.", "....#...#.", ".########.", ".#...#..#.", ".########.", ".#...#..#.", ".########."),
        listOf(".######...", ".######...", "...##.....", "...##.....", "...##.....", "...##.....", "...##....."),
        listOf("..#######.", "..#####...", "..#######.", "..#.......", "..#.......", "..#.......", ".###......"),
        listOf(".########.", ".##.##.##.", ".##.##.##.", "..######..", "...####...", "....##....", ".........."),
        listOf(".....###..", "....###...", "...###....", "..######..", "....###...", "...###....", "..###.....")
    )

private fun DrawScope.drawReelSymbol(
    symbol: Int,
    width: Float
) {
    val p = width / 10
    symbolPixels[symbol].forEachIndexed { y, row ->
        row.forEachIndexed { x, cell ->
            if (cell == '#') {
                drawRect(ArcadePalette.brass, Offset(x * p + p * .16f, y * p + p * .22f), Size(p, p))
                drawRect(
                    if (symbol == 4) {
                        ArcadePalette.mint
                    } else if (y < 2) {
                        ArcadePalette.parchment
                    } else {
                        ArcadePalette.gold
                    },
                    Offset(x * p, y * p),
                    Size(p * .96f, p * .96f)
                )
            }
        }
    }
}

@Composable internal fun ArcadeReel(
    symbol: String,
    rolling: Boolean,
    calm: Boolean,
    index: Int,
    modifier: Modifier
) {
    val target = arcadeSymbols.indexOf(symbol).coerceAtLeast(0)
    val position = remember { Animatable(target.toFloat()) }
    LaunchedEffect(rolling, target, calm) {
        if (calm) {
            position.snapTo(target.toFloat())
        } else if (rolling) {
            while (true) position.animateTo(position.value + 1, tween(85 + index * 13, easing = LinearEasing))
        } else if (position.value != target.toFloat()) {
            val cycle = floor(position.value / arcadeSymbols.size).toInt() + 1
            position.animateTo((cycle * arcadeSymbols.size + target).toFloat(), tween(480, easing = FastOutSlowInEasing))
        }
    }
    Canvas(
        modifier
            .height(100.dp)
            .background(ArcadePalette.ink)
            .border(3.dp, if (rolling) ArcadePalette.mint else ArcadePalette.gold)
            .clipToBounds()
            .semantics { contentDescription = if (rolling && !calm) "Reel ${index + 1} rolling" else "Reel ${index + 1}: ${arcadeSymbolNames[target]}" }
    ) {
        val base = floor(position.value).toInt()
        val fraction = position.value - base
        val width = minOf(size.width * .68f, size.height * .92f)
        for (step in -1..1) {
            translate((size.width - width) / 2, (size.height - width * .7f) / 2 + size.height * (step - fraction)) {
                drawReelSymbol(Math.floorMod(base + step, arcadeSymbols.size), width)
            }
        }
        drawRect(ArcadePalette.parchment.copy(alpha = .10f), Offset(0f, 0f), Size(size.width, 4.dp.toPx()))
    }
}

@Composable internal fun ArcadeDigTile(
    index: Int,
    spot: ArcadeDig,
    enabled: Boolean,
    calm: Boolean,
    modifier: Modifier,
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
            .heightIn(min = 72.dp)
            .background(ArcadePalette.soil, RoundedCornerShape(4.dp))
            .border(2.dp, if (spot.dug) ArcadePalette.mint else ArcadePalette.brass, RoundedCornerShape(4.dp))
            .clickable(enabled = enabled && !spot.dug, role = Role.Button, onClickLabel = "Dig spot ${index + 1}") { dig() }
            .semantics { contentDescription = if (spot.dug) "Dug spot ${index + 1}" else "Dig spot ${index + 1}" },
        contentAlignment = Alignment.Center
    ) {
        Text(if (!spot.dug) "DIG ${index + 1}" else spot.awarded?.let { "+$it" } ?: "DUG", color = ArcadePalette.gold, fontWeight = FontWeight.Black, fontSize = 18.sp, modifier = Modifier.padding(10.dp))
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
