# DharRide – Dark Mode UI Audit, Notification Redesign & Logo Shape Fixes

This document summarizes the visual, audio, and theme fixes applied across the DharRide Flutter app and native Android notification layer.

---

## 1. Notification Sounds Removed (Silent Channels)

- **Removed Custom Audio Assets:** Deleted all custom audio files from `android/app/src/main/res/raw/` (`dharride_auto_horn.wav`, `dharride_ride_accepted_horn.mp3`).
- **Removed Sound Playback Handlers:** Removed `previewHornSound`, `playRideAcceptedHorn`, `playRideAcceptedHornOnce`, and `MediaPlayer` instances from `MainActivity.kt`, `local_notification_service.dart`, `ride_accepted_overlay.dart`, and `notification_settings_screen.dart`.
- **Silent Channel Migration:** Migrated Android notification channels to silent versioned IDs and deleted all legacy sound-enabled channels on initialization so Android does not retain old cached sounds:
  - `dharride_rides_silent_v4` (`IMPORTANCE_HIGH`, silent)
  - `dharride_alerts_silent_v4` (`IMPORTANCE_DEFAULT`, silent)
  - `dharride_ride_accepted_silent_v2` (`IMPORTANCE_HIGH`, silent)
- All notifications remain fully functional with their existing layouts, Marathi/English content, and action buttons, but play silently.

---

## 2. Circular DharRide Logo Fixes

- **Android Notification Logo (`android/app/src/main/res/drawable/ic_dharride_logo.png`):** Circularized the 1024×1024 asset with an anti-aliased transparent circular alpha mask so `ImageView` inside `bg_notif_logo_circle` and `largeIcon` render cleanly as circles without square white corners.
- **Flutter Circular Logo Widgets:** Wrapped `Image.asset(BrandConfig.appLogoAsset)` in `ClipOval` with `BoxFit.cover` inside:
  - `lib/core/widgets/auto_rickshaw_icon.dart` (`AutoRickshawIcon`)
  - `lib/features/notifications/widgets/notification_card.dart`
  - `lib/features/customer/customer_notifications_screen.dart`
- **Small Notification Icon:** Kept `ic_stat_dharride` monochrome as required by Android platform guidelines.

---

## 3. Android Notification Dark Mode & Light Mode

- Added semantic color tokens in `android/app/src/main/res/values/colors.xml` (Light Mode) and `android/app/src/main/res/values-night/colors.xml` (Dark Mode):
  - **Light Mode:** `#111111` primary text, `#4B5563` secondary text, `#F8F9FA` details card, `#FFFFFF` secondary button, `#111111` fare pill with `#FFC107` text.
  - **Dark Mode:** `#FFFFFF` primary text, `#D1D5DB` secondary text, `#1F242D` details card with `#374151` border, `#1F242D` secondary button with `#FFFFFF` text and `#FFC107` border, `#FFC107` fare pill with `#111111` text.
- Updated `notification_dharride_collapsed.xml`, `notification_dharride_expanded.xml`, `bg_notif_card.xml`, `bg_notif_btn_secondary.xml`, and `bg_notif_fare_pill.xml` to reference `@color/notif_*` tokens.
- **Android Platform Limitation:** Outer notification container, system app header row, and expand chevron remain controlled by Android / OEM SystemUI (`NotificationCompat.DecoratedCustomViewStyle`).

---

## 4. Flutter App Dark Mode Support

- **Dark Theme Definition:** Added `AppColors` dark palette and `AppTheme.darkTheme` in `lib/core/theme/app_theme.dart` (`#121212` background, `#1E1E1E` surface, `#333333` borders, `#FFC107` primary yellow, `#FFFFFF` primary text).
- **System Theme Wiring:** Enabled `darkTheme: AppTheme.darkTheme` and `themeMode: ThemeMode.system` in `lib/main.dart`.
- **Theme-Aware Surfaces Updated:**
  - `lib/core/widgets/responsive_container.dart` (all screen scaffolds)
  - `lib/features/customer/customer_shell.dart` and `lib/features/driver/driver_shell.dart` (bottom navigation bars)
  - `lib/core/widgets/ride_accepted_overlay.dart` and `lib/core/widgets/app_update_dialog.dart`
  - `lib/features/notifications/widgets/notification_card.dart`

