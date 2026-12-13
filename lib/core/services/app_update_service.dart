import 'dart:io' show Platform;
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../data/models/app_update_config.dart';
import '../../data/repositories/api_repository_support.dart';
import '../network/api_client.dart';
import '../network/auth_token_refresher.dart';

/// Result of evaluating an [AppUpdateConfig] against the installed app version.
class AppUpdateEvaluation {
  final InstalledAppVersion installed;
  final AppUpdateConfig config;
  final AppUpdateRequirement requirement;

  const AppUpdateEvaluation({
    required this.installed,
    required this.config,
    required this.requirement,
  });

  bool get shouldPrompt => requirement != AppUpdateRequirement.none;
  bool get isMandatory => requirement == AppUpdateRequirement.mandatory;
  bool get isOptional => requirement == AppUpdateRequirement.optional;
}

/// Abstract configuration source so a real backend API client can be plugged in
/// later without modifying any UI or evaluation logic.
abstract class AppUpdateConfigSource {
  Future<AppUpdateConfig?> fetchUpdateConfig();
}

/// Default frontend-only source. Returns `null` (update check disabled) until
/// backend integration is implemented, ensuring users are never blocked by
/// hardcoded sample data.
class LocalNoOpAppUpdateSource implements AppUpdateConfigSource {
  const LocalNoOpAppUpdateSource();

  @override
  Future<AppUpdateConfig?> fetchUpdateConfig() async => null;
}

/// API-backed [AppUpdateConfigSource] using the centralized [ApiClient].
///
/// Fails explicitly with `ApiErrorType.backendNotConfigured` when the backend
/// base URL or [endpointPath] contract is not yet configured—never falls back
/// to mock/sample configurations.
class ApiAppUpdateConfigSource implements AppUpdateConfigSource {
  static const String _envUpdatePath =
      String.fromEnvironment('DHARRIDE_APP_UPDATE_PATH');

  final ApiClient apiClient;
  final String? endpointPath;

  const ApiAppUpdateConfigSource({
    required this.apiClient,
    this.endpointPath,
  });

  String? get _resolvedPath {
    final explicit = endpointPath?.trim();
    if (explicit != null && explicit.isNotEmpty) return explicit;
    final fromEnv = _envUpdatePath.trim();
    return fromEnv.isNotEmpty ? fromEnv : null;
  }

  @override
  Future<AppUpdateConfig?> fetchUpdateConfig() async {
    return executeApiContractCall<AppUpdateConfig?>(
      apiClient: apiClient,
      endpointPath: _resolvedPath,
      call: (path) async {
        final response = await apiClient.get<AppUpdateConfig>(
          path,
          authPolicy: ApiAuthPolicy.public,
          decoder: (json) {
            if (json == null) {
              return const AppUpdateConfig(
                latestVersionName: '1.0.0',
                latestVersionCode: 1,
                minSupportedVersionCode: 1,
                updateType: AppUpdateType.optional,
                title: 'New Update Available',
                description: '',
                releaseNotes: '',
                enabled: false,
              );
            }
            return decodeJsonModelObject(json, AppUpdateConfig.fromJson);
          },
        );
        return response.data;
      },
    );
  }
}

/// Outcome of invoking the Google Play In-App Update preparation hook.
enum PlayUpdateTriggerStatus {
  /// Google Play In-App Updates SDK / backend is not yet connected.
  integrationPending,

  /// Future status when Play Core / Play Store flow is launched.
  launched,
}

/// Clean, reusable service for DharRide app version inspection, update evaluation,
/// temporary frontend UI preview, and future Google Play In-App Updates wiring.
class AppUpdateService {
  static const MethodChannel _channel = MethodChannel('com.dharride/app_update');

  /// Fallback version matching pubspec.yaml (`version: 1.0.0+1`).
  static const InstalledAppVersion defaultInstalledVersion = InstalledAppVersion(
    versionName: '1.0.0',
    versionCode: 1,
  );

  final AppUpdateConfigSource configSource;

  const AppUpdateService({
    this.configSource = const LocalNoOpAppUpdateSource(),
  });

  /// Reads the installed Android `versionName` and `versionCode` via native
  /// `PackageManager`, falling back safely on non-Android platforms or tests.
  Future<InstalledAppVersion> getInstalledVersion() async {
    if (kIsWeb || !Platform.isAndroid) {
      return defaultInstalledVersion;
    }
    try {
      final result = await _channel.invokeMapMethod<String, dynamic>(
        'getInstalledAppVersion',
      );
      if (result == null) return defaultInstalledVersion;
      final name = (result['versionName'] as String?)?.trim();
      final code = (result['versionCode'] as num?)?.toInt();
      return InstalledAppVersion(
        versionName: (name != null && name.isNotEmpty)
            ? name
            : defaultInstalledVersion.versionName,
        versionCode: code ?? defaultInstalledVersion.versionCode,
      );
    } catch (e) {
      debugPrint('AppUpdateService.getInstalledVersion fallback: $e');
      return defaultInstalledVersion;
    }
  }

