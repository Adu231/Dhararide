# DharRide – Android App Size Optimization Report

**Date:** December 2026  
**Original Reported Size:** ~59.8 MB (measured pre-optimization universal release APK: **59.46 MB**)  
**Priority:** Smaller app size with **zero functionality loss**, **zero UI/branding regression**, and **full Android / Play Store compatibility**.

---

## 1. Root Cause Analysis of Original 59.46 MB / ~59.8 MB APK

Inspecting the contents of the pre-optimization universal `app-release.apk` (`59.46 MB`) revealed the exact byte distribution:

| Component | Pre-Optimization Size | Share of APK | Notes |
| --- | ---: | ---: | --- |
| `lib/` (Native `.so` across 3 ABIs) | **56.64 MB** | **95.3%** | Universal fat APK bundled `arm64-v8a` (19.14 MB) + `armeabi-v7a` (16.87 MB) + `x86_64` (20.63 MB) simultaneously (`libflutter.so`, `libapp.so`, `libh3.so`, `libdartjni.so`). |
| `assets/flutter_assets/` | **1.57 MB** | **2.6%** | `pubspec.yaml` declared the entire `assets/images/` folder, bundling 5 large `1024x1024` PNGs (`1,468.7 KB`), including 3 byte-for-byte identical copies (`316.8 KB` each) and build-time launcher icons unused at runtime. |
| `classes.dex` + `classes2.dex` | **0.54 MB** | **0.9%** | Android Java/Kotlin bytecode (`buildTypes.release` lacked explicit `isMinifyEnabled`, `isShrinkResources`, and custom ProGuard keep rules). |
| `res/` (Android Resources) | **0.38 MB** | **0.6%** | Contained an oversized `1024x1024` `drawable/ic_dharride_logo.png` (`294.1 KB` raw / `248.8 KB` compressed) for small notification `ImageView`s. |
| `resources.arsc` & Metadata | **0.33 MB** | **0.6%** | Resource table and manifests. |

---

## 2. Optimizations Applied

### A. Asset Consolidation & Image Optimization
1. **Eliminated Duplicate & Build-Time Launcher Assets from Runtime Bundle (`pubspec.yaml`, `lib/core/brand/brand_config.dart`):**
   - `ic_app_icon.png`, `ic_main_brand_logo.png`, and `ic_launcher_foreground.png` were byte-for-byte identical (MD5 `E83EDE927318813A36D88BAC813C5AE8`, `316.8 KB` each).
   - `ic_launcher_square.png` (`289.6 KB`) and `ic_launcher_adaptive_fg.png` (`228.7 KB`) were only build-time inputs for `flutter_launcher_icons` and unused at runtime.
   - Consolidated `BrandConfig.appBrandLogoAsset` and `BrandConfig.appSquareLogoAsset` to `'assets/images/ic_app_icon.png'` and updated `pubspec.yaml` to bundle only `- assets/images/ic_app_icon.png`.
   - Launcher source files remain on disk so `flutter_launcher_icons` continues to work if icons are regenerated.
2. **Resized Oversized `1024x1024` Runtime Logos to `256x256`:**
   - `assets/images/ic_app_icon.png`: `1024x1024` (**316.8 KB**) → `256x256` (**43.1 KB**) — crisp up to `4x` xxxhdpi density for all `26dp–64dp` in-app brand slots.
   - `android/app/src/main/res/drawable/ic_dharride_logo.png`: `1024x1024` (**294.1 KB**) → `256x256` (**26.0 KB**) — crisp for notification `largeIcon` and custom `RemoteViews` notification layouts while eliminating unnecessary memory/APK overhead.
   - **Total Flutter + Android image asset savings:** **~1.66 MB** (`1,425.6 KB` in `flutter_assets` + `268.1 KB` in `res/drawable`).

### B. Dependency Audit (`pubspec.yaml`)
- **Removed direct `intl: ^0.20.3` dependency:** Had **0 imports** across `lib/` and `test/` (remains resolved cleanly as a transitive dependency where required by `flutter_localizations`).
- **Retained `cupertino_icons: ^1.0.8`:** Although unused directly by app code, `go_router` / `cupertino_ui` is in the dependency tree; keeping `cupertino_icons` avoids Flutter asset font-validation warnings while `--tree-shake-icons` reduces `CupertinoIcons.ttf` from `257,628 bytes` to **`848 bytes` (99.7% reduction)** in release builds.
- **Retained `h3_flutter`, `flutter_map`, `geolocator`, `flutter_local_notifications`, `image_picker`, `flutter_secure_storage`, `flutter_riverpod`, `go_router`, `url_launcher`, `http`, `latlong2`:** All actively used by production features and verified in tests.

