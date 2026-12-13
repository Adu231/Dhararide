import 'dart:convert';
import 'package:flutter/widgets.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import '../../data/models/enums.dart';
import '../../data/models/user_model.dart';

/// Secure session service powered by [FlutterSecureStorage].
///
/// Separates cached user profile persistence from backend authentication token
/// management (`accessToken`, `refreshToken`, `expiresAt`). Never fabricates tokens,
/// never stores passwords or OTPs, and never treats expired or incomplete
/// sessions as authenticated.
class AuthSessionService {
  static final AuthSessionService _instance = AuthSessionService._internal();
  factory AuthSessionService() => _instance;
  AuthSessionService._internal();

  final FlutterSecureStorage _storage = const FlutterSecureStorage();

  static const String _keyToken = 'dharride_auth_token';
  static const String _keyRefreshToken = 'dharride_refresh_token';
  static const String _keyExpiresAt = 'dharride_auth_expires_at';
  static const String _keyRefreshExpiresAt = 'dharride_refresh_expires_at';
  static const String _keyUser = 'dharride_auth_user';
  static const String _keyTimestamp = 'dharride_auth_timestamp';

  bool get _isBindingReady {
    try {
      WidgetsBinding.instance;
      return true;
    } catch (_) {
      return false;
    }
  }

  /// Persist authentication tokens issued by the backend.
  ///
  /// Rejects empty access tokens and never modifies the cached user profile.
  Future<void> saveAuthTokens({
    required String accessToken,
    String? refreshToken,
    DateTime? expiresAt,
    DateTime? refreshExpiresAt,
  }) async {
    if (!_isBindingReady) return;
    final cleanToken = accessToken.trim();
    if (cleanToken.isEmpty) return;

    try {
      await _storage.write(key: _keyToken, value: cleanToken);

      final cleanRefresh = refreshToken?.trim();
      if (cleanRefresh != null && cleanRefresh.isNotEmpty) {
        await _storage.write(key: _keyRefreshToken, value: cleanRefresh);
      } else {
        await _storage.delete(key: _keyRefreshToken);
      }

      if (expiresAt != null) {
        await _storage.write(
          key: _keyExpiresAt,
          value: expiresAt.toUtc().toIso8601String(),
        );
      } else {
        await _storage.delete(key: _keyExpiresAt);
      }

      if (refreshExpiresAt != null) {
        await _storage.write(
          key: _keyRefreshExpiresAt,
          value: refreshExpiresAt.toUtc().toIso8601String(),
        );
      } else {
        await _storage.delete(key: _keyRefreshExpiresAt);
      }

      await _storage.write(
        key: _keyTimestamp,
        value: DateTime.now().toUtc().toIso8601String(),
      );
    } catch (e) {
      debugPrint('AuthSessionService.saveAuthTokens error: $e');
    }
  }

  /// Persist only the authenticated user profile data without writing or
  /// overwriting any authentication tokens or expiry metadata.
  Future<void> saveUserProfile(UserModel user) async {
    if (!_isBindingReady) return;
    try {
      await _storage.write(key: _keyUser, value: jsonEncode(user.toJson()));
    } catch (e) {
      debugPrint('AuthSessionService.saveUserProfile error: $e');
    }
  }

  /// Convenience helper for saving backend-authenticated tokens together with
  /// the corresponding user profile.
  Future<void> saveSession({
    required UserModel user,
    required String token,
    String? refreshToken,
    DateTime? expiresAt,
    DateTime? refreshExpiresAt,
  }) async {
    if (!_isBindingReady) return;
    final cleanToken = token.trim();
    if (cleanToken.isEmpty) return;

    await saveAuthTokens(
      accessToken: cleanToken,
      refreshToken: refreshToken,
      expiresAt: expiresAt,
      refreshExpiresAt: refreshExpiresAt,
    );
    await saveUserProfile(user);
  }

  Future<UserModel?> _readValidUserOnly() async {
    final userJsonStr = await _storage.read(key: _keyUser);
    if (userJsonStr == null || userJsonStr.trim().isEmpty) {
      return null;
    }

    final decoded = jsonDecode(userJsonStr);
    if (decoded is! Map<String, dynamic>) {
      return null;
    }

    final id = decoded['id'];
    final name = decoded['name'];
    final phone = decoded['phone'];
    final roleRaw = decoded['role'];

    if (id is! String ||
        id.trim().isEmpty ||
        name is! String ||
        name.trim().isEmpty ||
        phone is! String ||
        phone.trim().isEmpty ||
        roleRaw is! String ||
        !UserRole.values.any((r) => r.name == roleRaw)) {
      return null;
    }

    final user = UserModel.fromJson(decoded);
    if (user.isSuspended) {
      return null;
    }
    return user;
  }

