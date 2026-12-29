import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("org.jetbrains.kotlin.jvm")
}

java {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
}
kotlin { compilerOptions { jvmTarget.set(JvmTarget.JVM_17) } }

dependencies {
    implementation("org.jsoup:jsoup:1.18.3")
    // Na Androidzie org.json jest częścią systemu.
    compileOnly("org.json:json:20240303")
    testImplementation("org.json:json:20240303")
    testImplementation(kotlin("test"))
}

tasks.test { useJUnitPlatform() }

// Sprawdzenie na żywo, czy strony nadal mają znany układ: ./gradlew -PcoreOnly :core:liveCheck
tasks.register<JavaExec>("liveCheck") {
    classpath = sourceSets["test"].runtimeClasspath
    mainClass.set("pl.szczoorek.taniedzialki.core.LiveCheckKt")
}
