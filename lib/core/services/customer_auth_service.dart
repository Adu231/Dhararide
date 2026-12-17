import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../data/models/enums.dart';
import '../../data/models/user_model.dart';
import '../network/api_client.dart';
import '../network/api_exception.dart';
import '../network/auth_token_refresher.dart';

class CustomerSendOtpResult {
  final String maskedPhone;
  final int otpExpiresInSeconds;
  final int resendCooldownSeconds;
  final int maxAttempts;

  const CustomerSendOtpResult({
    required this.maskedPhone,
    required this.otpExpiresInSeconds,
    required this.resendCooldownSeconds,
    required this.maxAttempts,
  });
}

class CustomerVerifyOtpResult {
  final bool exists;
  final String? verifiedPhoneToken;
  final UserModel? user;
  final String? accessToken;
  final String? refreshToken;
  final DateTime? expiresAt;
  final DateTime? refreshExpiresAt;

  const CustomerVerifyOtpResult.newCustomer({
    required String this.verifiedPhoneToken,
  })  : exists = false,
        user = null,
        accessToken = null,
        refreshToken = null,
        expiresAt = null,
        refreshExpiresAt = null;

  const CustomerVerifyOtpResult.existingUser({
    required UserModel this.user,
    required String this.accessToken,
    this.refreshToken,
    this.expiresAt,
    this.refreshExpiresAt,
  })  : exists = true,
        verifiedPhoneToken = null;
}

class CustomerAuthSessionResult {
  final UserModel user;
  final String accessToken;
  final String? refreshToken;
  final DateTime? expiresAt;
  final DateTime? refreshExpiresAt;

  const CustomerAuthSessionResult({
    required this.user,
    required this.accessToken,
    this.refreshToken,
    this.expiresAt,
    this.refreshExpiresAt,
  });
}

/// Centralized Customer OTP & Registration API service backed by [ApiClient].
class CustomerAuthService {
  final ApiClient apiClient;

  const CustomerAuthService({required this.apiClient});

  Future<CustomerSendOtpResult> sendOtp({
    required String phone,
    ApiCancelToken? cancelToken,
  }) async {
    final response = await apiClient.post<CustomerSendOtpResult>(
      '/api/v1/app/auth/otp/send',
      body: {'phone': phone.trim()},
      authPolicy: ApiAuthPolicy.public,
      cancelToken: cancelToken,
      decoder: _decodeSendOtpResponse,
    );
    return response.data!;
  }

  Future<CustomerVerifyOtpResult> verifyOtp({
    required String phone,
    required String otp,
    String? deviceFingerprint,
    ApiCancelToken? cancelToken,
  }) async {
    final body = <String, dynamic>{
      'phone': phone.trim(),
      'otp': otp.trim(),
      if (deviceFingerprint != null && deviceFingerprint.trim().isNotEmpty)
        'deviceFingerprint': deviceFingerprint.trim(),
    };
    final response = await apiClient.post<CustomerVerifyOtpResult>(
      '/api/v1/app/auth/otp/verify',
      body: body,
      authPolicy: ApiAuthPolicy.public,
      cancelToken: cancelToken,
      decoder: _decodeVerifyOtpResponse,
    );
    return response.data!;
  }

  Future<CustomerAuthSessionResult> registerCustomer({
    required String verifiedPhoneToken,
    required String name,
    required AppLanguage language,
    String? deviceFingerprint,
    ApiCancelToken? cancelToken,
  }) async {
    final body = <String, dynamic>{
      'verifiedPhoneToken': verifiedPhoneToken.trim(),
      'name': name.trim(),
      'language': language.code,
      if (deviceFingerprint != null && deviceFingerprint.trim().isNotEmpty)
        'deviceFingerprint': deviceFingerprint.trim(),
    };
    final response = await apiClient.post<CustomerAuthSessionResult>(
      '/api/v1/app/auth/customer/register',
      body: body,
      authPolicy: ApiAuthPolicy.public,
      cancelToken: cancelToken,
      decoder: _decodeRegisterResponse,
    );
    return response.data!;
  }

