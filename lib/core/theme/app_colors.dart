import 'package:flutter/material.dart';
import '../brand/brand_config.dart';

class AppColors {
  static const Color background = BrandConfig.backgroundWhite;
  static const Color surface = BrandConfig.surfaceLight;
  static const Color border = BrandConfig.cardBorder;

  static const Color textPrimary = BrandConfig.textPrimaryBlack;
  static const Color textSecondary = BrandConfig.textSecondary;
  static const Color textMuted = BrandConfig.textMuted;

  static const Color primary = BrandConfig.accentYellow;
  static const Color primaryDark = BrandConfig.accentYellowDark;
  static const Color primaryLight = BrandConfig.accentYellowLight;

  static const Color success = BrandConfig.successGreen;
  static const Color warning = BrandConfig.warningAmber;
  static const Color error = BrandConfig.restrainedRed;
  static const Color info = BrandConfig.infoBlue;

  // Dark Mode Palette
  static const Color darkBackground = Color(0xFF121212);
  static const Color darkSurface = Color(0xFF1E1E1E);
  static const Color darkSurfaceElevated = Color(0xFF262626);
  static const Color darkBorder = Color(0xFF333333);
  static const Color darkTextPrimary = Color(0xFFFFFFFF);
  static const Color darkTextSecondary = Color(0xFFB8B8B8);
  static const Color darkTextMuted = Color(0xFF8E8E8E);
}

extension DharRideThemeContext on BuildContext {
  bool get isDarkMode => Theme.of(this).brightness == Brightness.dark;
  Color get surfaceAdaptive => Theme.of(this).colorScheme.surface;
  Color get elevatedAdaptive =>
      isDarkMode ? AppColors.darkSurfaceElevated : BrandConfig.surfaceLight;
  Color get textPrimaryAdaptive => Theme.of(this).colorScheme.onSurface;
  Color get textSecondaryAdaptive =>
      isDarkMode ? AppColors.darkTextSecondary : AppColors.textSecondary;
  Color get textMutedAdaptive =>
      isDarkMode ? AppColors.darkTextMuted : AppColors.textMuted;
  Color get borderAdaptive =>
      isDarkMode ? AppColors.darkBorder : AppColors.border;
  Color get amberSurfaceAdaptive =>
      isDarkMode ? const Color(0xFF2B2410) : const Color(0xFFFFF8E1);
  Color get amberAccentAdaptive =>
      isDarkMode ? BrandConfig.accentYellow : BrandConfig.accentYellowDark;
  Color get successAdaptive =>
      isDarkMode ? const Color(0xFF81C784) : AppColors.success;
}
