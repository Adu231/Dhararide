import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/config/api_config.dart';
import '../../core/network/api_client.dart';
import '../../core/network/api_exception.dart';

/// Active data source selected for Flutter repositories and config sources.
enum RepositoryDataSourceMode {
  /// Uses local in-memory [DemoData] / no-op preview sources for development and tests.
  mock,

  /// Uses centralized [ApiClient]; never silently falls back to mock/demo data.
  api,
}

/// Optional compile-time override (`--dart-define=DHARRIDE_DATA_SOURCE=api|mock`).
const String _envDataSourceOverride =
    String.fromEnvironment('DHARRIDE_DATA_SOURCE');

/// Selects [RepositoryDataSourceMode.api] whenever a live API base URL is
/// configured or in release builds (`kReleaseMode`); otherwise preserves
/// [RepositoryDataSourceMode.mock] for local frontend development & testing.
final repositoryDataSourceModeProvider = Provider<RepositoryDataSourceMode>((ref) {
  final apiConfig = ref.watch(apiConfigProvider);
  final override = _envDataSourceOverride.trim().toLowerCase();

  if (override == 'api') {
    return RepositoryDataSourceMode.api;
  }
  if (override == 'mock' && !kReleaseMode) {
    return RepositoryDataSourceMode.mock;
  }
  if (apiConfig.isConfigured || kReleaseMode) {
    return RepositoryDataSourceMode.api;
  }
  return RepositoryDataSourceMode.mock;
});

/// Normalized error boundary returned by repository API mapping helpers.
@immutable
class RepositoryErrorState {
  final String message;
  final bool isOffline;
  final bool isAuthError;
  final ApiErrorType? errorType;

  const RepositoryErrorState({
    required this.message,
    this.isOffline = false,
    this.isAuthError = false,
    this.errorType,
  });
}

/// Maps [ApiException] and unexpected transport failures into UI-safe,
/// localized error state without exposing tokens or sensitive payloads.
RepositoryErrorState mapApiErrorToRepositoryState(
  Object error, {
  bool isMarathi = false,
}) {
  if (error is ApiException) {
    switch (error.type) {
      case ApiErrorType.backendNotConfigured:
        return RepositoryErrorState(
          message: isMarathi
              ? 'बॅकएंड सर्व्हर अद्याप जोडलेला नाही. कृपया नंतर पुन्हा प्रयत्न करा.'
              : error.message,
          isOffline: false,
          isAuthError: false,
          errorType: error.type,
        );
      case ApiErrorType.networkFailure:
        return RepositoryErrorState(
          message: isMarathi
              ? 'इंटरनेट कनेक्शन उपलब्ध नाही. कृपया नेटवर्क तपासून पुन्हा प्रयत्न करा.'
              : error.message,
          isOffline: true,
          isAuthError: false,
          errorType: error.type,
        );
      case ApiErrorType.timeout:
        return RepositoryErrorState(
          message: isMarathi
              ? 'सर्व्हरकडून प्रतिसाद मिळण्यास उशीर होत आहे. कृपया पुन्हा प्रयत्न करा.'
              : error.message,
          isOffline: true,
          isAuthError: false,
          errorType: error.type,
        );
      case ApiErrorType.unauthorized:
        return RepositoryErrorState(
          message: isMarathi
              ? 'सत्र कालबाह्य झाले आहे. कृपया पुन्हा लॉग इन करा.'
              : error.message,
          isOffline: false,
          isAuthError: true,
          errorType: error.type,
        );
      case ApiErrorType.forbidden:
        return RepositoryErrorState(
          message: isMarathi
              ? 'ही क्रिया करण्याची परवानगी नाही.'
              : error.message,
          isOffline: false,
          isAuthError: true,
          errorType: error.type,
        );
      case ApiErrorType.cancelled:
        return RepositoryErrorState(
          message: isMarathi ? 'विनंती रद्द करण्यात आली.' : error.message,
          isOffline: false,
          isAuthError: false,
          errorType: error.type,
        );
      case ApiErrorType.clientError:
      case ApiErrorType.serverError:
      case ApiErrorType.invalidResponse:
        return RepositoryErrorState(
          message: error.message,
          isOffline: false,
          isAuthError: false,
          errorType: error.type,
        );
    }
  }

  return RepositoryErrorState(
    message: isMarathi
        ? 'डेटा लोड करताना त्रुटी आली. कृपया पुन्हा प्रयत्न करा.'
        : 'Unable to complete request. Please try again.',
    isOffline: false,
    isAuthError: false,
  );
}

/// Validates that [apiClient] has a valid configured base URL and that the
/// caller provided an explicit non-empty [endpointPath] contract before executing.
///
/// Fails explicitly with [ApiErrorType.backendNotConfigured] instead of
/// inventing paths or falling back to mock success data.
Future<T> executeApiContractCall<T>({
  required ApiClient apiClient,
  required String? endpointPath,
  required Future<T> Function(String path) call,
}) async {
  if (!apiClient.config.isValid) {
    throw ApiException(
      type: ApiErrorType.backendNotConfigured,
      message: apiClient.config.validationError ??
          'Backend API base URL is not configured.',
    );
  }
  final cleanPath = endpointPath?.trim() ?? '';
  if (cleanPath.isEmpty) {
    throw const ApiException(
      type: ApiErrorType.backendNotConfigured,
      errorCode: 'ENDPOINT_CONTRACT_PENDING',
      message: 'Backend API endpoint contract is pending integration.',
    );
  }
  return call(cleanPath);
}

/// Decodes a JSON array payload into typed models using [fromJson], throwing
/// [ApiErrorType.invalidResponse] if the payload shape is invalid.
List<T> decodeJsonModelList<T>(
  dynamic rawJson,
  T Function(Map<String, dynamic> json) fromJson,
) {
  if (rawJson == null) return const [];
  if (rawJson is! List) {
    throw const ApiException(
      type: ApiErrorType.invalidResponse,
      message: 'Expected a JSON list from server.',
    );
  }
  final items = <T>[];
  for (final element in rawJson) {
    if (element is! Map<String, dynamic>) {
      throw const ApiException(
        type: ApiErrorType.invalidResponse,
        message: 'Unexpected item shape inside server list response.',
      );
    }
    items.add(fromJson(element));
  }
  return items;
}

/// Decodes a single JSON object payload into [T], throwing
/// [ApiErrorType.invalidResponse] when missing or malformed.
T decodeJsonModelObject<T>(
  dynamic rawJson,
  T Function(Map<String, dynamic> json) fromJson,
) {
  if (rawJson is! Map<String, dynamic>) {
    throw const ApiException(
      type: ApiErrorType.invalidResponse,
      message: 'Expected a JSON object from server.',
    );
  }
  return fromJson(rawJson);
}

