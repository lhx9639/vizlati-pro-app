plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.vizlati.pro"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.vizlati.pro"
        minSdk = 26
        targetSdk = 34
        versionCode = 60
        versionName = "6.0"
    }

    signingConfigs {
        create("release") {
            storeFile = file("keystore/vizlati_release.p12")
            storePassword = "VizlatiPro2026"
            keyAlias = "vizlati_key"
            keyPassword = "VizlatiPro2026"
        }
    }

    buildTypes {
        getByName("debug") {
            signingConfig = signingConfigs.getByName("release")
        }
        getByName("release") {
            isMinifyEnabled = false
            isShrinkResources = false
            signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    lint {
        checkReleaseBuilds = false
        abortOnError = false
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.activity:activity-ktx:1.9.2")
}
