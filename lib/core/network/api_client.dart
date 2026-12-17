import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart' show VoidCallback;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:http/http.dart' as http;

import '../../data/session/session_manager.dart';
import '../config/api_config.dart';
import '../services/auth_session_service.dart';
import 'api_exception.dart';
import 'auth_token_refresher.dart';

/// Cooperative cancellation token for in-flight [ApiClient] requests.
class ApiCancelToken {
  final Completer<void> _completer = Completer<void>();

  bool get isCancelled => _completer.isCompleted;
  Future<void> get whenCancelled => _completer.future;

  /// Triggers immediate cancellation of any requests linked to this token.
  void cancel() {
    if (!_completer.isCompleted) {
      _completer.complete();
    }
  }
}

/// Typed wrapper returned by [ApiClient] operations.
class ApiResponse<T> {
  final int statusCode;
  final T? data;
  final Map<String, String> headers;
  final String rawBody;

  const ApiResponse({
    required this.statusCode,
    required this.data,
    required this.headers,
    required this.rawBody,
  });
}

/// Centralized, injectable HTTP client for DharRide Flutter (Phase 1 & Phase 2).
///
/// Phase 1:
/// - Typed GET, POST, PUT, PATCH, DELETE, and multipart requests via `package:http`.
/// - Environment-driven base URL validation ([ApiConfig]).
/// - Configurable request timeout (15 seconds default) and [ApiCancelToken] cancellation.
/// - Safe JSON serialization, empty/204 handling, and malformed payload protection.
///
/// Phase 2:
/// - Authentication interceptor attaching `Authorization: Bearer <accessToken>`
///   from [AuthSessionService] strictly for [ApiAuthPolicy.authenticated] requests.
/// - Never attaches tokens or triggers session expiration on [ApiAuthPolicy.public] requests.
/// - Single-flight refresh-token readiness via [AuthTokenRefresher], retrying eligible
///   idempotent requests at most once and never retrying non-idempotent mutations unless
///   explicitly flagged safe (`allowAuthRetry: true`).
class ApiClient {
  final ApiConfig config;
  final http.Client _httpClient;
  final bool _ownsHttpClient;
  final AuthSessionService _sessionService;
  final AuthTokenRefresher _tokenRefresher;
  final VoidCallback? onSessionExpired;
  final Duration defaultTimeout;
  final Map<String, String> defaultHeaders;

  Future<AuthTokenPair>? _inFlightRefresh;
  bool _sessionExpirationNotified = false;
  String? _lastKnownToken;

  ApiClient({
    ApiConfig? config,
    http.Client? httpClient,
    AuthSessionService? sessionService,
    AuthTokenRefresher? tokenRefresher,
    this.onSessionExpired,
    Duration? defaultTimeout,
    this.defaultHeaders = const {
      'Accept': 'application/json',
      'Content-Type': 'application/json',
    },
  })  : config = config ?? ApiConfig.fromEnvironment(),
        _httpClient = httpClient ?? http.Client(),
        _ownsHttpClient = httpClient == null,
        _sessionService = sessionService ?? AuthSessionService(),
        _tokenRefresher = tokenRefresher ?? const UnconfiguredAuthTokenRefresher(),
        defaultTimeout =
            (defaultTimeout != null && defaultTimeout > Duration.zero)
                ? defaultTimeout
                : (config?.timeout ?? ApiConfig.defaultRequestTimeout);

  /// Closes the internal [http.Client] if this instance created it.
  void close() {
    if (_ownsHttpClient) {
      _httpClient.close();
    }
  }

  /// Clears any pending duplicate-logout guard (for example after a fresh login).
  void resetSessionExpirationGuard() {
    _sessionExpirationNotified = false;
  }

