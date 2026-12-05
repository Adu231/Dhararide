/// Update enforcement level configured from Admin Panel / backend.
enum AppUpdateType {
  mandatory,
  optional;

  static AppUpdateType fromString(String? value) {
    switch (value?.toLowerCase().trim()) {
      case 'mandatory':
        return AppUpdateType.mandatory;
      case 'optional':
      default:
        return AppUpdateType.optional;
    }
  }
}

/// Evaluated update requirement after comparing [InstalledAppVersion] with [AppUpdateConfig].
enum AppUpdateRequirement {
  none,
  optional,
  mandatory,
}

/// Represents the currently installed Android/Flutter app version.
class InstalledAppVersion {
  final String versionName;
  final int versionCode;

  const InstalledAppVersion({
    required this.versionName,
    required this.versionCode,
  });
}

/// Update configuration model designed to map directly to future backend JSON responses.
class AppUpdateConfig {
  final String latestVersionName;
  final int latestVersionCode;
  final int minSupportedVersionCode;
  final AppUpdateType updateType;
  final String title;
  final String description;
  final String releaseNotes;
  final bool enabled;
  final bool isPreview;

  const AppUpdateConfig({
    required this.latestVersionName,
    required this.latestVersionCode,
    required this.minSupportedVersionCode,
    required this.updateType,
    required this.title,
    required this.description,
    required this.releaseNotes,
    required this.enabled,
    this.isPreview = false,
  });

  factory AppUpdateConfig.fromJson(
    Map<String, dynamic> json, {
    bool isPreview = false,
  }) {
    return AppUpdateConfig(
      latestVersionName: (json['latestVersionName'] as String?)?.trim() ?? '1.0.0',
      latestVersionCode: (json['latestVersionCode'] as num?)?.toInt() ?? 1,
      minSupportedVersionCode:
          (json['minSupportedVersionCode'] as num?)?.toInt() ?? 1,
      updateType: AppUpdateType.fromString(json['updateType'] as String?),
      title: (json['title'] as String?)?.trim().isNotEmpty == true
          ? (json['title'] as String).trim()
          : 'New Update Available',
      description: (json['description'] as String?)?.trim() ?? '',
      releaseNotes: (json['releaseNotes'] as String?)?.trim() ?? '',
      enabled: json['enabled'] as bool? ?? false,
      isPreview: isPreview,
    );
  }

  Map<String, dynamic> toJson() {
    return {
      'latestVersionName': latestVersionName,
      'latestVersionCode': latestVersionCode,
      'minSupportedVersionCode': minSupportedVersionCode,
      'updateType': updateType.name,
      'title': title,
      'description': description,
      'releaseNotes': releaseNotes,
      'enabled': enabled,
    };
  }
}

