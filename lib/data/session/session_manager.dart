import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../models/enums.dart';
import '../models/user_model.dart';
import '../models/driver_model.dart';
import '../../core/localization/app_strings.dart';
import '../../core/services/auth_session_service.dart';

// Current User Notifier
class CurrentUserNotifier extends Notifier<UserModel?> {
  @override
  UserModel? build() => null;

  /// Updates the active user in session state.
  ///
  /// When [persist] is true, persists user profile data only unless an explicit
  /// backend-issued [accessToken] is supplied. Never generates synthetic JWTs or
  /// overwrites existing auth tokens during profile/language updates.
  void login(
    UserModel user, {
    String? accessToken,
    String? refreshToken,
    DateTime? expiresAt,
    DateTime? refreshExpiresAt,
    bool persist = true,
  }) {
    state = user;
    if (!persist) return;

    final sessionService = AuthSessionService();
    final trimmedToken = accessToken?.trim();
    if (trimmedToken != null && trimmedToken.isNotEmpty) {
      sessionService.saveSession(
        user: user,
        token: trimmedToken,
        refreshToken: refreshToken,
        expiresAt: expiresAt,
        refreshExpiresAt: refreshExpiresAt,
      );
    } else {
      sessionService.saveUserProfile(user);
    }
  }

  void logout() {
    state = null;
    AuthSessionService().clearSession();
  }

  /// Updates the active user's preferred language without touching auth tokens.
  void updateLanguage(AppLanguage language, {bool persist = true}) {
    if (state != null) {
      final updatedUser = state!.copyWith(language: language);
      state = updatedUser;
      if (persist) {
        AuthSessionService().saveUserProfile(updatedUser);
      }
    }
  }

  /// Updates the active user's display name in local state and cached user
  /// profile without altering mobile number, role, or authentication tokens.
  void updateProfileName(
    String trimmedName, {
    UserModel? fallbackUser,
    bool persist = true,
  }) {
    final cleanName = trimmedName.trim();
    if (cleanName.isEmpty) return;

    final baseUser = state ?? fallbackUser;
    if (baseUser == null) return;

    final updatedUser = baseUser.copyWith(name: cleanName);
    state = updatedUser;

    if (persist) {
      AuthSessionService().saveUserProfile(updatedUser);
    }
  }
}

final currentUserProvider = NotifierProvider<CurrentUserNotifier, UserModel?>(CurrentUserNotifier.new);

// Current Driver Notifier
class CurrentDriverNotifier extends Notifier<DriverModel?> {
  @override
  DriverModel? build() => null;

  void setDriver(DriverModel? driver) => state = driver;

  void updateAvailability(DriverAvailability availability) {
    if (state != null) {
      state = state!.copyWith(availability: availability);
    }
  }

  void updateVerification(DriverVerificationStatus status) {
    if (state != null) {
      state = state!.copyWith(verificationStatus: status);
    }
  }

  /// Updates ONLY the active driver's display name without touching mobile, vehicle, or KYC.
  void updateDisplayName(String trimmedName, {DriverModel? fallbackDriver}) {
    final cleanName = trimmedName.trim();
    if (cleanName.isEmpty) return;
    final baseDriver = state ?? fallbackDriver;
    if (baseDriver == null) return;
    state = baseDriver.copyWith(name: cleanName);
  }
}

final currentDriverProvider = NotifierProvider<CurrentDriverNotifier, DriverModel?>(CurrentDriverNotifier.new);

// Active Language Notifier
class LanguageNotifier extends Notifier<AppLanguage> {
  @override
  AppLanguage build() => AppLanguage.english;

  void toggleLanguage() {
    state = state == AppLanguage.english ? AppLanguage.marathi : AppLanguage.english;
  }

  void setLanguage(AppLanguage lang) => state = lang;
}

final languageProvider = NotifierProvider<LanguageNotifier, AppLanguage>(LanguageNotifier.new);

final stringsProvider = Provider<AppStrings>((ref) {
  final lang = ref.watch(languageProvider);
  return AppStrings(lang);
});

// Onboarding Notifier
class OnboardingNotifier extends Notifier<bool> {
  @override
  bool build() => false;

  void complete() => state = true;
}

final onboardingCompletedProvider = NotifierProvider<OnboardingNotifier, bool>(OnboardingNotifier.new);
