import 'package:flutter/material.dart';

class BrandConfig {
  static const String appName = 'DharRide';
  static const String taglineEn = 'Your Ride. Your Way.';
  static const String taglineMr = 'तुमची राइड, तुमच्या पसंतीची.';
  static const String subTaglineEn = "Dharashiv's Local Auto-Rickshaw Platform";
  static const String subTaglineMr = 'धाराशिवचे स्थानिक ऑटो-रिक्षा नेटवर्क';
  static const String targetCity = 'Dharashiv';

  // Logo & Branding Assets (consolidated to a single optimized asset)
  static const String appLogoAsset = 'assets/images/ic_app_icon.png';
  static const String appBrandLogoAsset = 'assets/images/ic_app_icon.png';
  static const String appSquareLogoAsset = 'assets/images/ic_app_icon.png';

  // Visual Palette
  static const Color backgroundWhite = Color(0xFFFFFFFF);
  static const Color surfaceLight = Color(0xFFF8F9FA);
  static const Color cardBorder = Color(0xFFE9ECEF);

  static const Color textPrimaryBlack = Color(0xFF111111);
  static const Color textSecondary = Color(0xFF555555);
  static const Color textMuted = Color(0xFF888888);

  // Yellow Accent
  static const Color accentYellow = Color(0xFFFFC107);
  static const Color accentYellowDark = Color(0xFFFFA000);
  static const Color accentYellowLight = Color(0xFFFFF3CD);

  // Feedback Colors
  static const Color successGreen = Color(0xFF2E7D32);
  static const Color warningAmber = Color(0xFFED6C02);
  static const Color restrainedRed = Color(0xFFD32F2F);
  static const Color infoBlue = Color(0xFF0288D1);

  // Business Parameters
  static const double commissionPercentage = 0.0;
  static const double defaultSuggestedFare = 20.0;
  static const double baseFarePerKm = 12.0;
  static const String supportPhone = '+91 98765 43210';
  static const String supportEmail = 'support@dharride.demo';
  static const String deepLinkMapsUrl = 'https://www.google.com/maps/search/?api=1&query=';
}
