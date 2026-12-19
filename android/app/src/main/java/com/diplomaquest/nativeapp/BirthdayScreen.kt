package com.diplomaquest.nativeapp

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.diplomaquest.nativeapp.ui.theme.DisplayFontFamily
import com.diplomaquest.nativeapp.ui.theme.EllieMascot
import com.diplomaquest.nativeapp.ui.theme.PixelFontFamily
import com.diplomaquest.nativeapp.ui.theme.QuestColors

// Eligibility, viewed state and dismissal are server-owned and shared with web.
// Static decoration intentionally respects disabled system animations.
@Composable
fun BirthdayScreen(
    firstReveal: Boolean,
    preview: Boolean,
    saving: Boolean,
    error: String,
    onClose: () -> Unit
) {
    val gold = QuestColors.Gold
    Dialog(onDismissRequest = { if (!saving) onClose() }, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Column(
            Modifier
                .fillMaxWidth()
                .padding(20.dp)
                .heightIn(max = 660.dp)
                .background(Brush.verticalGradient(listOf(QuestColors.Glass, QuestColors.GlassDeep)), RoundedCornerShape(24.dp))
                .border(1.dp, QuestColors.GlassLineGold, RoundedCornerShape(24.dp))
                .verticalScroll(rememberScrollState())
                .padding(24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            Text(
                if (preview) "GAME MASTER PREVIEW" else "A SPECIAL CHAPTER",
                fontFamily = PixelFontFamily,
                letterSpacing = 1.sp,
                color = QuestColors.Sky,
                fontSize = 9.sp
            )
            EllieMascot(mood = "celebrate", modifier = Modifier.size(180.dp), contentDescription = "Ellie celebrates with you")
            Text("Happy Birthday, Tailer", fontFamily = DisplayFontFamily, fontSize = 28.sp, fontWeight = FontWeight.ExtraBold, color = gold, textAlign = TextAlign.Center)
            Text(
                if (firstReveal) {
                    "A little adventure, made just for you. Ellie and your seven worlds are here whenever you want to explore."
                } else {
                    "Another year, another chapter. Ellie is here to celebrate you and every step you take."
                },
                color = QuestColors.LockFg,
                textAlign = TextAlign.Center
            )
            Text("Today is yours. Your next chapter can wait until you’re ready.", color = QuestColors.LockMuted, textAlign = TextAlign.Center)
            if (error.isNotEmpty()) Text(error, color = QuestColors.ErrorRose)
            Button(
                enabled = !saving,
                onClick = onClose,
                shape = RoundedCornerShape(999.dp),
                colors = ButtonDefaults.buttonColors(containerColor = gold, contentColor = QuestColors.InkBg),
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)
            ) {
                Text(
                    if (preview) {
                        "Close preview"
                    } else if (saving) {
                        "Saving…"
                    } else {
                        "Continue my adventure"
                    },
                    fontWeight = FontWeight.Bold
                )
            }
        }
    }
}