  /// Resolves an API endpoint path against [config.baseUri], throwing
  /// [ApiErrorType.backendNotConfigured] when the base URL is missing or invalid.
  Uri buildUri(String path, [Map<String, dynamic>? queryParameters]) {
    final base = config.baseUri;
    if (base == null) {
      throw ApiException(
        type: ApiErrorType.backendNotConfigured,
        message: config.validationError ?? 'Backend API base URL is not configured.',
      );
    }

    final trimmedPath = path.trim();
    if (trimmedPath.isEmpty) {
      throw const ApiException(
        type: ApiErrorType.clientError,
        message: 'API endpoint path cannot be empty.',
      );
    }

    // Reject absolute URLs so requests cannot be redirected to unintended hosts.
    final maybeAbsolute = Uri.tryParse(trimmedPath);
    if (maybeAbsolute != null && maybeAbsolute.hasScheme) {
      throw const ApiException(
        type: ApiErrorType.clientError,
        message: 'Relative endpoint path expected.',
      );
    }

    final cleanBasePath = base.path.endsWith('/')
        ? base.path.substring(0, base.path.length - 1)
        : base.path;
    final cleanEndpointPath =
        trimmedPath.startsWith('/') ? trimmedPath : '/$trimmedPath';
    final endpointUri = Uri.parse(cleanEndpointPath);

    final mergedQuery = <String, String>{
      ...base.queryParameters,
      ...endpointUri.queryParameters,
    };
    if (queryParameters != null) {
      queryParameters.forEach((key, value) {
        if (value != null) {
          mergedQuery[key] = value.toString();
        }
      });
    }

    return base.replace(
      path: '$cleanBasePath${endpointUri.path}',
      queryParameters: mergedQuery.isEmpty ? null : mergedQuery,
    );
  }

  Future<ApiResponse<T>> get<T>(
    String path, {
    Map<String, dynamic>? queryParameters,
    Map<String, String>? headers,
    Duration? timeout,
    ApiCancelToken? cancelToken,
    ApiAuthPolicy authPolicy = ApiAuthPolicy.authenticated,
    bool allowAuthRetry = true,
    T Function(dynamic json)? decoder,
  }) =>
      request<T>(
        method: 'GET',
        path: path,
        queryParameters: queryParameters,
        headers: headers,
        timeout: timeout,
        cancelToken: cancelToken,
        authPolicy: authPolicy,
        allowAuthRetry: allowAuthRetry,
        decoder: decoder,
      );

  Future<ApiResponse<T>> post<T>(
    String path, {
    Object? body,
    Map<String, dynamic>? queryParameters,
    Map<String, String>? headers,
    Duration? timeout,
    ApiCancelToken? cancelToken,
    ApiAuthPolicy authPolicy = ApiAuthPolicy.authenticated,
    bool allowAuthRetry = false,
    T Function(dynamic json)? decoder,
  }) =>
      request<T>(
        method: 'POST',
        path: path,
        body: body,
        queryParameters: queryParameters,
        headers: headers,
        timeout: timeout,
        cancelToken: cancelToken,
        authPolicy: authPolicy,
        allowAuthRetry: allowAuthRetry,
        decoder: decoder,
      );

  Future<ApiResponse<T>> put<T>(
    String path, {
    Object? body,
    Map<String, dynamic>? queryParameters,
    Map<String, String>? headers,
    Duration? timeout,
    ApiCancelToken? cancelToken,
    ApiAuthPolicy authPolicy = ApiAuthPolicy.authenticated,
    bool allowAuthRetry = false,
    T Function(dynamic json)? decoder,
  }) =>
      request<T>(
        method: 'PUT',
        path: path,
        body: body,
        queryParameters: queryParameters,
        headers: headers,
        timeout: timeout,
        cancelToken: cancelToken,
        authPolicy: authPolicy,
        allowAuthRetry: allowAuthRetry,
        decoder: decoder,
      );

  Future<ApiResponse<T>> patch<T>(
    String path, {
    Object? body,
    Map<String, dynamic>? queryParameters,
    Map<String, String>? headers,
    Duration? timeout,
    ApiCancelToken? cancelToken,
    ApiAuthPolicy authPolicy = ApiAuthPolicy.authenticated,
    bool allowAuthRetry = false,
    T Function(dynamic json)? decoder,
  }) =>
      request<T>(
        method: 'PATCH',
        path: path,
        body: body,
        queryParameters: queryParameters,
        headers: headers,
        timeout: timeout,
        cancelToken: cancelToken,
        authPolicy: authPolicy,
        allowAuthRetry: allowAuthRetry,
        decoder: decoder,
      );

  Future<ApiResponse<T>> delete<T>(
    String path, {
    Object? body,
    Map<String, dynamic>? queryParameters,
    Map<String, String>? headers,
    Duration? timeout,
    ApiCancelToken? cancelToken,
    ApiAuthPolicy authPolicy = ApiAuthPolicy.authenticated,
    bool allowAuthRetry = false,
    T Function(dynamic json)? decoder,
  }) =>
      request<T>(
        method: 'DELETE',
        path: path,
        body: body,
        queryParameters: queryParameters,
        headers: headers,
        timeout: timeout,
        cancelToken: cancelToken,
        authPolicy: authPolicy,
        allowAuthRetry: allowAuthRetry,
        decoder: decoder,
      );