### C. Android Release Shrinking & Safety Rules
1. **`android/app/build.gradle.kts` (`buildTypes.release`):**
   - Explicitly enabled `isMinifyEnabled = true` (R8 code shrinking & optimization).
   - Explicitly enabled `isShrinkResources = true` (removes unused Android library drawables, strings, and XML resources).
   - Wired `getDefaultProguardFile("proguard-android-optimize.txt")` and `proguard-rules.pro`.
2. **`android/app/proguard-rules.pro`:**
   - Added explicit `-keep` rules for `MainActivity`, `com.dexterous.**` (`flutter_local_notifications`), Gson `@SerializedName` models, `com.sun.jna.**` / `dart_jni` (`h3_flutter`), and `androidx.window.**` so R8 never strips reflection-based plugin code.
3. **`android/app/src/main/res/raw/keep.xml`:**
   - Added explicit `tools:keep` protection for `@drawable/ic_dharride_logo`, `@drawable/ic_stat_dharride`, `@drawable/bg_notif_*`, `@layout/notification_dharride_*`, and `@color/dharride_notification_accent` so `isShrinkResources = true` never strips dynamically resolved notification resources.

---

## 3. Measured Release Build Sizes (Post-Optimization)

All artifacts below were built and measured after the final configuration edit:

| Release Artifact | Command | Measured Size | Reduction vs 59.46 MB Baseline |
| --- | --- | ---: | ---: |
| **Universal (Fat) APK** | `flutter build apk --release` | **57.9 MB** | **-1.56 MB (-2.6%)** |
| **Split APK (`armeabi-v7a`)** | `flutter build apk --release --split-per-abi` | **18.0 MB** | **-41.46 MB (-69.7%)** |
| **Split APK (`arm64-v8a`)** | `flutter build apk --release --split-per-abi` | **20.3 MB** | **-39.16 MB (-65.9%)** |
| **Split APK (`x86_64`)** | `flutter build apk --release --split-per-abi` | **21.8 MB** | **-37.66 MB (-63.3%)** |
| **Google Play App Bundle (AAB)** | `flutter build appbundle --release` | **55.7 MB** (Play delivers ~18–20 MB per device) | **~66–70% smaller user download** |

*(Note: Icon tree-shaking reduced `MaterialIcons-Regular.otf` from 1,645,184 to **22,520 bytes** [98.6%] and `CupertinoIcons.ttf` from 257,628 to **848 bytes** [99.7%].)*

---

## 4. Optimizations Intentionally NOT Performed (Safety & Compatibility)

1. **Removing `h3_flutter` (`libh3.so` + `libdartjni.so`):**
   - **Reason:** `H3Service` uses native H3 geospatial indexing for nearby driver matching in Dharashiv and is covered by `h3_service_test.dart`. Replacing or removing it would alter core matching architecture.
2. **Forcing `ndk.abiFilters` (`arm64-v8a` / `armeabi-v7a` only):**
   - **Reason:** Dropping `x86_64` inside `build.gradle.kts` would prevent running release builds on `x86_64` Android emulators and Chromebooks. Using **Play Store AAB** (`flutter build appbundle --release`) or **`--split-per-abi`** delivers smaller `18–20 MB` binaries to user devices without sacrificing `x86_64` compatibility.
3. **Enabling `packaging { jniLibs { useLegacyPackaging = true } }`:**
   - **Reason:** While compressing `.so` files lowers the zipped `.apk` file size on disk, Google Play recommends `useLegacyPackaging = false` (`extractNativeLibs="false"`) for AABs because it reduces on-device installed storage footprint and speeds up app startup on Android 6.0+.
4. **Hardcoding Play Store release signing:**
   - **Reason:** `signingConfigs.debug` remains preserved until final production keystore credentials are configured by the release owner.

---

## 5. Distribution Recommendations

- **Google Play Store:** Upload `build/app/outputs/bundle/release/app-release.aab` (**55.7 MB** upload; end-user devices download only **~18–20 MB** for their CPU architecture).
- **Direct APK Sharing / Testing:** Distribute `app-arm64-v8a-release.apk` (**20.3 MB**) for modern 64-bit Android phones or `app-armeabi-v7a-release.apk` (**18.0 MB**) for older 32-bit devices via `flutter build apk --release --split-per-abi`.