  /// Returns stored token expiration timestamp if recorded.
  Future<DateTime?> getTokenExpiresAt() async {
    if (!_isBindingReady) return null;
    try {
      final raw = await _storage.read(key: _keyExpiresAt);
      if (raw == null || raw.trim().isEmpty) return null;
      return DateTime.tryParse(raw.trim())?.toUtc();
    } catch (e) {
      debugPrint('AuthSessionService.getTokenExpiresAt error: $e');
      return null;
    }
  }

  /// Returns true if a stored expiry timestamp is invalid or in the past.
  Future<bool> isAccessTokenExpired({DateTime? now}) async {
    if (!_isBindingReady) return true;
    try {
      final raw = await _storage.read(key: _keyExpiresAt);
      if (raw == null || raw.trim().isEmpty) {
        return false;
      }
      final parsed = DateTime.tryParse(raw.trim())?.toUtc();
      if (parsed == null) {
        return true;
      }
      final referenceNow = (now ?? DateTime.now()).toUtc();
      return !parsed.isAfter(referenceNow);
    } catch (e) {
      debugPrint('AuthSessionService.isAccessTokenExpired error: $e');
      return true;
    }
  }

  /// Retrieve stored valid, non-expired access token.
  /// Returns `null` when missing, empty, or expired.
  Future<String?> getStoredToken() async {
    if (!_isBindingReady) return null;
    try {
      final token = await _storage.read(key: _keyToken);
      if (token == null || token.trim().isEmpty) {
        return null;
      }
      if (await isAccessTokenExpired()) {
        return null;
      }
      return token.trim();
    } catch (e) {
      debugPrint('AuthSessionService.getStoredToken error: $e');
      return null;
    }
  }

  /// Returns true if a stored refresh token expiry timestamp is invalid or in the past.
  Future<bool> isRefreshTokenExpired({DateTime? now}) async {
    if (!_isBindingReady) return true;
    try {
      final raw = await _storage.read(key: _keyRefreshExpiresAt);
      if (raw == null || raw.trim().isEmpty) {
        return false;
      }
      final parsed = DateTime.tryParse(raw.trim())?.toUtc();
      if (parsed == null) {
        return true;
      }
      final referenceNow = (now ?? DateTime.now()).toUtc();
      return !parsed.isAfter(referenceNow);
    } catch (e) {
      debugPrint('AuthSessionService.isRefreshTokenExpired error: $e');
      return true;
    }
  }

  /// Returns true if a refresh token exists in storage whose expiry has passed.
  Future<bool> hasExpiredRefreshToken({DateTime? now}) async {
    if (!_isBindingReady) return false;
    try {
      final refreshToken = await _storage.read(key: _keyRefreshToken);
      if (refreshToken == null || refreshToken.trim().isEmpty) {
        return false;
      }
      return await isRefreshTokenExpired(now: now);
    } catch (e) {
      debugPrint('AuthSessionService.hasExpiredRefreshToken error: $e');
      return false;
    }
  }

  /// Retrieve stored refresh token (returns `null` if missing, empty, or expired).
  Future<String?> getStoredRefreshToken() async {
    if (!_isBindingReady) return null;
    try {
      final refreshToken = await _storage.read(key: _keyRefreshToken);
      if (refreshToken == null || refreshToken.trim().isEmpty) {
        return null;
      }
      if (await isRefreshTokenExpired()) {
        return null;
      }
      return refreshToken.trim();
    } catch (e) {
      debugPrint('AuthSessionService.getStoredRefreshToken error: $e');
      return null;
    }
  }

  /// Retrieve stored user only when paired with a valid, non-expired access
  /// token and complete non-suspended user data.
  Future<UserModel?> getStoredUser() async {
    if (!_isBindingReady) return null;
    try {
      final token = await getStoredToken();
      if (token == null) {
        return null;
      }
      return await _readValidUserOnly();
    } catch (e) {
      debugPrint('AuthSessionService.getStoredUser error: $e');
      return null;
    }
  }

  /// Check whether an active, complete, and non-expired session exists.
  Future<bool> hasValidSession() async {
    try {
      final storedUser = await getStoredUser();
      return storedUser != null;
    } catch (_) {
      return false;
    }
  }

  /// Clear only stored authentication tokens and expiry metadata.
  Future<void> clearAuthTokens() async {
    if (!_isBindingReady) return;
    try {
      await _storage.delete(key: _keyToken);
      await _storage.delete(key: _keyRefreshToken);
      await _storage.delete(key: _keyExpiresAt);
      await _storage.delete(key: _keyRefreshExpiresAt);
      await _storage.delete(key: _keyTimestamp);
    } catch (e) {
      debugPrint('AuthSessionService.clearAuthTokens error: $e');
    }
  }

  /// Securely clear tokens and cached user profile on logout or revocation.
  Future<void> clearSession() async {
    if (!_isBindingReady) return;
    try {
      await clearAuthTokens();
      await _storage.delete(key: _keyUser);
    } catch (e) {
      debugPrint('AuthSessionService.clearSession error: $e');
    }
  }
}