  /// Evaluates whether an update is required using version code comparisons.
  AppUpdateEvaluation evaluateUpdate(
    InstalledAppVersion installed,
    AppUpdateConfig config,
  ) {
    if (!config.enabled) {
      return AppUpdateEvaluation(
        installed: installed,
        config: config,
        requirement: AppUpdateRequirement.none,
      );
    }

    // Any build strictly below minimum supported version code is always mandatory.
    if (installed.versionCode < config.minSupportedVersionCode) {
      return AppUpdateEvaluation(
        installed: installed,
        config: config,
        requirement: AppUpdateRequirement.mandatory,
      );
    }

    if (installed.versionCode < config.latestVersionCode) {
      final requirement = config.updateType == AppUpdateType.mandatory
          ? AppUpdateRequirement.mandatory
          : AppUpdateRequirement.optional;
      return AppUpdateEvaluation(
        installed: installed,
        config: config,
        requirement: requirement,
      );
    }

    return AppUpdateEvaluation(
      installed: installed,
      config: config,
      requirement: AppUpdateRequirement.none,
    );
  }

  /// Checks the configured [AppUpdateConfigSource] and evaluates against the
  /// currently installed version.
  Future<AppUpdateEvaluation?> checkForUpdate() async {
    final config = await configSource.fetchUpdateConfig();
    if (config == null) return null;
    final installed = await getInstalledVersion();
    return evaluateUpdate(installed, config);
  }

  /// Preparation hook for Google Play In-App Updates (`in_app_update` / Play Core).
  ///
  /// Currently returns [PlayUpdateTriggerStatus.integrationPending] because
  /// Google Play Store distribution & Play Core integration are not yet connected.
  /// Never fakes update success or downloads APKs from unofficial sources.
  Future<PlayUpdateTriggerStatus> triggerGooglePlayUpdate(
    AppUpdateConfig config,
  ) async {
    // TODO(backend+playstore): Integrate Google Play In-App Updates API here:
    // - Mandatory: AppUpdateManager.startImmediateUpdateFlow(...)
    // - Optional:  AppUpdateManager.startFlexibleUpdateFlow(...)
    return PlayUpdateTriggerStatus.integrationPending;
  }

  /// Controlled sample configuration for frontend UI preview ONLY (Optional).
  static AppUpdateConfig sampleOptionalPreviewConfig() {
    return const AppUpdateConfig(
      latestVersionName: '1.0.2',
      latestVersionCode: 3,
      minSupportedVersionCode: 1,
      updateType: AppUpdateType.optional,
      title: 'New Update Available',
      description:
          'A new DharRide update is ready with smoother live map tracking, faster ride alerts, and stability improvements.',
      releaseNotes:
          '• Faster pickup & drop route rendering\n• Custom DharRide auto-rickshaw notification horn\n• Improved ride status updates and bug fixes',
      enabled: true,
      isPreview: true,
    );
  }

  /// Controlled sample configuration for frontend UI preview ONLY (Mandatory).
  static AppUpdateConfig sampleMandatoryPreviewConfig() {
    return const AppUpdateConfig(
      latestVersionName: '1.1.0',
      latestVersionCode: 5,
      minSupportedVersionCode: 4,
      updateType: AppUpdateType.mandatory,
      title: 'New Update Available',
      description:
          'Please update DharRide to the latest version to continue booking and managing auto-rickshaw rides safely.',
      releaseNotes:
          '• Required ride-flow & security upgrades\n• Improved fare calculation & trip tracking\n• Critical performance fixes for Android',
      enabled: true,
      isPreview: true,
    );
  }
}

final appUpdateConfigSourceProvider = Provider<AppUpdateConfigSource>((ref) {
  final mode = ref.watch(repositoryDataSourceModeProvider);
  if (mode == RepositoryDataSourceMode.api) {
    return ApiAppUpdateConfigSource(apiClient: ref.watch(apiClientProvider));
  }
  return const LocalNoOpAppUpdateSource();
});

final appUpdateServiceProvider = Provider<AppUpdateService>((ref) {
  final configSource = ref.watch(appUpdateConfigSourceProvider);
  return AppUpdateService(configSource: configSource);
});

