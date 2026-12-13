import 'package:flutter/foundation.dart';

/// Runtime environment selected for API base URL resolution.
enum ApiEnvironment {
  development,
  production,
}

/// Environment-driven API configuration for the DharRide Flutter app.
///
/// Base URLs are injected at build/run time via `--dart-define` without
/// bundling fallback secrets, credentials, or fake production endpoints:
/// - `DHARRIDE_API_BASE_URL` (explicit override for any environment)
/// - `DHARRIDE_DEV_API_BASE_URL` (used in debug/development mode)
/// - `DHARRIDE_PROD_API_BASE_URL` (used in release/production mode)
/// - `DHARRIDE_AUTH_REFRESH_PATH` (optional relative refresh endpoint path; empty until configured)
/// - `DHARRIDE_ENV` (`development` or `production`)
@immutable
class ApiConfig {
  static const String _envBaseUrl = String.fromEnvironment('DHARRIDE_API_BASE_URL');
  static const String _envDevBaseUrl = String.fromEnvironment('DHARRIDE_DEV_API_BASE_URL');
  static const String _envProdBaseUrl = String.fromEnvironment('DHARRIDE_PROD_API_BASE_URL');
  static const String _envRefreshPath = String.fromEnvironment('DHARRIDE_AUTH_REFRESH_PATH');
  static const String _envMode = String.fromEnvironment('DHARRIDE_ENV');

  static const Duration defaultRequestTimeout = Duration(seconds: 15);

  final ApiEnvironment environment;
  final String developmentBaseUrl;
  final String productionBaseUrl;
  final String overrideBaseUrl;
  final String refreshEndpointPath;
  final Duration timeout;

  const ApiConfig({
    required this.environment,
    this.developmentBaseUrl = '',
    this.productionBaseUrl = '',
    this.overrideBaseUrl = '',
    this.refreshEndpointPath = '',
    this.timeout = defaultRequestTimeout,
  });

  /// Builds configuration from compile-time `--dart-define` environment values.
  factory ApiConfig.fromEnvironment() {
    final normalizedMode = _envMode.trim().toLowerCase();
    final ApiEnvironment env;
    if (normalizedMode == 'production' || normalizedMode == 'prod') {
      env = ApiEnvironment.production;
    } else if (normalizedMode == 'development' || normalizedMode == 'dev') {
      env = ApiEnvironment.development;
    } else {
      env = kReleaseMode ? ApiEnvironment.production : ApiEnvironment.development;
    }

    return ApiConfig(
      environment: env,
      developmentBaseUrl: _envDevBaseUrl.trim(),
      productionBaseUrl: _envProdBaseUrl.trim(),
      overrideBaseUrl: _envBaseUrl.trim(),
      refreshEndpointPath: _envRefreshPath.trim(),
    );
  }

  /// True when a relative backend refresh endpoint path has been configured.
  bool get hasRefreshEndpoint => refreshEndpointPath.trim().isNotEmpty;

  /// Raw base URL selected for the active [environment].
  String get rawBaseUrl {
    final override = overrideBaseUrl.trim();
    if (override.isNotEmpty) return override;
    return environment == ApiEnvironment.production
        ? productionBaseUrl.trim()
        : developmentBaseUrl.trim();
  }

  /// True when a non-empty base URL string is provided.
  bool get isConfigured => rawBaseUrl.isNotEmpty;

  /// Parsed and validated base URI, or `null` when missing or invalid.
  Uri? get baseUri {
    final raw = rawBaseUrl;
    if (raw.isEmpty) return null;

    final parsed = Uri.tryParse(raw);
    if (parsed == null || !parsed.hasScheme || parsed.host.trim().isEmpty) {
      return null;
    }

    final scheme = parsed.scheme.toLowerCase();
    if (environment == ApiEnvironment.production) {
      if (scheme != 'https') return null;
    } else {
      if (scheme != 'http' && scheme != 'https') return null;
    }

    return parsed;
  }

  /// True only when a base URL is present and satisfies scheme/host validation.
  bool get isValid => baseUri != null;

  /// Descriptive validation error when [isValid] is `false`.
  String? get validationError {
    final raw = rawBaseUrl;
    if (raw.isEmpty) {
      return 'Backend API base URL is not configured for ${environment.name}.';
    }
    final parsed = Uri.tryParse(raw);
    if (parsed == null || !parsed.hasScheme || parsed.host.trim().isEmpty) {
      return 'Invalid API base URL configuration.';
    }
    final scheme = parsed.scheme.toLowerCase();
    if (environment == ApiEnvironment.production && scheme != 'https') {
      return 'Production API base URL must use HTTPS.';
    }
    if (scheme != 'http' && scheme != 'https') {
      return 'API base URL must use an HTTP or HTTPS scheme.';
    }
    return null;
  }
}