  /// Sends a multipart/form-data request (used for authenticated KYC document uploads).
  /// Non-idempotent by default (`allowAuthRetry: false`).
  Future<ApiResponse<T>> postMultipart<T>(
    String path, {
    Map<String, String>? fields,
    List<http.MultipartFile> files = const [],
    Map<String, dynamic>? queryParameters,
    Map<String, String>? headers,
    Duration? timeout,
    ApiCancelToken? cancelToken,
    ApiAuthPolicy authPolicy = ApiAuthPolicy.authenticated,
    bool allowAuthRetry = false,
    T Function(dynamic json)? decoder,
  }) async {
    if (cancelToken?.isCancelled == true) {
      throw const ApiException(
        type: ApiErrorType.cancelled,
        message: 'Request was cancelled.',
      );
    }

    final uri = buildUri(path, queryParameters);

    http.BaseRequest buildMultipartRequest(String? accessToken) {
      final multipart = http.AbortableMultipartRequest(
        'POST',
        uri,
        abortTrigger: cancelToken?.whenCancelled,
      );

      final mergedHeaders = <String, String>{
        ...defaultHeaders,
        ...?headers,
      };
      // Strip caller-supplied Authorization on public endpoints and let MultipartRequest set boundary.
      mergedHeaders.remove('Content-Type');
      mergedHeaders.remove('content-type');
      if (authPolicy == ApiAuthPolicy.public) {
        mergedHeaders.remove('Authorization');
        mergedHeaders.remove('authorization');
      } else if (accessToken != null && accessToken.isNotEmpty) {
        mergedHeaders['Authorization'] = 'Bearer $accessToken';
      }
      multipart.headers.addAll(mergedHeaders);

      if (fields != null) {
        multipart.fields.addAll(fields);
      }
      multipart.files.addAll(files);
      return multipart;
    }

    return _executeWithAuth<T>(
      requestBuilder: buildMultipartRequest,
      authPolicy: authPolicy,
      allowAuthRetry: allowAuthRetry,
      timeout: timeout,
      cancelToken: cancelToken,
      decoder: decoder,
    );
  }

  Future<ApiResponse<T>> request<T>({
    required String method,
    required String path,
    Object? body,
    Map<String, dynamic>? queryParameters,
    Map<String, String>? headers,
    Duration? timeout,
    ApiCancelToken? cancelToken,
    ApiAuthPolicy authPolicy = ApiAuthPolicy.authenticated,
    bool? allowAuthRetry,
    T Function(dynamic json)? decoder,
  }) async {
    if (cancelToken?.isCancelled == true) {
      throw const ApiException(
        type: ApiErrorType.cancelled,
        message: 'Request was cancelled.',
      );
    }

    final normalizedMethod = method.toUpperCase();
    final isSafeReadMethod =
        normalizedMethod == 'GET' ||
        normalizedMethod == 'HEAD' ||
        normalizedMethod == 'OPTIONS';
    final effectiveAllowAuthRetry = allowAuthRetry ?? isSafeReadMethod;

    String? serializedBody;
    if (body != null) {
      if (body is String) {
        serializedBody = body;
      } else {
        try {
          serializedBody = jsonEncode(body);
        } catch (_) {
          throw const ApiException(
            type: ApiErrorType.clientError,
            message: 'Unable to serialize request payload as JSON.',
          );
        }
      }
    }

    final uri = buildUri(path, queryParameters);

    http.BaseRequest buildHttpRequest(String? accessToken) {
      final httpRequest = http.AbortableRequest(
        normalizedMethod,
        uri,
        abortTrigger: cancelToken?.whenCancelled,
      );

      final mergedHeaders = <String, String>{
        ...defaultHeaders,
        ...?headers,
      };
      if (authPolicy == ApiAuthPolicy.public) {
        // Guarantee no Authorization token leaks onto public endpoints.
        mergedHeaders.remove('Authorization');
        mergedHeaders.remove('authorization');
      } else if (accessToken != null && accessToken.isNotEmpty) {
        mergedHeaders['Authorization'] = 'Bearer $accessToken';
      }
      httpRequest.headers.addAll(mergedHeaders);

      if (serializedBody != null) {
        httpRequest.body = serializedBody;
      }
      return httpRequest;
    }

    return _executeWithAuth<T>(
      requestBuilder: buildHttpRequest,
      authPolicy: authPolicy,
      allowAuthRetry: effectiveAllowAuthRetry,
      timeout: timeout,
      cancelToken: cancelToken,
      decoder: decoder,
    );
  }

