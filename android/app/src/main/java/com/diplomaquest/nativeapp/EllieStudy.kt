package com.diplomaquest.nativeapp

import androidx.compose.foundation.background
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
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.diplomaquest.nativeapp.ui.theme.DisplayFontFamily
import com.diplomaquest.nativeapp.ui.theme.EllieMascot
import com.diplomaquest.nativeapp.ui.theme.PixelFontFamily
import com.diplomaquest.nativeapp.ui.theme.QuestColors
import org.json.JSONArray
import org.json.JSONObject

@Composable
internal fun EllieStudyDialog(vm: QuestViewModel) {
    val module = vm.studyModule ?: return
    var mode by rememberSaveable { mutableStateOf("chat") }
    var question by rememberSaveable { mutableStateOf("") }
    val quiz = vm.studyQuiz
    val quizId = quiz?.optString("quiz_id") ?: ""
    val questions = quiz?.optJSONArray("questions")?.objects() ?: emptyList()
    val answers = remember(quizId) { mutableStateListOf<Int?>().apply { repeat(questions.size) { add(null) } } }
    Dialog(onDismissRequest = vm::closeStudy, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(
            color = Color.Transparent,
            shape = RoundedCornerShape(20.dp),
            modifier =
                Modifier
                    .fillMaxWidth(0.94f)
                    .background(
                        Brush.verticalGradient(listOf(QuestColors.Glass, QuestColors.GlassDeep)),
                        RoundedCornerShape(20.dp)
                    ).border(1.dp, QuestColors.GlassLineGold, RoundedCornerShape(20.dp))
        ) {
            Column(
                Modifier.verticalScroll(rememberScrollState()).padding(18.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    EllieMascot("thinking", Modifier.size(58.dp), "Ellie is ready to help with this lesson")
                    Column(Modifier.weight(1f)) {
                        Text("ELLIE STUDY", fontFamily = PixelFontFamily, fontSize = 9.sp, color = QuestColors.Gold)
                        Text(module.optString("module"), fontFamily = DisplayFontFamily, color = QuestColors.LockFg, fontWeight = FontWeight.Bold, fontSize = 17.sp)
                    }
                }
                Text(
                    "${module.optString("course")} · ${module.optString("learn")}",
                    color = QuestColors.Muted,
                    fontSize = 12.sp
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf("chat" to "CHAT", "explain" to "EXPLAIN", "quiz" to "QUIZ").forEach { (value, label) ->
                        TextButton(
                            enabled = !vm.studyBusy,
                            onClick = {
                                mode = value
                                vm.clearStudyOutput()
                            },
                            modifier = Modifier.testTag("study-mode-$value")
                        ) {
                            Text(
                                label,
                                color = if (mode == value) QuestColors.Gold else QuestColors.Muted,
                                fontWeight = if (mode == value) FontWeight.Bold else FontWeight.Normal
                            )
                        }
                    }
                }
                when (mode) {
                    "explain" -> {
                        Button(
                            enabled = !vm.studyBusy,
                            onClick = vm::explainStudy,
                            modifier = Modifier.fillMaxWidth().testTag("study-explain")
                        ) { Text(if (vm.studyBusy) "Ellie is thinking…" else "Get walkthrough") }
                    }

                    "quiz" -> {
                        StudyQuizPanel(vm, questions, answers)
                    }

                    else -> {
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
                    }
                }
                if (vm.studyBusy) LinearProgressIndicator(Modifier.fillMaxWidth().semantics { stateDescription = "Ellie is writing" })
                if (mode != "quiz" && vm.studyAnswer.isNotBlank()) {
                    StudyAnswer(vm, mode, if (mode == "chat") question.ifBlank { "Chat with Ellie" } else "Explain ${module.optString("module")}")
                }
                if (mode == "quiz") StudyQuizResult(vm)
                if (vm.studyError.isNotBlank()) Text(vm.studyError, color = QuestColors.ErrorRose)
                TextButton(onClick = vm::closeStudy) { Text("Close") }
            }
        }
    }
}

