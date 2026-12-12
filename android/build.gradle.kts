buildscript {
    repositories { google(); mavenCentral() }
    dependencies {
        // AGP 9 ships built-in Kotlin support; this pins the Kotlin Gradle plugin
        // above AGP's bundled minimum so the Compose compiler plugin matches.
        classpath("org.jetbrains.kotlin:kotlin-gradle-plugin:2.5.0")
    }
}
plugins {
    id("com.android.application") version "9.5.3" apply false
    id("org.jetbrains.kotlin.plugin.compose") version "2.5.0" apply false
}
