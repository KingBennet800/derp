plugins {
    id("com.android.application")
}

// Derp's version comes from the repo's VERSION file, like the desktop installers.
val derpVersion = rootDir.resolve("../VERSION").readText().trim()
val (major, minor, patch) = derpVersion.split(".").map { it.toInt() }
// Derp's shared assets, copied in at build time by prepare_assets.py.
val generated = "build/generated/derp"

android {
    namespace = "io.github.kingbennet800.derp"
    // GeckoView needs API 37.2 to compile against; the app still targets 36.
    compileSdk {
        version = release(37) {
            minorApiLevel = 2
        }
    }

    defaultConfig {
        applicationId = "io.github.kingbennet800.derp"
        minSdk = 26
        targetSdk = 36
        // Room for 999 patch releases (the weekly engine updates add up): 2.3.1 was 20301,
        // so the codes only go up from here.
        versionCode = major * 1_000_000 + minor * 1000 + patch
        versionName = derpVersion
    }

    // Release builds are signed with Derp's key when CI provides it
    // (DERP_KEYSTORE etc.); otherwise with the debug key, for testing.
    val releaseKey = System.getenv("DERP_KEYSTORE")
    signingConfigs {
        if (releaseKey != null) {
            create("derp") {
                storeFile = file(releaseKey)
                storeType = "pkcs12"
                storePassword = System.getenv("DERP_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("DERP_KEY_ALIAS") ?: "derp"
                keyPassword = System.getenv("DERP_KEYSTORE_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName(if (releaseKey != null) "derp" else "debug")
        }
    }

    // One APK per processor family keeps each download small.
    splits {
        abi {
            isEnable = true
            reset()
            include("arm64-v8a", "armeabi-v7a", "x86_64")
            isUniversalApk = false
        }
    }

    // Compress the engine's libraries in the APK (Android unpacks them once at
    // install): it halves the download.
    packaging {
        jniLibs {
            useLegacyPackaging = true
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        buildConfig = true
    }

    sourceSets.getByName("main") {
        assets.srcDir("$generated/assets")
        res.srcDir("$generated/res")
    }

    lint {
        checkReleaseBuilds = false
        abortOnError = false
    }
}

// The engine: the GeckoView release in android/geckoview-version.txt, which
// the weekly "Engine update" workflow moves to Mozilla's newest (or pass
// -PgeckoviewVersion=… to build with another).
val geckoview = (findProperty("geckoviewVersion") as String?)?.takeIf { it.isNotBlank() }
    ?: rootDir.resolve("geckoview-version.txt").readText().trim()

dependencies {
    implementation("org.mozilla.geckoview:geckoview:$geckoview")
    // Draws your dork (SVG) for the toolbar.
    implementation("com.caverock:androidsvg-aar:1.4")
    // Scanning your computer's pairing code in Derp (ZXing: open source, no Google services).
    implementation("com.journeyapps:zxing-android-embedded:4.3.0")
    testImplementation("junit:junit:4.13.2")
    // (Unit tests run on the computer, without Android's own org.json.)
    testImplementation("org.json:json:20240303")
}

// Derp's logo, wordmark and dork drawing code, from the rest of the repo.
val prepareDerpAssets by tasks.registering(Exec::class) {
    val script = rootDir.resolve("prepare_assets.py")
    inputs.file(script)
    inputs.file(rootDir.resolve("../src/features/DerpDork.sys.mjs"))
    inputs.dir(rootDir.resolve("../brand"))
    inputs.dir(rootDir.resolve("../src/features/doodle-look"))
    inputs.dir(rootDir.resolve("../src/features/page-memory"))
    outputs.dir(generated)
    commandLine("python3", script.path, file(generated).path)
}

tasks.named("preBuild") {
    dependsOn(prepareDerpAssets)
}