  static Map<String, dynamic> _requireJsonMap(dynamic json) {
    if (json is! Map<String, dynamic>) {
      throw const ApiException(
        type: ApiErrorType.invalidResponse,
        message: 'Unexpected response format from authentication server.',
      );
    }
    return json;
  }

  static CustomerSendOtpResult _decodeSendOtpResponse(dynamic json) {
    final map = _requireJsonMap(json);
    if (map['success'] != true) {
      throw const ApiException(
        type: ApiErrorType.invalidResponse,
        message: 'OTP send was not confirmed by server.',
      );
    }
    return CustomerSendOtpResult(
      maskedPhone: (map['maskedPhone'] as String?) ?? '',
      otpExpiresInSeconds: (map['otpExpiresInSeconds'] as num?)?.toInt() ?? 120,
      resendCooldownSeconds: (map['resendCooldownSeconds'] as num?)?.toInt() ?? 30,
      maxAttempts: (map['maxAttempts'] as num?)?.toInt() ?? 5,
    );
  }

  static CustomerVerifyOtpResult _decodeVerifyOtpResponse(dynamic json) {
    final map = _requireJsonMap(json);
    if (map['success'] != true || map['exists'] is! bool) {
      throw const ApiException(
        type: ApiErrorType.invalidResponse,
        message: 'Invalid OTP verification response from server.',
      );
    }

    final exists = map['exists'] as bool;
    if (!exists) {
      final token = (map['verifiedPhoneToken'] as String?)?.trim() ?? '';
      if (token.isEmpty) {
        throw const ApiException(
          type: ApiErrorType.invalidResponse,
          message: 'Missing verification token for new customer registration.',
        );
      }
      return CustomerVerifyOtpResult.newCustomer(verifiedPhoneToken: token);
    }

    final session = _decodeSessionPayload(map);
    return CustomerVerifyOtpResult.existingUser(
      user: session.user,
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
      expiresAt: session.expiresAt,
      refreshExpiresAt: session.refreshExpiresAt,
    );
  }

  static CustomerAuthSessionResult _decodeRegisterResponse(dynamic json) {
    final map = _requireJsonMap(json);
    if (map['success'] != true) {
      throw const ApiException(
        type: ApiErrorType.invalidResponse,
        message: 'Invalid registration response from server.',
      );
    }
    return _decodeSessionPayload(map);
  }

  static CustomerAuthSessionResult _decodeSessionPayload(Map<String, dynamic> map) {
    final userRaw = map['user'];
    if (userRaw is! Map<String, dynamic>) {
      throw const ApiException(
        type: ApiErrorType.invalidResponse,
        message: 'Missing user profile in authentication response.',
      );
    }
    final user = UserModel.fromJson(userRaw);
    final accessToken = (map['accessToken'] as String?)?.trim() ?? '';
    if (user.id.isEmpty || accessToken.isEmpty) {
      throw const ApiException(
        type: ApiErrorType.invalidResponse,
        message: 'Incomplete session credentials in authentication response.',
      );
    }
    final refreshToken = (map['refreshToken'] as String?)?.trim();
    final expiresAtStr = map['expiresAt'] as String?;
    final refreshExpiresAtStr = map['refreshExpiresAt'] as String?;

    return CustomerAuthSessionResult(
      user: user,
      accessToken: accessToken,
      refreshToken: (refreshToken != null && refreshToken.isNotEmpty) ? refreshToken : null,
      expiresAt: expiresAtStr != null ? DateTime.tryParse(expiresAtStr) : null,
      refreshExpiresAt:
          refreshExpiresAtStr != null ? DateTime.tryParse(refreshExpiresAtStr) : null,
    );
  }
}

final customerAuthServiceProvider = Provider<CustomerAuthService>((ref) {
  final apiClient = ref.watch(apiClientProvider);
  return CustomerAuthService(apiClient: apiClient);
});

