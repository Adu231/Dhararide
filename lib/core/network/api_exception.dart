/// Categorized API error types for consistent handling across repositories and UI.
enum ApiErrorType {
  backendNotConfigured,
  networkFailure,
  timeout,
  cancelled,
  unauthorized,
  forbidden,
  clientError,
  serverError,
  invalidResponse,
}

/// Safe, typed exception emitted by [ApiClient] without exposing credentials,
/// bearer tokens, OTPs, or sensitive payloads.
class ApiException implements Exception {
  final ApiErrorType type;
  final String message;
  final int? statusCode;
  final String? errorCode;
  final int? retryAfterSeconds;

  const ApiException({
    required this.type,
    required this.message,
    this.statusCode,
    this.errorCode,
    this.retryAfterSeconds,
  });

  bool get isBackendNotConfigured => type == ApiErrorType.backendNotConfigured;
  bool get isNetworkFailure => type == ApiErrorType.networkFailure;
  bool get isTimeout => type == ApiErrorType.timeout;
  bool get isCancelled => type == ApiErrorType.cancelled;
  bool get isUnauthorized => type == ApiErrorType.unauthorized;
  bool get isForbidden => type == ApiErrorType.forbidden;
  bool get isClientError => type == ApiErrorType.clientError;
  bool get isServerError => type == ApiErrorType.serverError;
  bool get isInvalidResponse => type == ApiErrorType.invalidResponse;

  @override
  String toString() =>
      'ApiException(type: ${type.name}, statusCode: $statusCode, errorCode: $errorCode, message: $message)';
}