  Future<ApiResponse<T>> _executeWithAuth<T>({
    required http.BaseRequest Function(String? accessToken) requestBuilder,
    required ApiAuthPolicy authPolicy,
    required bool allowAuthRetry,
    Duration? timeout,
    ApiCancelToken? cancelToken,
    T Function(dynamic json)? decoder,
  }) async {
    if (authPolicy == ApiAuthPolicy.public) {
      return _executeRequest<T>(
        baseRequest: requestBuilder(null),
        timeout: timeout,
        cancelToken: cancelToken,
        decoder: decoder,
      );
    }

    // Proactive token resolution & expiry check before issuing authenticated call.
    String? accessToken = await _sessionService.getStoredToken();
    if (accessToken != null && accessToken != _lastKnownToken) {
      _sessionExpirationNotified = false;
      _lastKnownToken = accessToken;
    }

    if (accessToken == null) {
      final refreshToken = await _sessionService.getStoredRefreshToken();
      if (refreshToken != null) {
        final refreshed = await _refreshTokensSingleFlight(refreshToken);
        accessToken = refreshed.accessToken;
      } else if (await _sessionService.hasExpiredRefreshToken()) {
        await _expireSessionOnce();
        throw const ApiException(
          type: ApiErrorType.unauthorized,
          statusCode: 401,
          errorCode: 'REFRESH_EXPIRED',
          message: 'Session expired. Please log in again.',
        );
      }
    }

    try {
      return await _executeRequest<T>(
        baseRequest: requestBuilder(accessToken),
        timeout: timeout,
        cancelToken: cancelToken,
        decoder: decoder,
      );
    } on ApiException catch (e) {
      if (!e.isUnauthorized) {
        rethrow;
      }

      // Reactive 401 handling for authenticated endpoints.
      final storedRefresh = await _sessionService.getStoredRefreshToken();
      if (storedRefresh == null) {
        if (accessToken != null || await _sessionService.hasExpiredRefreshToken()) {
          await _expireSessionOnce();
        }
        rethrow;
      }

      // Check whether another concurrent call already renewed the access token.
      final latestToken = await _sessionService.getStoredToken();
      late final String renewedAccessToken;
      if (latestToken != null && latestToken != accessToken) {
        renewedAccessToken = latestToken;
      } else {
        final refreshed = await _refreshTokensSingleFlight(storedRefresh);
        renewedAccessToken = refreshed.accessToken;
      }

      // Never replay non-idempotent mutations unless safe replay is explicitly guaranteed.
      if (!allowAuthRetry) {
        rethrow;
      }

      // Retry at most once with the fresh access token.
      try {
        return await _executeRequest<T>(
          baseRequest: requestBuilder(renewedAccessToken),
          timeout: timeout,
          cancelToken: cancelToken,
          decoder: decoder,
        );
      } on ApiException catch (retryError) {
        if (retryError.isUnauthorized) {
          await _expireSessionOnce();
        }
        rethrow;
      }
    }
  }

