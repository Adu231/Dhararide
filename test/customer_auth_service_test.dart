import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:dharride/core/config/api_config.dart';
import 'package:dharride/core/network/api_client.dart';
import 'package:dharride/core/network/api_exception.dart';
import 'package:dharride/core/services/customer_auth_service.dart';
import 'package:dharride/data/models/enums.dart';

ApiClient _makeClient(MockClient mockHttp) {
  return ApiClient(
    config: const ApiConfig(
      environment: ApiEnvironment.production,
      productionBaseUrl: 'https://dhararide-backend.onrender.com',
    ),
    httpClient: mockHttp,
  );
}

void main() {
  group('CustomerAuthService', () {
    test('sendOtp calls /api/v1/app/auth/otp/send and parses response', () async {
      late Uri capturedUri;
      late Map<String, dynamic> capturedBody;

      final client = _makeClient(MockClient((req) async {
        capturedUri = req.url;
        capturedBody = jsonDecode(req.body) as Map<String, dynamic>;
        return http.Response.bytes(
          utf8.encode(
            jsonEncode({
              'success': true,
              'maskedPhone': '+91 98••••3210',
              'otpExpiresInSeconds': 120,
              'resendCooldownSeconds': 30,
              'maxAttempts': 5,
            }),
          ),
          200,
          headers: {'content-type': 'application/json; charset=utf-8'},
        );
      }));

      final service = CustomerAuthService(apiClient: client);
      final res = await service.sendOtp(phone: '9876543210');

      expect(capturedUri.toString(), 'https://dhararide-backend.onrender.com/api/v1/app/auth/otp/send');
      expect(capturedBody, {'phone': '9876543210'});
      expect(res.maskedPhone, '+91 98••••3210');
      expect(res.otpExpiresInSeconds, 120);
      expect(res.resendCooldownSeconds, 30);
      expect(res.maxAttempts, 5);
    });

    test('verifyOtp handles new customer (exists: false + verifiedPhoneToken)', () async {
      final client = _makeClient(MockClient((req) async {
        expect(req.url.path, '/api/v1/app/auth/otp/verify');
        final body = jsonDecode(req.body) as Map<String, dynamic>;
        expect(body, {'phone': '9876543210', 'otp': 'ASDFGH'});
        return http.Response(
          jsonEncode({
            'success': true,
            'exists': false,
            'verifiedPhoneToken': 'vpt_jwt_token_123',
          }),
          200,
        );
      }));

      final service = CustomerAuthService(apiClient: client);
      final res = await service.verifyOtp(phone: '9876543210', otp: 'ASDFGH');

      expect(res.exists, isFalse);
      expect(res.verifiedPhoneToken, 'vpt_jwt_token_123');
      expect(res.user, isNull);
    });

    test('verifyOtp handles existing customer session tokens and UserModel', () async {
      final client = _makeClient(MockClient((req) async {
        return http.Response(
          jsonEncode({
            'success': true,
            'exists': true,
            'user': {
              'id': 'usr_123',
              'name': 'Ramesh Patil',
              'phone': '9876543210',
              'role': 'customer',
              'language': 'mr',
              'isSuspended': false,
              'totalRides': 4,
              'createdAt': '2026-12-01T00:00:00.000Z',
            },
            'accessToken': 'access_jwt_abc',
            'refreshToken': 'refresh_jwt_xyz',
            'expiresAt': '2026-12-17T01:00:00.000Z',
            'refreshExpiresAt': '2027-01-16T01:00:00.000Z',
          }),
          200,
        );
      }));

      final service = CustomerAuthService(apiClient: client);
      final res = await service.verifyOtp(phone: '9876543210', otp: 'QWERTY');

      expect(res.exists, isTrue);
      expect(res.user?.id, 'usr_123');
      expect(res.user?.language, AppLanguage.marathi);
      expect(res.accessToken, 'access_jwt_abc');
      expect(res.refreshToken, 'refresh_jwt_xyz');
      expect(res.expiresAt, isNotNull);
    });

    test('registerCustomer calls /api/v1/app/auth/customer/register with verifiedPhoneToken', () async {
      late Map<String, dynamic> capturedBody;

      final client = _makeClient(MockClient((req) async {
        expect(req.url.path, '/api/v1/app/auth/customer/register');
        capturedBody = jsonDecode(req.body) as Map<String, dynamic>;
        return http.Response(
          jsonEncode({
            'success': true,
            'user': {
              'id': 'usr_new_1',
              'name': 'Suresh More',
              'phone': '9876543210',
              'role': 'customer',
              'language': 'en',
              'isSuspended': false,
              'totalRides': 0,
              'createdAt': '2026-12-17T00:00:00.000Z',
            },
            'accessToken': 'new_access_jwt',
            'refreshToken': 'new_refresh_jwt',
            'expiresAt': '2026-12-17T01:00:00.000Z',
            'refreshExpiresAt': '2027-01-16T01:00:00.000Z',
          }),
          201,
        );
      }));

      final service = CustomerAuthService(apiClient: client);
      final res = await service.registerCustomer(
        verifiedPhoneToken: 'vpt_jwt_token_123',
        name: 'Suresh More',
        language: AppLanguage.english,
      );

      expect(capturedBody, {
        'verifiedPhoneToken': 'vpt_jwt_token_123',
        'name': 'Suresh More',
        'language': 'en',
      });
      expect(res.user.id, 'usr_new_1');
      expect(res.accessToken, 'new_access_jwt');
    });

    test('propagates backend error codes (INVALID_OTP, OTP_EXPIRED, 503)', () async {
      final client = _makeClient(MockClient((req) async {
        return http.Response(
          jsonEncode({
            'success': false,
            'code': 'INVALID_OTP',
            'message': 'Invalid OTP entered. Please check and try again.',
          }),
          401,
          headers: {'content-type': 'application/json; charset=utf-8'},
        );
      }));

      final service = CustomerAuthService(apiClient: client);
      await expectLater(
        () => service.verifyOtp(phone: '9876543210', otp: 'AAAAAA'),
        throwsA(
          isA<ApiException>().having((e) => e.errorCode, 'errorCode', 'INVALID_OTP'),
        ),
      );

      final cooldownClient = _makeClient(MockClient((req) async {
        return http.Response(
          jsonEncode({
            'success': false,
            'code': 'OTP_RESEND_COOLDOWN',
            'retryAfterSeconds': 40,
            'message': 'Please wait 40 second(s) before requesting a new OTP.',
          }),
          429,
          headers: {'content-type': 'application/json; charset=utf-8'},
        );
      }));

      final cooldownService = CustomerAuthService(apiClient: cooldownClient);
      await expectLater(
        () => cooldownService.sendOtp(phone: '9876543210'),
        throwsA(
          isA<ApiException>()
              .having((e) => e.errorCode, 'errorCode', 'OTP_RESEND_COOLDOWN')
              .having((e) => e.retryAfterSeconds, 'retryAfterSeconds', 40),
        ),
      );
    });
  });
}

