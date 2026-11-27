package com.diplomaquest.nativeapp

import android.app.Application
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performTextInput
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.diplomaquest.nativeapp.ui.theme.DiplomaQuestTheme
import org.json.JSONObject
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class EllieStudyDialogTest {
    @get:Rule val composeRule = createComposeRule()

    private fun viewModel() =
        QuestViewModel(
            InstrumentationRegistry.getInstrumentation().targetContext.applicationContext as Application
        )

    @Test
    fun dialogShowsLessonContextAndWaitsForAQuestion() {
        val vm = viewModel()
        vm.openStudy(
            JSONObject().put("name", "English Composition"),
            JSONObject()
                .put("name", "Thesis statements")
                .put("learn", "Turn a topic into a claim")
                .put("mastery", "Write one arguable sentence"),
            index = 0
        )
        composeRule.setContent { DiplomaQuestTheme { EllieStudyDialog(vm) } }
        composeRule.onNodeWithText("ELLIE STUDY").assertIsDisplayed()
        composeRule.onNodeWithText("Thesis statements").assertIsDisplayed()
        composeRule.onNodeWithText("English Composition · Turn a topic into a claim").assertIsDisplayed()
        composeRule.onNodeWithTag("study-ask").assertIsNotEnabled()
        composeRule.onNodeWithText("What should Ellie explain?").performTextInput("How do I start?")
        composeRule.onNodeWithTag("study-ask").assertIsDisplayed().assertIsEnabled()
    }
}
