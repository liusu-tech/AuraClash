import java.io.File
import java.util.Properties
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("rust")
}

val tauriProperties = Properties().apply {
    val propFile = file("tauri.properties")
    if (propFile.exists()) {
        propFile.inputStream().use { load(it) }
    }
}

val keystoreProperties = Properties()
val keystoreFile = rootProject.file("keystore.properties")
val hasKeystore = keystoreFile.isFile
if (hasKeystore) {
    keystoreFile.inputStream().use { keystoreProperties.load(it) }
}

fun resolveNdkVersion(): String {
    System.getenv("NDK_HOME")?.trim()?.takeIf { it.isNotEmpty() }?.let { return File(it).name }
    val sdk = System.getenv("ANDROID_HOME") ?: System.getenv("ANDROID_SDK_ROOT")
    if (!sdk.isNullOrBlank()) {
        val picked = File(sdk, "ndk").listFiles()?.filter { it.isDirectory }?.maxOfOrNull { it.name }
        if (!picked.isNullOrBlank()) return picked
    }
    return "28.2.13676358"
}

android {
    compileSdk = 36
    ndkVersion = resolveNdkVersion()
    namespace = "io.github.auraclash"
    defaultConfig {
        manifestPlaceholders["usesCleartextTraffic"] = "false"
        applicationId = "io.github.auraclash"
        minSdk = 26
        targetSdk = 36
        versionCode = tauriProperties.getProperty("tauri.android.versionCode", "1").toInt()
        versionName = tauriProperties.getProperty("tauri.android.versionName", "1.0")
        ndk {
            abiFilters += listOf("arm64-v8a")
        }
    }
    if (hasKeystore) {
        signingConfigs {
            create("release") {
                val storePath = keystoreProperties.getProperty("storeFile", "")
                storeFile = File(storePath).let { if (it.isAbsolute) it else rootProject.file(storePath) }
                storePassword = keystoreProperties.getProperty("password", "")
                keyAlias = keystoreProperties.getProperty("keyAlias", "")
                keyPassword = keystoreProperties.getProperty("password", "")
            }
        }
    }
    packaging {
        jniLibs {
            // 安装时解压到 nativeLibraryDir，Android 10+ 才允许直接执行 libauracore.so
            useLegacyPackaging = true
            keepDebugSymbols += "**/libauracore.so"
        }
    }
    buildTypes {
        getByName("debug") {
            manifestPlaceholders["usesCleartextTraffic"] = "true"
            isDebuggable = true
            isJniDebuggable = true
            isMinifyEnabled = false
            packaging {
                jniLibs.keepDebugSymbols.add("*/arm64-v8a/*.so")
                jniLibs.keepDebugSymbols.add("*/armeabi-v7a/*.so")
                jniLibs.keepDebugSymbols.add("*/x86/*.so")
                jniLibs.keepDebugSymbols.add("*/x86_64/*.so")
            }
        }
        getByName("release") {
            if (hasKeystore) {
                signingConfig = signingConfigs.getByName("release")
            }
            optimization {
                enable = true
            }
            proguardFiles(
                *fileTree(".") {
                    include("**/*.pro")
                    exclude("build/**")
                }.files.toTypedArray()
            )
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_1_8
        targetCompatibility = JavaVersion.VERSION_1_8
    }
    buildFeatures {
        buildConfig = true
    }
}

kotlin {
    compilerOptions {
        jvmTarget = JvmTarget.JVM_1_8
    }
}

rust {
    rootDirRel = "../../../"
}

dependencies {
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("androidx.appcompat:appcompat:1.7.1")
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.lifecycle:lifecycle-process:2.10.0")
    testImplementation("junit:junit:4.13.2")
    androidTestImplementation("androidx.test.ext:junit:1.1.4")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.5.0")
}

apply(from = file("tauri.build.gradle.kts"))
