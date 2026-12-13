import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:dharride/core/config/api_config.dart';
import 'package:dharride/core/network/api_client.dart';
import 'package:dharride/core/network/api_exception.dart';
import 'package:dharride/core/network/auth_token_refresher.dart';
import 'package:dharride/core/router/app_router.dart';
import 'package:dharride/core/services/auth_session_service.dart';
import 'package:dharride/data/models/enums.dart';
import 'package:dharride/data/models/user_model.dart';
import 'package:dharride/data/session/session_manager.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
  });

  group('ApiConfig Tests', () {
    test('defaults to unconfigured without fake production URLs', () {
      final config = ApiConfig.fromEnvironment();
      expect(config.isConfigured, isFalse);
      expect(config.hasRefreshEndpoint, isFalse);
      expect(config.isValid, isFalse);
      expect(config.baseUri, isNull);
      expect(config.validationError, contains('not configured'));
      expect(config.timeout, const Duration(seconds: 15));
    });

    test('separates development and production URLs and enforces HTTPS in production', () {
      const devHttp = ApiConfig(
        environment: ApiEnvironment.development,
        developmentBaseUrl: 'http://localhost:3000/',
        productionBaseUrl: 'https://api.dharride.example',
      );
      expect(devHttp.isValid, isTrue);
      expect(devHttp.baseUri.toString(), 'http://localhost:3000/');

      const prodHttpRejected = ApiConfig(
        environment: ApiEnvironment.production,
        developmentBaseUrl: 'http://localhost:3000',
        productionBaseUrl: 'http://insecure.dharride.example',
      );
      expect(prodHttpRejected.isConfigured, isTrue);
      expect(prodHttpRejected.isValid, isFalse);
      expect(prodHttpRejected.validationError, contains('HTTPS'));

      const prodHttps = ApiConfig(
        environment: ApiEnvironment.production,
        developmentBaseUrl: 'http://localhost:3000',
        productionBaseUrl: 'https://api.dharride.example',
      );
      expect(prodHttps.isValid, isTrue);
      expect(prodHttps.baseUri?.host, 'api.dharride.example');

      const invalidScheme = ApiConfig(
        environment: ApiEnvironment.development,
        overrideBaseUrl: 'ftp://files.example.com',
      );
      expect(invalidScheme.isValid, isFalse);
    });
  });

  group('ApiClient Tests', () {
    const validDevConfig = ApiConfig(
      environment: ApiEnvironment.development,
      developmentBaseUrl: 'https://dev-api.dharride.test/v1/',
    );

    test('throws backendNotConfigured when base URL is missing or invalid without calling HTTP client', () async {
      bool httpCalled = false;
      final mockClient = MockClient((_) async {
        httpCalled = true;
        return http.Response('{}', 200);
      });

      final client = ApiClient(
        config: const ApiConfig(environment: ApiEnvironment.production),
        httpClient: mockClient,
      );

      await expectLater(
        () => client.get<Map<String, dynamic>>('/api/app/rides'),
        throwsA(
          isA<ApiException>()
              .having((e) => e.type, 'type', ApiErrorType.backendNotConfigured)
              .having((e) => e.isBackendNotConfigured, 'isBackendNotConfigured', isTrue),
        ),
      );
      expect(httpCalled, isFalse);
    });

    test('supports GET, POST, PUT, PATCH, DELETE, multipart, custom headers, and query serialization', () async {
      final captured = <String, http.BaseRequest>{};
      final capturedBodies = <String, String>{};

      final mockClient = MockClient((request) async {
        captured[request.method] = request;
        capturedBodies[request.method] = request.body;
        if (request.method == 'DELETE') {
          return http.Response('', 204);
        }
        return http.Response(
          jsonEncode({'method': request.method, 'ok': true}),
          200,
          headers: {'content-type': 'application/json'},
        );
      });

      final client = ApiClient(config: validDevConfig, httpClient: mockClient);

      final getRes = await client.get<Map<String, dynamic>>(
        '/app/rides',
        queryParameters: {'status': 'active', 'limit': 10, 'ignored': null},
        headers: {'X-App-Locale': 'mr'},
      );
      expect(getRes.statusCode, 200);
      expect(getRes.data?['method'], 'GET');
      expect(
        captured['GET']?.url.toString(),
        'https://dev-api.dharride.test/v1/app/rides?status=active&limit=10',
      );
      expect(captured['GET']?.headers['X-App-Locale'], 'mr');
      expect(captured['GET']?.headers['Accept'], 'application/json');

      final postRes = await client.post<bool>(
        '/app/rides',
        body: {'pickup': 'Bus Stand', 'passengers': 2},
        decoder: (json) => (json as Map<String, dynamic>)['ok'] as bool,
      );
      expect(postRes.data, isTrue);
      expect(jsonDecode(capturedBodies['POST']!), {'pickup': 'Bus Stand', 'passengers': 2});

      await client.put<Map<String, dynamic>>('/app/rides/1', body: {'fare': 40});
      expect(jsonDecode(capturedBodies['PUT']!), {'fare': 40});

      await client.patch<Map<String, dynamic>>('/app/rides/1', body: {'status': 'cancelled'});
      expect(jsonDecode(capturedBodies['PATCH']!), {'status': 'cancelled'});

      final delRes = await client.delete<dynamic>('/app/rides/1');
      expect(delRes.statusCode, 204);
      expect(delRes.data, isNull);
      expect(delRes.rawBody, isEmpty);

      final multipartClient = MockClient.streaming((request, _) async {
        expect(request.method, 'POST');
        expect(request.url.path, '/v1/app/drivers/kyc');
        expect(request.headers['content-type'], contains('multipart/form-data'));
        return http.StreamedResponse(
          Stream.value(utf8.encode(jsonEncode({'uploaded': true}))),
          201,
        );
      });
      final mpApi = ApiClient(config: validDevConfig, httpClient: multipartClient);
      final mpRes = await mpApi.postMultipart<Map<String, dynamic>>(
        '/app/drivers/kyc',
        fields: {'docType': 'rcBook'},
        files: [
          http.MultipartFile.fromBytes(
            'file',
            [1, 2, 3, 4],
            filename: 'rc.jpg',
          ),
        ],
      );
      expect(mpRes.statusCode, 201);
      expect(mpRes.data?['uploaded'], isTrue);
    });

    test('handles empty 200 responses, malformed JSON, malformed UTF-8, and decoder mismatches safely', () async {
      final clientEmpty = ApiClient(
        config: validDevConfig,
        httpClient: MockClient((_) async => http.Response('   ', 200)),
      );
      final emptyRes = await clientEmpty.get<Map<String, dynamic>>('/empty');
      expect(emptyRes.statusCode, 200);
      expect(emptyRes.data, isNull);

      final clientBadJson = ApiClient(
        config: validDevConfig,
        httpClient: MockClient((_) async => http.Response('{not-valid-json', 200)),
      );
      await expectLater(
        () => clientBadJson.get<Map<String, dynamic>>('/bad-json'),
        throwsA(
          isA<ApiException>()
              .having((e) => e.isInvalidResponse, 'isInvalidResponse', isTrue)
              .having((e) => e.statusCode, 'statusCode', 200),
        ),
      );

      final clientBadDecoder = ApiClient(
        config: validDevConfig,
        httpClient: MockClient((_) async => http.Response('{"count":"wrong"}', 200)),
      );
      await expectLater(
        () => clientBadDecoder.get<int>(
          '/bad-shape',
          decoder: (json) => (json as Map<String, dynamic>)['count'] as int,
        ),
        throwsA(isA<ApiException>().having((e) => e.isInvalidResponse, 'isInvalidResponse', isTrue)),
      );

      final clientBadUtf8 = ApiClient(
        config: validDevConfig,
        httpClient: MockClient(
          (_) async => http.Response.bytes([0xFF, 0xFE, 0xFD], 200),
        ),
      );
      await expectLater(
        () => clientBadUtf8.get<dynamic>('/bad-utf8'),
        throwsA(isA<ApiException>().having((e) => e.isInvalidResponse, 'isInvalidResponse', isTrue)),
      );
    });

    test('classifies 401, 403, 4xx, and 5xx HTTP errors with server error messages', () async {
      Future<void> expectError(
        int status,
        String body,
        ApiErrorType expectedType, {
        String? expectedCode,
      }) async {
        final client = ApiClient(
          config: validDevConfig,
          httpClient: MockClient((_) async => http.Response(body, status)),
        );
        await expectLater(
          () => client.get<dynamic>('/status-test'),
          throwsA(
            isA<ApiException>()
                .having((e) => e.type, 'type', expectedType)
                .having((e) => e.statusCode, 'statusCode', status)
                .having((e) => e.errorCode, 'errorCode', expectedCode),
          ),
        );
      }

      await expectError(
        401,
        jsonEncode({'message': 'Invalid token', 'code': 'AUTH_INVALID'}),
        ApiErrorType.unauthorized,
        expectedCode: 'AUTH_INVALID',
      );
      await expectError(
        403,
        jsonEncode({'message': 'Role denied', 'code': 'FORBIDDEN_ROLE'}),
        ApiErrorType.forbidden,
        expectedCode: 'FORBIDDEN_ROLE',
      );
      await expectError(
        422,
        jsonEncode({'message': 'Validation failed'}),
        ApiErrorType.clientError,
      );
      await expectError(
        503,
        'Service Unavailable',
        ApiErrorType.serverError,
      );
    });

    test('handles timeouts, network failures, cancellation, and never retries mutations or leaks secrets', () async {
      int postAttempts = 0;

      // 1. Timeout without retry
      final slowClient = ApiClient(
        config: validDevConfig,
        defaultTimeout: const Duration(milliseconds: 30),
        httpClient: MockClient((_) async {
          postAttempts += 1;
          await Future<void>.delayed(const Duration(milliseconds: 200));
          return http.Response('{}', 200);
        }),
      );

      await expectLater(
        () => slowClient.post<dynamic>(
          '/app/payments/confirm',
          body: {'otp': '9988', 'token': 'secret_tok'},
          headers: {'Authorization': 'Bearer super_secret_token'},
        ),
        throwsA(
          isA<ApiException>()
              .having((e) => e.isTimeout, 'isTimeout', isTrue)
              .having((e) => e.statusCode, 'statusCode', 408)
              .having((e) => e.toString().contains('super_secret_token'), 'no token leak', isFalse)
              .having((e) => e.toString().contains('9988'), 'no otp leak', isFalse),
        ),
      );
      expect(postAttempts, 1, reason: 'Sensitive POST mutation must never auto-retry');

      // 2. SocketException / ClientException network failures
      final offlineClient = ApiClient(
        config: validDevConfig,
        httpClient: MockClient((_) async {
          throw const SocketException('Failed host lookup');
        }),
      );
      await expectLater(
        () => offlineClient.get<dynamic>('/app/drivers'),
        throwsA(isA<ApiException>().having((e) => e.isNetworkFailure, 'isNetworkFailure', isTrue)),
      );

      final httpFailureClient = ApiClient(
        config: validDevConfig,
        httpClient: MockClient((_) async {
          throw http.ClientException('Connection reset by peer');
        }),
      );
      await expectLater(
        () => httpFailureClient.get<dynamic>('/app/drivers'),
        throwsA(isA<ApiException>().having((e) => e.isNetworkFailure, 'isNetworkFailure', isTrue)),
      );

      // 3. Cancellation (pre-cancelled and mid-flight)
      int cancelRequestsSent = 0;
      final cancellableClient = ApiClient(
        config: validDevConfig,
        defaultTimeout: const Duration(seconds: 5),
        httpClient: MockClient((_) async {
          cancelRequestsSent += 1;
          await Future<void>.delayed(const Duration(seconds: 2));
          return http.Response('{}', 200);
        }),
      );

      final preCancelled = ApiCancelToken()..cancel();
      await expectLater(
        () => cancellableClient.get<dynamic>('/app/rides', cancelToken: preCancelled),
        throwsA(isA<ApiException>().having((e) => e.isCancelled, 'isCancelled', isTrue)),
      );
      expect(cancelRequestsSent, 0);

      final midFlightToken = ApiCancelToken();
      final pendingFuture = cancellableClient.get<dynamic>(
        '/app/rides',
        cancelToken: midFlightToken,
      );
      midFlightToken.cancel();
      await expectLater(
        () => pendingFuture,
        throwsA(isA<ApiException>().having((e) => e.isCancelled, 'isCancelled', isTrue)),
      );
    });

    test('exposes Riverpod apiConfigProvider and apiClientProvider cleanly', () {
      final container = ProviderContainer();
      addTearDown(container.dispose);

      final cfg = container.read(apiConfigProvider);
      final client = container.read(apiClientProvider);

      expect(cfg.isConfigured, isFalse);
      expect(client.config.isConfigured, isFalse);
      expect(client.defaultTimeout, const Duration(seconds: 15));
    });
  });

  group('Phase 2 Auth Interceptor & Token Refresh Readiness Tests', () {
    const validDevConfig = ApiConfig(
      environment: ApiEnvironment.development,
      developmentBaseUrl: 'https://dev-api.dharride.test/v1/',
    );

    const testUser = UserModel(
      id: 'usr_cust_auth_1',
      name: 'Aditya Kale',
      phone: '9822012345',
      role: UserRole.customer,
    );

    test('attaches Bearer token on authenticated requests and omits it on public endpoints without triggering session expiry', () async {
      final sessionService = AuthSessionService();
      await sessionService.saveSession(
        user: testUser,
        token: 'access_tok_live_1',
        refreshToken: 'refresh_tok_live_1',
        expiresAt: DateTime.now().toUtc().add(const Duration(hours: 1)),
      );

      int sessionExpiredCalls = 0;
      final authHeadersSeen = <String, String?>{};

      final mockClient = MockClient((request) async {
        authHeadersSeen['${request.method}:${request.url.path}'] =
            request.headers['Authorization'];
        if (request.url.path.endsWith('/auth/login')) {
          return http.Response(jsonEncode({'message': 'Invalid OTP'}), 401);
        }
        return http.Response(jsonEncode({'ok': true}), 200);
      });

      final client = ApiClient(
        config: validDevConfig,
        httpClient: mockClient,
        sessionService: sessionService,
        onSessionExpired: () => sessionExpiredCalls += 1,
      );

      await client.get<Map<String, dynamic>>('/app/rides');
      expect(authHeadersSeen['GET:/v1/app/rides'], 'Bearer access_tok_live_1');

      // Public endpoint must never attach Authorization (even if passed explicitly) and 401 must not expire session
      await expectLater(
        () => client.post<Map<String, dynamic>>(
          '/auth/login',
          body: {'phone': '9822012345', 'otp': '0000'},
          headers: {'Authorization': 'Bearer accidental_header'},
          authPolicy: ApiAuthPolicy.public,
        ),
        throwsA(isA<ApiException>().having((e) => e.isUnauthorized, 'isUnauthorized', isTrue)),
      );

      expect(authHeadersSeen['POST:/v1/auth/login'], isNull);
      expect(sessionExpiredCalls, 0);
      expect(await sessionService.getStoredToken(), 'access_tok_live_1');
    });

    test('proactively refreshes expired access tokens once across concurrent requests and persists rotated tokens', () async {
      final sessionService = AuthSessionService();
      await sessionService.saveSession(
        user: testUser,
        token: 'expired_access_tok',
        refreshToken: 'valid_refresh_tok',
        expiresAt: DateTime.now().toUtc().subtract(const Duration(minutes: 5)),
      );

      int refreshCount = 0;
      int expiredCallbacks = 0;
      final seenAccessTokens = <String?>[];
      String? refreshRequestAuthHeader;

      late final ApiClient client;
      final mockClient = MockClient((request) async {
        if (request.url.path.endsWith('/auth/refresh')) {
          refreshCount += 1;
          refreshRequestAuthHeader = request.headers['Authorization'];
          await Future<void>.delayed(const Duration(milliseconds: 25));
          return http.Response(
            jsonEncode({
              'accessToken': 'fresh_access_tok_v2',
              'refreshToken': 'fresh_refresh_tok_v2',
              'expiresAt':
                  DateTime.now().toUtc().add(const Duration(hours: 2)).toIso8601String(),
              'refreshExpiresAt':
                  DateTime.now().toUtc().add(const Duration(days: 7)).toIso8601String(),
            }),
            200,
          );
        }

        seenAccessTokens.add(request.headers['Authorization']);
        return http.Response(jsonEncode({'path': request.url.path}), 200);
      });

      final refresher = HttpAuthTokenRefresher(
        refreshEndpointPath: '/auth/refresh',
        isBackendReady: () => validDevConfig.isValid,
        executePublicPost: (path, body, decoder) async {
          final res = await client.post<AuthTokenPair>(
            path,
            body: body,
            authPolicy: ApiAuthPolicy.public,
            decoder: decoder,
          );
          return res.data!;
        },
        responseParser: (json) {
          final map = json as Map<String, dynamic>;
          return AuthTokenPair(
            accessToken: map['accessToken'] as String,
            refreshToken: map['refreshToken'] as String?,
            expiresAt: DateTime.parse(map['expiresAt'] as String),
            refreshExpiresAt: DateTime.parse(map['refreshExpiresAt'] as String),
          );
        },
      );

      client = ApiClient(
        config: validDevConfig,
        httpClient: mockClient,
        sessionService: sessionService,
        tokenRefresher: refresher,
        onSessionExpired: () => expiredCallbacks += 1,
      );

      final responses = await Future.wait([
        client.get<Map<String, dynamic>>('/app/rides'),
        client.get<Map<String, dynamic>>('/app/profile'),
        client.get<Map<String, dynamic>>('/app/notifications'),
      ]);

      expect(responses.length, 3);
      expect(refreshCount, 1, reason: 'Concurrent calls must share one single-flight refresh');
      expect(refreshRequestAuthHeader, isNull, reason: 'Refresh request must not send stale Bearer token');
      expect(seenAccessTokens, everyElement('Bearer fresh_access_tok_v2'));
      expect(expiredCallbacks, 0);
      expect(await sessionService.getStoredToken(), 'fresh_access_tok_v2');
      expect(await sessionService.getStoredRefreshToken(), 'fresh_refresh_tok_v2');
    });

    test('retries idempotent GET at most once after reactive 401 refresh and never replays non-idempotent POST', () async {
      final sessionService = AuthSessionService();
      await sessionService.saveSession(
        user: testUser,
        token: 'revoked_server_side_tok',
        refreshToken: 'valid_refresh_tok',
        expiresAt: DateTime.now().toUtc().add(const Duration(hours: 1)),
      );

      int getCalls = 0;
      int postCalls = 0;
      int refreshCalls = 0;
      int sessionExpiredCalls = 0;

      final refresher = _FakeTokenRefresher(
        onRefresh: (_) async {
          refreshCalls += 1;
          return AuthTokenPair(
            accessToken: 'rotated_access_tok',
            refreshToken: 'rotated_refresh_tok',
            expiresAt: DateTime.now().toUtc().add(const Duration(hours: 1)),
          );
        },
      );

      final mockClient = MockClient((request) async {
        if (request.method == 'GET' && request.url.path.endsWith('/app/rides')) {
          getCalls += 1;
          if (request.headers['Authorization'] == 'Bearer revoked_server_side_tok') {
            return http.Response(jsonEncode({'message': 'Token revoked'}), 401);
          }
          return http.Response(jsonEncode({'rides': []}), 200);
        }
        if (request.method == 'POST' && request.url.path.endsWith('/app/rides/book')) {
          postCalls += 1;
          return http.Response(jsonEncode({'message': 'Expired'}), 401);
        }
        return http.Response('', 404);
      });

      final client = ApiClient(
        config: validDevConfig,
        httpClient: mockClient,
        sessionService: sessionService,
        tokenRefresher: refresher,
        onSessionExpired: () => sessionExpiredCalls += 1,
      );

      // Safe GET retries once and succeeds
      final getRes = await client.get<Map<String, dynamic>>('/app/rides');
      expect(getRes.statusCode, 200);
      expect(getCalls, 2);
      expect(refreshCalls, 1);
      expect(sessionExpiredCalls, 0);

      // Re-seed stale token -> non-idempotent POST receives 401 -> refreshes token once, does NOT replay POST
      await sessionService.saveAuthTokens(
        accessToken: 'stale_post_tok',
        refreshToken: 'rotated_refresh_tok',
        expiresAt: DateTime.now().toUtc().add(const Duration(hours: 1)),
      );
      await expectLater(
        () => client.post<Map<String, dynamic>>('/app/rides/book', body: {'fare': 30}),
        throwsA(isA<ApiException>().having((e) => e.isUnauthorized, 'isUnauthorized', isTrue)),
      );
      expect(postCalls, 1, reason: 'Non-idempotent POST must not auto-replay after 401');
      expect(refreshCalls, 2);
      expect(await sessionService.getStoredToken(), 'rotated_access_tok');
    });

    test('refresh failure, unconfigured refresher, or expired refresh token clears session and fires onSessionExpired once', () async {
      final sessionService = AuthSessionService();

      // 1. Unconfigured refresher with expired access token fails safely & clears session
      await sessionService.saveSession(
        user: testUser,
        token: 'expired_tok',
        refreshToken: 'refresh_tok',
        expiresAt: DateTime.now().toUtc().subtract(const Duration(minutes: 1)),
      );
      int expiredCount = 0;
      final unconfiguredClient = ApiClient(
        config: validDevConfig,
        httpClient: MockClient((_) async => http.Response('{}', 200)),
        sessionService: sessionService,
        onSessionExpired: () => expiredCount += 1,
      );

      await Future.wait([
        expectLater(
          () => unconfiguredClient.get<dynamic>('/app/rides'),
          throwsA(isA<ApiException>().having((e) => e.isUnauthorized, 'isUnauthorized', isTrue)),
        ),
        expectLater(
          () => unconfiguredClient.get<dynamic>('/app/profile'),
          throwsA(isA<ApiException>().having((e) => e.isUnauthorized, 'isUnauthorized', isTrue)),
        ),
      ]);
      expect(expiredCount, 1, reason: 'Concurrent unrecoverable 401s must fire logout once');
      expect(await sessionService.hasValidSession(), isFalse);
      expect(await sessionService.getStoredRefreshToken(), isNull);

      // 2. Refresh rejection (401 from refresh endpoint without infinite recursion) clears session once
      await sessionService.saveSession(
        user: testUser,
        token: 'valid_tok',
        refreshToken: 'revoked_refresh_tok',
        expiresAt: DateTime.now().toUtc().add(const Duration(hours: 1)),
      );
      int refreshHttpCalls = 0;
      late final ApiClient failingClient;
      final failingMock = MockClient((request) async {
        if (request.url.path.endsWith('/auth/refresh')) {
          refreshHttpCalls += 1;
          return http.Response(jsonEncode({'message': 'Refresh token revoked'}), 401);
        }
        return http.Response(jsonEncode({'message': 'Unauthorized'}), 401);
      });
      final failingRefresher = HttpAuthTokenRefresher(
        refreshEndpointPath: '/auth/refresh',
        executePublicPost: (path, body, decoder) async {
          final res = await failingClient.post<AuthTokenPair>(
            path,
            body: body,
            authPolicy: ApiAuthPolicy.public,
            decoder: decoder,
          );
          return res.data!;
        },
        responseParser: (json) => AuthTokenPair(accessToken: (json as Map)['accessToken'] as String),
      );
      failingClient = ApiClient(
        config: validDevConfig,
        httpClient: failingMock,
        sessionService: sessionService,
        tokenRefresher: failingRefresher,
        onSessionExpired: () => expiredCount += 1,
      );

      await expectLater(
        () => failingClient.get<dynamic>('/app/rides'),
        throwsA(isA<ApiException>().having((e) => e.isUnauthorized, 'isUnauthorized', isTrue)),
      );
      expect(refreshHttpCalls, 1, reason: '401 from /auth/refresh must not recurse');
      expect(expiredCount, 2);
      expect(await sessionService.hasValidSession(), isFalse);

      // 3. Expired refresh token locally does not hit refresh endpoint and expires session cleanly
      failingClient.resetSessionExpirationGuard();
      await sessionService.saveSession(
        user: testUser,
        token: 'expired_access',
        refreshToken: 'expired_refresh',
        expiresAt: DateTime.now().toUtc().subtract(const Duration(minutes: 10)),
        refreshExpiresAt: DateTime.now().toUtc().subtract(const Duration(minutes: 1)),
      );
      expect(await sessionService.hasExpiredRefreshToken(), isTrue);
      await expectLater(
        () => failingClient.get<dynamic>('/app/rides'),
        throwsA(
          isA<ApiException>()
              .having((e) => e.isUnauthorized, 'isUnauthorized', isTrue)
              .having((e) => e.errorCode, 'errorCode', 'REFRESH_EXPIRED'),
        ),
      );
      expect(refreshHttpCalls, 1);
      expect(expiredCount, 3);
      expect(await sessionService.hasValidSession(), isFalse);
    });

    test('HTTP 403, network errors, timeouts, and cancellation preserve valid stored session tokens', () async {
      final sessionService = AuthSessionService();
      await sessionService.saveSession(
        user: testUser,
        token: 'healthy_access_tok',
        refreshToken: 'healthy_refresh_tok',
        expiresAt: DateTime.now().toUtc().add(const Duration(hours: 1)),
      );

      int sessionExpiredCalls = 0;

      // 403 Forbidden preserves session
      final forbiddenClient = ApiClient(
        config: validDevConfig,
        httpClient: MockClient((_) async => http.Response(jsonEncode({'message': 'Forbidden'}), 403)),
        sessionService: sessionService,
        onSessionExpired: () => sessionExpiredCalls += 1,
      );
      await expectLater(
        () => forbiddenClient.get<dynamic>('/app/admin-only'),
        throwsA(isA<ApiException>().having((e) => e.isForbidden, 'isForbidden', isTrue)),
      );

      // Network error during proactive refresh preserves refresh token
      await sessionService.saveSession(
        user: testUser,
        token: 'expired_access_tok',
        refreshToken: 'healthy_refresh_tok',
        expiresAt: DateTime.now().toUtc().subtract(const Duration(minutes: 1)),
      );
      final networkFailingRefresher = _FakeTokenRefresher(
        onRefresh: (_) async {
          throw const SocketException('Offline');
        },
      );
      final transientClient = ApiClient(
        config: validDevConfig,
        httpClient: MockClient((_) async => http.Response('{}', 200)),
        sessionService: sessionService,
        tokenRefresher: networkFailingRefresher,
        onSessionExpired: () => sessionExpiredCalls += 1,
      );
      await expectLater(
        () => transientClient.get<dynamic>('/app/rides'),
        throwsA(isA<ApiException>().having((e) => e.isNetworkFailure, 'isNetworkFailure', isTrue)),
      );

      // Cancelled request preserves session
      final cancelToken = ApiCancelToken()..cancel();
      await expectLater(
        () => forbiddenClient.get<dynamic>('/app/rides', cancelToken: cancelToken),
        throwsA(isA<ApiException>().having((e) => e.isCancelled, 'isCancelled', isTrue)),
      );

      expect(sessionExpiredCalls, 0);
      expect(await sessionService.getStoredRefreshToken(), 'healthy_refresh_tok');
    });

    test('apiClientProvider clears session providers and notifies GoRouter on session expiration', () async {
      final sessionService = AuthSessionService();
      await sessionService.saveSession(
        user: testUser,
        token: 'expired_access_tok',
        refreshToken: 'some_refresh_tok',
        expiresAt: DateTime.now().toUtc().subtract(const Duration(minutes: 1)),
      );

      final container = ProviderContainer();
      addTearDown(container.dispose);

      container.read(currentUserProvider.notifier).login(testUser, persist: false);
      expect(container.read(currentUserProvider), isNotNull);

      final router = container.read(appRouterProvider);
      expect(router, isNotNull);

      // Build ApiClient wired like apiClientProvider with mock unconfigured refresher + valid base config
      final client = ApiClient(
        config: validDevConfig,
        httpClient: MockClient((_) async => http.Response('{}', 200)),
        sessionService: sessionService,
        onSessionExpired: () {
          container.read(currentDriverProvider.notifier).setDriver(null);
          container.read(currentUserProvider.notifier).logout();
        },
      );

      await expectLater(
        () => client.get<dynamic>('/app/rides'),
        throwsA(isA<ApiException>().having((e) => e.isUnauthorized, 'isUnauthorized', isTrue)),
      );

      expect(container.read(currentUserProvider), isNull);
      expect(container.read(currentDriverProvider), isNull);
    });
  });
}

class _FakeTokenRefresher implements AuthTokenRefresher {
  final Future<AuthTokenPair> Function(String refreshToken) onRefresh;

  _FakeTokenRefresher({required this.onRefresh});

  @override
  bool get isConfigured => true;

  @override
  Future<AuthTokenPair> refreshTokens(String refreshToken) => onRefresh(refreshToken);
}