  Future<AuthTokenPair> _refreshTokensSingleFlight(String refreshToken) {
    final existing = _inFlightRefresh;
    if (existing != null) {
      return existing;
    }

    final completer = Completer<AuthTokenPair>();
    _inFlightRefresh = completer.future;

    () async {
      try {
        if (!_tokenRefresher.isConfigured) {
          await _expireSessionOnce();
          completer.completeError(
            const ApiException(
              type: ApiErrorType.unauthorized,
              statusCode: 401,
              errorCode: 'REFRESH_NOT_CONFIGURED',
              message: 'Session expired and token refresh endpoint is not configured.',
            ),
          );
          return;
        }

        final pair = await _tokenRefresher.refreshTokens(refreshToken);
        final cleanAccess = pair.accessToken.trim();
        if (cleanAccess.isEmpty) {
          await _expireSessionOnce();
          completer.completeError(
            const ApiException(
              type: ApiErrorType.invalidResponse,
              statusCode: 401,
              message: 'Invalid token refresh response from server.',
            ),
          );
          return;
        }

        final nextRefresh =
            (pair.refreshToken != null && pair.refreshToken!.trim().isNotEmpty)
                ? pair.refreshToken!.trim()
                : refreshToken;

        await _sessionService.saveAuthTokens(
          accessToken: cleanAccess,
          refreshToken: nextRefresh,
          expiresAt: pair.expiresAt,
          refreshExpiresAt: pair.refreshExpiresAt,
        );
        _sessionExpirationNotified = false;
        _lastKnownToken = cleanAccess;

        completer.complete(
          AuthTokenPair(
            accessToken: cleanAccess,
            refreshToken: nextRefresh,
            expiresAt: pair.expiresAt,
            refreshExpiresAt: pair.refreshExpiresAt,
          ),
        );
      } on ApiException catch (e) {
        if (e.isUnauthorized ||
            e.isForbidden ||
            e.isInvalidResponse ||
            e.isClientError) {
          await _expireSessionOnce();
        }
        completer.completeError(e);
      } catch (_) {
        // Transient/unexpected errors must not destroy stored refresh credentials.
        completer.completeError(
          const ApiException(
            type: ApiErrorType.networkFailure,
            message: 'Unable to refresh session. Please check your connection.',
          ),
        );
      } finally {
        _inFlightRefresh = null;
      }
    }();

    return completer.future;
  }

  Future<void> _expireSessionOnce() async {
    await _sessionService.clearSession();
    _lastKnownToken = null;
    if (!_sessionExpirationNotified) {
      _sessionExpirationNotified = true;
      onSessionExpired?.call();
    }
  }

  Future<ApiResponse<T>> _executeRequest<T>({
    required http.BaseRequest baseRequest,
    Duration? timeout,
    ApiCancelToken? cancelToken,
    T Function(dynamic json)? decoder,
  }) async {
    final effectiveTimeout =
        (timeout != null && timeout > Duration.zero) ? timeout : defaultTimeout;

    late final http.Response response;
    try {
      final sendFuture = () async {
        final streamed = await _httpClient.send(baseRequest);
        return http.Response.fromStream(streamed);
      }();

      final Future<http.Response> raced = cancelToken != null
          ? Future.any([
              sendFuture,
              cancelToken.whenCancelled.then<http.Response>(
                (_) => throw const ApiException(
                  type: ApiErrorType.cancelled,
                  message: 'Request was cancelled.',
                ),
              ),
            ])
          : sendFuture;

      response = await raced.timeout(effectiveTimeout);
    } on ApiException {
      rethrow;
    } on TimeoutException {
      throw const ApiException(
        type: ApiErrorType.timeout,
        statusCode: 408,
        message: 'Request timed out. Please check your connection and try again.',
      );
    } on http.RequestAbortedException {
      throw const ApiException(
        type: ApiErrorType.cancelled,
        message: 'Request was cancelled.',
      );
    } on SocketException {
      throw const ApiException(
        type: ApiErrorType.networkFailure,
        message:
            'Network connection failed. Please check your internet connection and try again.',
      );
    } on HandshakeException {
      throw const ApiException(
        type: ApiErrorType.networkFailure,
        message: 'Secure connection failed. Please verify your network connection.',
      );
    } on http.ClientException {
      if (cancelToken?.isCancelled == true) {
        throw const ApiException(
          type: ApiErrorType.cancelled,
          message: 'Request was cancelled.',
        );
      }
      throw const ApiException(
        type: ApiErrorType.networkFailure,
        message:
            'Unable to reach server. Please check your internet connection and try again.',
      );
    }

    return _handleResponse<T>(response, decoder: decoder);
  }

