package com.diplomaquest.nativeapp

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import com.diplomaquest.nativeapp.ui.theme.QuestColors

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