@Composable
private fun StudyQuizPanel(
    vm: QuestViewModel,
    questions: List<JSONObject>,
    answers: MutableList<Int?>
) {
    if (questions.isEmpty()) {
        Button(
            enabled = !vm.studyBusy,
            onClick = vm::generateStudyQuiz,
            modifier = Modifier.fillMaxWidth().testTag("study-quiz-generate")
        ) { Text(if (vm.studyBusy) "Ellie is thinking…" else "Generate quiz") }
        return
    }
    questions.forEachIndexed { index, question ->
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("${index + 1}. ${question.string("question")}", color = QuestColors.Cream, fontWeight = FontWeight.SemiBold)
            val options = question.optJSONArray("options")
            for (optionIndex in 0 until (options?.length() ?: 0)) {
                val label = options?.optString(optionIndex) ?: ""
                OutlinedButton(
                    enabled = vm.studyQuizResult == null && !vm.working,
                    onClick = { answers[index] = optionIndex },
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text("${if (answers.getOrNull(index) == optionIndex) "✓ " else ""}$label")
                }
            }
        }
    }
    val ready = answers.size == questions.size && answers.all { it != null }
    Button(
        enabled = ready && vm.studyQuizResult == null && !vm.working,
        onClick = {
            val payload = JSONArray()
            answers.forEach { payload.put(it ?: -1) }
            vm.submitStudyQuiz(payload)
        },
        modifier = Modifier.fillMaxWidth().testTag("study-quiz-submit")
    ) { Text(if (vm.working) "Scoring…" else "Submit quiz") }
    TextButton(enabled = vm.studyQuizResult == null && !vm.studyBusy, onClick = vm::generateStudyQuiz) { Text("New quiz") }
}

@Composable
private fun StudyAnswer(
    vm: QuestViewModel,
    mode: String,
    prompt: String
) {
    Text("ELLIE SAYS", fontFamily = PixelFontFamily, fontSize = 10.sp, color = QuestColors.Mint)
    Text(vm.studyAnswer, color = QuestColors.Cream, fontSize = 15.sp, lineHeight = 22.sp)
    Text(
        "Practice here reinforces your course. Official credit still needs reviewed school evidence.",
        color = QuestColors.Muted,
        fontSize = 12.sp
    )
    TextButton(enabled = !vm.working, onClick = { vm.saveStudyNote(mode, prompt, vm.studyAnswer) }) { Text("Save note") }
}

@Composable
private fun StudyQuizResult(vm: QuestViewModel) {
    val result = vm.studyQuizResult ?: return
    Text("QUIZ RESULT", fontFamily = PixelFontFamily, fontSize = 10.sp, color = QuestColors.Mint)
    Text("${result.int("score")}/${result.int("total")} • +${result.int("xp")} XP • +${result.int("coins")} coins", color = QuestColors.Gold, fontWeight = FontWeight.Bold)
    result.optJSONArray("results")?.objects()?.forEachIndexed { index, item ->
        Text("${index + 1}. ${if (item.optBoolean("correct")) "Correct" else "Missed"} — ${item.optString("explanation")}", color = QuestColors.Cream, fontSize = 13.sp)
    }
    Text(
        "Practice here reinforces your course. Official credit still needs reviewed school evidence.",
        color = QuestColors.Muted,
        fontSize = 12.sp
    )
    TextButton(enabled = !vm.working, onClick = {
        val lines = result.optJSONArray("results")?.objects()?.mapIndexed { index, item -> "${index + 1}. ${if (item.optBoolean("correct")) "Correct" else "Missed"} — ${item.optString("explanation")}" } ?: emptyList()
        vm.saveStudyNote("quiz", "Quiz ${result.int("score")}/${result.int("total")}", "${result.int("score")}/${result.int("total")} • +${result.int("xp")} XP • +${result.int("coins")} coins\n" + lines.joinToString("\n"))
    }) { Text("Save note") }
}