  ApiResponse<T> _handleResponse<T>(
    http.Response response, {
    T Function(dynamic json)? decoder,
  }) {
    final status = response.statusCode;
    late final String rawBody;
    try {
      rawBody = response.bodyBytes.isEmpty
          ? ''
          : utf8.decode(response.bodyBytes, allowMalformed: false);
    } on FormatException {
      throw ApiException(
        type: ApiErrorType.invalidResponse,
        statusCode: status,
        message: 'Received malformed response encoding from server.',
      );
    }

    if (status < 200 || status >= 300) {
      throw _buildHttpException(status, rawBody);
    }

    // Safely handle 204 No Content and empty 2xx bodies.
    if (status == 204 || rawBody.trim().isEmpty) {
      T? decodedEmpty;
      if (decoder != null) {
        try {
          decodedEmpty = decoder(null);
        } catch (_) {
          decodedEmpty = null;
        }
      }
      return ApiResponse<T>(
        statusCode: status,
        data: decodedEmpty,
        headers: response.headers,
        rawBody: rawBody,
      );
    }

    final dynamic parsedJson;
    try {
      parsedJson = jsonDecode(rawBody);
    } on FormatException {
      throw ApiException(
        type: ApiErrorType.invalidResponse,
        statusCode: status,
        message: 'Received malformed JSON response from server.',
      );
    }

    if (decoder != null) {
      try {
        return ApiResponse<T>(
          statusCode: status,
          data: decoder(parsedJson),
          headers: response.headers,
          rawBody: rawBody,
        );
      } catch (_) {
        throw ApiException(
          type: ApiErrorType.invalidResponse,
          statusCode: status,
          message: 'Unable to parse server response.',
        );
      }
    }

    try {
      return ApiResponse<T>(
        statusCode: status,
        data: parsedJson as T?,
        headers: response.headers,
        rawBody: rawBody,
      );
    } on TypeError {
      throw ApiException(
        type: ApiErrorType.invalidResponse,
        statusCode: status,
        message: 'Unexpected response payload shape received from server.',
      );
    }
  }

  ApiException _buildHttpException(int status, String rawBody) {
    String? serverMessage;
    String? errorCode;
    int? retryAfterSeconds;

    if (rawBody.trim().isNotEmpty) {
      try {
        final decoded = jsonDecode(rawBody);
        if (decoded is Map<String, dynamic>) {
          final msg = decoded['message'] ?? decoded['error'];
          if (msg is String && msg.trim().isNotEmpty) {
            serverMessage = msg.trim();
          }
          final code = decoded['code'] ?? decoded['errorCode'];
          if (code is String && code.trim().isNotEmpty) {
            errorCode = code.trim();
          }
          final retryAfter = decoded['retryAfterSeconds'];
          if (retryAfter is num && retryAfter > 0) {
            retryAfterSeconds = retryAfter.ceil();
          }
        }
      } catch (_) {
        // Ignore non-JSON error bodies cleanly.
      }
    }

    if (status == 401) {
      return ApiException(
        type: ApiErrorType.unauthorized,
        statusCode: 401,
        errorCode: errorCode,
        message: serverMessage ?? 'Authentication required or session expired.',
      );
    }

    if (status == 403) {
      return ApiException(
        type: ApiErrorType.forbidden,
        statusCode: 403,
        errorCode: errorCode,
        message:
            serverMessage ?? 'You do not have permission to perform this action.',
      );
    }

    if (status == 408) {
      return ApiException(
        type: ApiErrorType.timeout,
        statusCode: 408,
        errorCode: errorCode,
        message: serverMessage ?? 'Request timed out. Please try again.',
      );
    }

    if (status >= 500 && status <= 599) {
      return ApiException(
        type: ApiErrorType.serverError,
        statusCode: status,
        errorCode: errorCode,
        message: serverMessage ?? 'Server error ($status). Please try again later.',
      );
    }

    if (status >= 400 && status <= 499) {
      return ApiException(
        type: ApiErrorType.clientError,
        statusCode: status,
        errorCode: errorCode,
        retryAfterSeconds: retryAfterSeconds,
        message: serverMessage ?? 'Request failed ($status).',
      );
    }

    return ApiException(
      type: ApiErrorType.invalidResponse,
      statusCode: status,
      errorCode: errorCode,
      message: serverMessage ?? 'Unexpected HTTP status ($status).',
    );
  }
}

/// Shared Riverpod provider for environment-based API configuration.
final apiConfigProvider = Provider<ApiConfig>((ref) {
  return ApiConfig.fromEnvironment();
});

/// Overridable refresher provider. Defaults to [UnconfiguredAuthTokenRefresher]
/// until the backend refresh endpoint & response schema contract are live.
final authTokenRefresherProvider = Provider<AuthTokenRefresher>((ref) {
  return const UnconfiguredAuthTokenRefresher();
});

/// Shared Riverpod provider for the centralized [ApiClient].
final apiClientProvider = Provider<ApiClient>((ref) {
  final config = ref.watch(apiConfigProvider);
  final refresher = ref.watch(authTokenRefresherProvider);
  final client = ApiClient(
    config: config,
    tokenRefresher: refresher,
    onSessionExpired: () {
      ref.read(currentDriverProvider.notifier).setDriver(null);
      ref.read(currentUserProvider.notifier).logout();
    },
  );
  ref.onDispose(client.close);
  return client;
});
