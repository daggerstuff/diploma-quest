package com.diplomaquest.nativeapp

import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.diplomaquest.nativeapp.ui.theme.EllieMascot
import com.diplomaquest.nativeapp.ui.theme.PixelFontFamily
import com.diplomaquest.nativeapp.ui.theme.QuestColors

@Composable
internal fun EllieStudyDialog(vm: QuestViewModel) {
    val module = vm.studyModule ?: return
    var question by rememberSaveable { mutableStateOf("") }
    Dialog(onDismissRequest = vm::closeStudy, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(
            color = QuestColors.Panel,
            shape = RoundedCornerShape(4.dp),
            modifier = Modifier.fillMaxWidth(0.94f).border(3.dp, QuestColors.GoldBorder, RoundedCornerShape(4.dp))
        ) {
            Column(
                Modifier.verticalScroll(rememberScrollState()).padding(18.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    EllieMascot("thinking", Modifier.size(58.dp), "Ellie is ready to help with this lesson")
                    Column(Modifier.weight(1f)) {
                        Text("ASK ELLIE", fontFamily = PixelFontFamily, fontSize = 10.sp, color = QuestColors.Gold)
                        Text(module.optString("module"), color = QuestColors.Cream, fontWeight = FontWeight.Bold)
                    }
                }
                Text(
                    "${module.optString("course")} · ${module.optString("learn")}",
                    color = QuestColors.Muted,
                    fontSize = 12.sp
                )
                OutlinedTextField(
                    question,
                    { question = it.take(600) },
                    label = { Text("What should Ellie explain?") },
                    minLines = 2,
                    modifier = Modifier.fillMaxWidth()
                )
                Button(
                    enabled = !vm.studyBusy && question.isNotBlank(),
                    onClick = { vm.askEllie(question) },
                    modifier = Modifier.fillMaxWidth().testTag("study-ask")
                ) { Text(if (vm.studyBusy) "Ellie is thinking…" else "Ask Ellie") }
                if (vm.studyBusy) LinearProgressIndicator(Modifier.fillMaxWidth().semantics { stateDescription = "Ellie is writing" })
                if (vm.studyAnswer.isNotBlank()) {
                    Text("ELLIE SAYS", fontFamily = PixelFontFamily, fontSize = 10.sp, color = QuestColors.Mint)
                    Text(vm.studyAnswer, color = QuestColors.Cream, fontSize = 15.sp, lineHeight = 22.sp)
                    Text(
                        "Practice here reinforces your course. Official credit still needs reviewed school evidence.",
                        color = QuestColors.Muted,
                        fontSize = 12.sp
                    )
                }
                if (vm.studyError.isNotBlank()) Text(vm.studyError, color = QuestColors.ErrorRose)
                TextButton(onClick = vm::closeStudy) { Text("Close") }
            }
        }
    }
}
