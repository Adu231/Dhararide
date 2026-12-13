import 'package:flutter/foundation.dart';

import 'api_exception.dart';

/// Explicit authentication requirement for an API request.
enum ApiAuthPolicy {
  /// Requires session handling: attaches stored access token if available and
  /// participates in token refresh and session-expiration handling.
  authenticated,

  /// Public endpoint (e.g. login, OTP send/verify, registration, token refresh):
  /// never attaches Authorization headers, never triggers refresh, and never
  /// fires session expiration on 401.
  public,
}

/// Token bundle returned by a backend refresh-token exchange.
///
/// Expected future backend JSON contract (to be mapped explicitly in the
/// configured [AuthRefreshResponseParser] once the backend endpoint ships):
/// ```json
/// {
///   "accessToken": "<jwt-or-opaque-access-token>",
///   "refreshToken": "<optional-rotated-refresh-token>",
///   "expiresAt": "2026-12-13T00:00:00.000Z",
///   "refreshExpiresAt": "2026-12-20T00:00:00.000Z"
/// }
/// ```
/// Note: Response field names must be mapped explicitly by the caller-provided
/// parser once the backend contract is finalized; no endpoint URL or JSON shape
/// is hardcoded in frontend code before backend deployment.
@immutable
class AuthTokenPair {
  final String accessToken;
  final String? refreshToken;
  final DateTime? expiresAt;
  final DateTime? refreshExpiresAt;

  const AuthTokenPair({
    required this.accessToken,
    this.refreshToken,
    this.expiresAt,
    this.refreshExpiresAt,
  });
}

/// Parses a decoded JSON response payload from the refresh endpoint into an [AuthTokenPair].
typedef AuthRefreshResponseParser = AuthTokenPair Function(dynamic json);

/// Callback signature matching a public POST request that bypasses the auth interceptor.
typedef PublicRefreshPostExecutor = Future<AuthTokenPair> Function(
  String path,
  Map<String, dynamic> body,
  AuthRefreshResponseParser decoder,
);

/// Isolated contract for renewing expired access tokens using a stored refresh token.
abstract interface class AuthTokenRefresher {
  /// True when a real backend refresh implementation/endpoint is configured.
  bool get isConfigured;

  /// Exchanges [refreshToken] for a fresh [AuthTokenPair].
  ///
  /// Implementations MUST bypass the authenticated request interceptor so
  /// refresh failures cannot recursively trigger another refresh cycle.
  Future<AuthTokenPair> refreshTokens(String refreshToken);
}

/// Default pre-backend implementation when no live refresh endpoint is configured.
///
/// Fails safely with an unauthorized [ApiException] instead of inventing tokens
/// or pretending refresh succeeded.
class UnconfiguredAuthTokenRefresher implements AuthTokenRefresher {
  const UnconfiguredAuthTokenRefresher();

  @override
  bool get isConfigured => false;

  @override
  Future<AuthTokenPair> refreshTokens(String refreshToken) async {
    throw const ApiException(
      type: ApiErrorType.unauthorized,
      statusCode: 401,
      errorCode: 'REFRESH_NOT_CONFIGURED',
      message: 'Session expired and token refresh endpoint is not configured.',
    );
  }
}

/// Configurable HTTP refresh-token adapter ready for backend integration.
///
/// Sends `POST <refreshEndpointPath>` with `ApiAuthPolicy.public` via the
/// supplied [executePublicPost] delegate so expired access tokens are never
/// attached and recursive refresh loops cannot occur.
class HttpAuthTokenRefresher implements AuthTokenRefresher {
  final String refreshEndpointPath;
  final AuthRefreshResponseParser responseParser;
  final PublicRefreshPostExecutor executePublicPost;
  final bool Function()? isBackendReady;

  const HttpAuthTokenRefresher({
    required this.refreshEndpointPath,
    required this.responseParser,
    required this.executePublicPost,
    this.isBackendReady,
  });

  @override
  bool get isConfigured =>
      refreshEndpointPath.trim().isNotEmpty && (isBackendReady?.call() ?? true);

  @override
  Future<AuthTokenPair> refreshTokens(String refreshToken) async {
    final cleanRefresh = refreshToken.trim();
    if (!isConfigured || cleanRefresh.isEmpty) {
      throw const ApiException(
        type: ApiErrorType.unauthorized,
        statusCode: 401,
        errorCode: 'REFRESH_NOT_CONFIGURED',
        message: 'Token refresh endpoint is not configured.',
      );
    }

    final pair = await executePublicPost(
      refreshEndpointPath.trim(),
      {'refreshToken': cleanRefresh},
      responseParser,
    );

    if (pair.accessToken.trim().isEmpty) {
      throw const ApiException(
        type: ApiErrorType.invalidResponse,
        statusCode: 401,
        message: 'Invalid token refresh response from server.',
      );
    }
    return pair;
  }
}

