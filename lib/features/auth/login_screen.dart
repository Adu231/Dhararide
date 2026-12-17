import 'dart:async';
import 'package:flutter/foundation.dart' show kDebugMode;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/brand/brand_config.dart';
import '../../core/localization/app_strings.dart';
import '../../core/network/api_exception.dart';
import '../../core/services/customer_auth_service.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/auto_rickshaw_icon.dart';
import '../../core/widgets/custom_buttons.dart';
import '../../core/widgets/responsive_container.dart';
import '../../data/demo/demo_data.dart';
import '../../data/models/enums.dart';
import '../../data/repositories/api_repository_support.dart';
import '../../data/repositories/driver_repository.dart';
import '../../data/repositories/ride_repository.dart';
import '../../data/repositories/user_repository.dart';
import '../../data/session/session_manager.dart';

/// Outcome returned by an OTP verification hook when backend auth is connected.
enum OtpVerificationStatus {
  verified,
  incorrectOtp,
  expired,
  retryLimitExhausted,
}

class LoginScreen extends ConsumerStatefulWidget {
  /// Gates development quick-login shortcuts behind [kDebugMode].
  /// Defaults to [kDebugMode] and can be overridden in tests to verify
  /// release/production UI behavior.
  final bool enableDevTools;
  final int resendCooldownSeconds;
  final int otpExpirySeconds;
  final int maxOtpAttempts;
  final Future<OtpVerificationStatus> Function(String phone, String otp)?
      onVerifyOtp;

  const LoginScreen({
    super.key,
    this.enableDevTools = kDebugMode,
    this.resendCooldownSeconds = 40,
    this.otpExpirySeconds = 120,
    this.maxOtpAttempts = 5,
    this.onVerifyOtp,
  });

  @override
  ConsumerState<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends ConsumerState<LoginScreen> {
  final _phoneController = TextEditingController();
  final _otpController = TextEditingController();

  Timer? _resendTimer;
  Timer? _expiryTimer;
  bool _isOtpSent = false;
  bool _isLoading = false;
  int _resendSecondsRemaining = 0;
  int _otpExpirySecondsRemaining = 0;
  bool _otpExpired = false;
  int _otpAttempts = 0;
  String? _inlineError;

  @override
  void dispose() {
    _cancelTimers();
    _phoneController.dispose();
    _otpController.dispose();
    super.dispose();
  }

  void _cancelTimers() {
    _resendTimer?.cancel();
    _resendTimer = null;
    _expiryTimer?.cancel();
    _expiryTimer = null;
  }

  void _startOtpTimers({int? resendSeconds, int? expirySeconds}) {
    _cancelTimers();
    _resendSecondsRemaining = resendSeconds ?? widget.resendCooldownSeconds;
    _otpExpirySecondsRemaining = expirySeconds ?? widget.otpExpirySeconds;
    _otpExpired = _otpExpirySecondsRemaining <= 0;

    if (_resendSecondsRemaining > 0) {
      _resendTimer = Timer.periodic(const Duration(seconds: 1), (timer) {
        if (!mounted) {
          timer.cancel();
          return;
        }
        if (_resendSecondsRemaining <= 1) {
          timer.cancel();
          setState(() => _resendSecondsRemaining = 0);
        } else {
          setState(() => _resendSecondsRemaining--);
        }
      });
    }

    if (_otpExpirySecondsRemaining > 0) {
      _expiryTimer = Timer.periodic(const Duration(seconds: 1), (timer) {
        if (!mounted) {
          timer.cancel();
          return;
        }
        if (_otpExpirySecondsRemaining <= 1) {
          timer.cancel();
          final strings = ref.read(stringsProvider);
          setState(() {
            _otpExpirySecondsRemaining = 0;
            _otpExpired = true;
            _inlineError = strings.otpExpiredError;
          });
        } else {
          setState(() => _otpExpirySecondsRemaining--);
        }
      });
    }
  }

  void _resetOtpFlow() {
    _cancelTimers();
    _otpController.clear();
    setState(() {
      _isOtpSent = false;
      _resendSecondsRemaining = 0;
      _otpExpirySecondsRemaining = 0;
      _otpExpired = false;
      _otpAttempts = 0;
      _inlineError = null;
    });
  }

  String _formatCountdown(int totalSeconds) {
    final mins = totalSeconds ~/ 60;
    final secs = totalSeconds % 60;
    return '${mins.toString().padLeft(2, '0')}:${secs.toString().padLeft(2, '0')}';
  }

  String get _cleanPhone =>
      _phoneController.text.trim().replaceAll('+91', '').replaceAll(' ', '').replaceAll('-', '');

  bool get _isRetryLimitExhausted => _otpAttempts >= widget.maxOtpAttempts;

  Future<void> _handleSendOtp() async {
    if (_isLoading || (_isOtpSent && _resendSecondsRemaining > 0)) return;
    final phone = _cleanPhone;
    final strings = ref.read(stringsProvider);

    if (phone.length < 10 || !RegExp(r'^[6-9]\d{9}$').hasMatch(phone)) {
      setState(() => _inlineError = strings.invalidMobileError);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            strings.invalidMobileError,
            style: const TextStyle(color: Colors.white),
          ),
          backgroundColor: AppColors.error,
        ),
      );
      return;
    }

    setState(() {
      _isLoading = true;
      _inlineError = null;
    });

    final isApiMode =
        ref.read(repositoryDataSourceModeProvider) == RepositoryDataSourceMode.api;

    if (isApiMode) {
      try {
        final result = await ref
            .read(customerAuthServiceProvider)
            .sendOtp(phone: phone);
        if (!mounted) return;
        _otpController.clear();
        setState(() {
          _isLoading = false;
          _isOtpSent = true;
          _otpAttempts = 0;
          _inlineError = null;
          _startOtpTimers(
            resendSeconds: result.resendCooldownSeconds,
            expirySeconds: result.otpExpiresInSeconds,
          );
        });

        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              strings.isMr
                  ? '+91 $phone वर ६-अक्षरी OTP पाठवला आहे'
                  : '6-letter OTP sent to +91 $phone',
              style: const TextStyle(color: Colors.white),
            ),
            backgroundColor: AppColors.success,
            duration: const Duration(seconds: 3),
          ),
        );
      } on ApiException catch (e) {
        if (!mounted) return;
        final errorMsg = _mapSendOtpErrorMessage(e, strings);
        setState(() {
          _isLoading = false;
          _inlineError = errorMsg;
          if (e.errorCode == 'OTP_RESEND_COOLDOWN' &&
              e.retryAfterSeconds != null &&
              e.retryAfterSeconds! > 0) {
            _syncResendCooldownTimer(e.retryAfterSeconds!);
          }
        });
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(errorMsg, style: const TextStyle(color: Colors.white)),
            backgroundColor: AppColors.error,
          ),
        );
      } catch (_) {
        if (!mounted) return;
        setState(() {
          _isLoading = false;
          _inlineError = strings.otpSendFailedError;
        });
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              strings.otpSendFailedError,
              style: const TextStyle(color: Colors.white),
            ),
            backgroundColor: AppColors.error,
          ),
        );
      }
      return;
    }

    // Development/test-only local simulation when no backend API URL is configured
    Future.delayed(const Duration(milliseconds: 350), () {
      if (!mounted) return;
      _otpController.clear();
      setState(() {
        _isLoading = false;
        _isOtpSent = true;
        _otpAttempts = 0;
        _inlineError = null;
        _startOtpTimers();
      });

      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            strings.isMr
                ? '+91 $phone वर ६-अक्षरी OTP पाठवला आहे'
                : '6-letter OTP sent to +91 $phone',
            style: const TextStyle(color: Colors.white),
          ),
          backgroundColor: AppColors.success,
          duration: const Duration(seconds: 3),
        ),
      );
    });
  }

  void _syncResendCooldownTimer(int seconds) {
    _resendTimer?.cancel();
    _resendSecondsRemaining = seconds;
    if (_resendSecondsRemaining > 0) {
      _resendTimer = Timer.periodic(const Duration(seconds: 1), (timer) {
        if (!mounted) {
          timer.cancel();
          return;
        }
        if (_resendSecondsRemaining <= 1) {
          timer.cancel();
          setState(() => _resendSecondsRemaining = 0);
        } else {
          setState(() => _resendSecondsRemaining--);
        }
      });
    }
  }

  String _mapSendOtpErrorMessage(ApiException e, AppStrings strings) {
    if (e.isBackendNotConfigured) {
      return strings.otpVerificationUnavailableError;
    }
    if (e.isTimeout || e.isNetworkFailure) {
      return strings.otpNetworkError;
    }
    if (e.errorCode == 'RATE_LIMIT_EXCEEDED' && e.retryAfterSeconds != null) {
      return '${e.message} (Retry in ${e.retryAfterSeconds}s)';
    }
    if (e.message.trim().isNotEmpty) {
      return e.message;
    }
    return strings.otpSendFailedError;
  }

  Future<void> _handleVerifyOtp() async {
    final otp = _otpController.text.trim().toUpperCase();
    final phone = _cleanPhone;
    final strings = ref.read(stringsProvider);

    if (_otpExpired || _otpExpirySecondsRemaining <= 0) {
      setState(() {
        _otpExpired = true;
        _inlineError = strings.otpExpiredError;
      });
      return;
    }

    if (_isRetryLimitExhausted) {
      setState(() {
        _inlineError = strings.otpRetryLimitExhaustedError;
      });
      return;
    }

    if (!RegExp(r'^[A-Z]{6}$').hasMatch(otp)) {
      setState(() => _inlineError = strings.invalidOtpFormatError);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            strings.invalidOtpFormatError,
            style: const TextStyle(color: Colors.white),
          ),
          backgroundColor: AppColors.error,
        ),
      );
      return;
    }

    setState(() {
      _isLoading = true;
      _inlineError = null;
    });

    final isApiMode =
        ref.read(repositoryDataSourceModeProvider) == RepositoryDataSourceMode.api;

    if (widget.onVerifyOtp == null && isApiMode) {
      try {
        final verifyResult = await ref
            .read(customerAuthServiceProvider)
            .verifyOtp(phone: phone, otp: otp);
        if (!mounted) return;

        _cancelTimers();
        setState(() => _isLoading = false);

        if (!verifyResult.exists) {
          context.push(
            '/customer-register?phone=$phone',
            extra: {'verifiedPhoneToken': verifyResult.verifiedPhoneToken},
          );
          return;
        }

        final existingUser = verifyResult.user!;
        if (existingUser.role == UserRole.admin) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text(
                strings.isMr
                    ? 'ॲडमिन पॅनेल केवळ वेब पोर्टलवरून उपलब्ध आहे.'
                    : 'Admin Panel is only accessible via the separate web portal.',
                style: const TextStyle(color: Colors.white),
              ),
              backgroundColor: AppColors.error,
            ),
          );
          return;
        }

        ref.read(currentDriverProvider.notifier).setDriver(null);
        ref.read(rideRepositoryProvider.notifier).clearActiveRide();

        ref.read(currentUserProvider.notifier).login(
              existingUser,
              accessToken: verifyResult.accessToken,
              refreshToken: verifyResult.refreshToken,
              expiresAt: verifyResult.expiresAt,
              refreshExpiresAt: verifyResult.refreshExpiresAt,
              persist: true,
            );
        if (existingUser.language != ref.read(languageProvider)) {
          ref.read(languageProvider.notifier).setLanguage(existingUser.language);
        }

        if (existingUser.role == UserRole.driver) {
          final drivers = ref.read(driverRepositoryProvider);
          final driver = drivers
              .where((d) =>
                  (d.userId.isNotEmpty && d.userId == existingUser.id) ||
                  (existingUser.phone.isNotEmpty && d.phone == existingUser.phone))
              .firstOrNull;
          ref.read(currentDriverProvider.notifier).setDriver(driver);
          if (driver == null || driver.verificationStatus == DriverVerificationStatus.pending) {
            context.go('/driver/pending');
          } else {
            context.go('/driver/home');
          }
        } else {
          context.go('/customer/home');
        }
        return;
      } on ApiException catch (e) {
        if (!mounted) return;
        final code = e.errorCode?.trim();
        if (code == 'OTP_EXPIRED') {
          _expiryTimer?.cancel();
          setState(() {
            _isLoading = false;
            _otpExpired = true;
            _otpExpirySecondsRemaining = 0;
            _inlineError = strings.otpExpiredError;
          });
          return;
        }
        if (code == 'OTP_MAX_ATTEMPTS_EXCEEDED') {
          setState(() {
            _isLoading = false;
            _otpAttempts = widget.maxOtpAttempts;
            _inlineError = strings.otpRetryLimitExhaustedError;
          });
          return;
        }
        if (code == 'INVALID_OTP') {
          setState(() {
            _isLoading = false;
            _otpAttempts += 1;
            final remaining = widget.maxOtpAttempts - _otpAttempts;
            _inlineError = remaining > 0
                ? strings.incorrectOtpAttemptsRemaining(remaining)
                : strings.otpRetryLimitExhaustedError;
          });
          return;
        }
        setState(() {
          _isLoading = false;
          _inlineError = (e.isTimeout || e.isNetworkFailure)
              ? strings.otpNetworkError
              : (e.isBackendNotConfigured
                  ? strings.otpVerificationUnavailableError
                  : e.message);
        });
        return;
      } catch (_) {
        if (!mounted) return;
        setState(() {
          _isLoading = false;
          _inlineError = strings.otpNetworkError;
        });
        return;
      }
    }

    OtpVerificationStatus verificationStatus = OtpVerificationStatus.verified;
    if (widget.onVerifyOtp != null) {
      verificationStatus = await widget.onVerifyOtp!(phone, otp);
    } else {
      await Future.delayed(const Duration(milliseconds: 300));
    }

    if (!mounted) return;

    switch (verificationStatus) {
      case OtpVerificationStatus.incorrectOtp:
        setState(() {
          _isLoading = false;
          _otpAttempts += 1;
          final remaining = widget.maxOtpAttempts - _otpAttempts;
          _inlineError = remaining > 0
              ? strings.incorrectOtpAttemptsRemaining(remaining)
              : strings.otpRetryLimitExhaustedError;
        });
        return;
      case OtpVerificationStatus.expired:
        _expiryTimer?.cancel();
        setState(() {
          _isLoading = false;
          _otpExpired = true;
          _otpExpirySecondsRemaining = 0;
          _inlineError = strings.otpExpiredError;
        });
        return;
      case OtpVerificationStatus.retryLimitExhausted:
        setState(() {
          _isLoading = false;
          _otpAttempts = widget.maxOtpAttempts;
          _inlineError = strings.otpRetryLimitExhaustedError;
        });
        return;
      case OtpVerificationStatus.verified:
        _cancelTimers();
        setState(() => _isLoading = false);
        break;
    }

    // Backend identifies user by phone number
    final userRepo = ref.read(userRepositoryProvider.notifier);
    final existingUser = userRepo.getUserByPhone(phone);

    if (existingUser != null) {
      if (existingUser.role == UserRole.admin) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              strings.isMr
                  ? 'ॲडमिन पॅनेल केवळ वेब पोर्टलवरून उपलब्ध आहे.'
                  : 'Admin Panel is only accessible via the separate web portal.',
              style: const TextStyle(color: Colors.white),
            ),
            backgroundColor: AppColors.error,
          ),
        );
        return;
      }

      // 1. Existing Account Flow: Restore authenticated session
      // Clear previous state to prevent leakage
      ref.read(currentDriverProvider.notifier).setDriver(null);
      ref.read(rideRepositoryProvider.notifier).clearActiveRide();

      // Save persistent session securely
      ref.read(currentUserProvider.notifier).login(existingUser, persist: true);
      if (existingUser.language != ref.read(languageProvider)) {
        ref.read(languageProvider.notifier).setLanguage(existingUser.language);
      }

      // Role-based routing determined strictly by backend user record
      if (existingUser.role == UserRole.driver) {
        final drivers = ref.read(driverRepositoryProvider);
        final driver = drivers
            .where((d) =>
                (d.userId.isNotEmpty && d.userId == existingUser.id) ||
                (existingUser.phone.isNotEmpty && d.phone == existingUser.phone))
            .firstOrNull;
        ref.read(currentDriverProvider.notifier).setDriver(driver);
        if (driver == null || driver.verificationStatus == DriverVerificationStatus.pending) {
          context.go('/driver/pending');
        } else {
          context.go('/driver/home');
        }
      } else {
        context.go('/customer/home');
      }
    } else {
      // 2. New Customer Flow: Navigate to minimal registration (Name + Language)
      context.push('/customer-register?phone=$phone');
    }
  }

  void _selectDemoAccount(String phone) {
    if (!widget.enableDevTools || !kDebugMode) return;
    _cancelTimers();
    _phoneController.text = phone;
    _otpController.clear();
    setState(() {
      _isOtpSent = false;
      _inlineError = null;
      _otpAttempts = 0;
      _otpExpired = false;
    });
    _handleSendOtp();
  }

  @override
  Widget build(BuildContext context) {
    final strings = ref.watch(stringsProvider);
    final isMr = strings.isMr;
    final theme = Theme.of(context);
    final isDark = theme.brightness == Brightness.dark;
    final onSurface = theme.colorScheme.onSurface;
    final surfaceColor = theme.colorScheme.surface;
    final secondaryText =
        isDark ? AppColors.darkTextSecondary : BrandConfig.textSecondary;
    final borderColor = isDark ? AppColors.darkBorder : AppColors.border;

    return ResponsiveContainer(
      child: SafeArea(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 20),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const SizedBox(height: 16),

                // Brand Header with DharRide Logo
                Center(
                  child: Column(
                    children: [
                      const AutoRickshawIcon(size: 68),
                      const SizedBox(height: 14),
                      Text(
                        BrandConfig.appName,
                        style: TextStyle(
                          fontSize: 28,
                          fontWeight: FontWeight.w900,
                          color: onSurface,
                          letterSpacing: -0.5,
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        strings.welcomeToDharRide,
                        style: TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.bold,
                          color: onSurface,
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        strings.enterMobilePrompt,
                        textAlign: TextAlign.center,
                        style: TextStyle(
                          fontSize: 13,
                          color: secondaryText,
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 28),

                // Common Entry Phone Number Input
                Text(
                  strings.mobileNumber,
                  style: TextStyle(
                    fontSize: 13.5,
                    fontWeight: FontWeight.bold,
                    color: onSurface,
                  ),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: _phoneController,
                  keyboardType: TextInputType.phone,
                  enabled: !_isLoading,
                  maxLength: 10,
                  style: TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w600,
                    color: onSurface,
                  ),
                  buildCounter: (context, {required currentLength, required isFocused, maxLength}) => null,
                  onChanged: (val) {
                    if (_isOtpSent) {
                      _resetOtpFlow();
                    } else if (_inlineError != null) {
                      setState(() => _inlineError = null);
                    }
                  },
                  inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                  decoration: InputDecoration(
                    prefixIcon: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 12),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(Icons.phone_android, size: 20, color: onSurface),
                          const SizedBox(width: 8),
                          Text(
                            '+91',
                            style: TextStyle(
                              fontSize: 15,
                              fontWeight: FontWeight.bold,
                              color: onSurface,
                            ),
                          ),
                          const SizedBox(width: 8),
                          Container(width: 1, height: 20, color: borderColor),
                        ],
                      ),
                    ),
                    hintText: isMr ? '१०-अंकी मोबाईल नंबर' : '10-digit mobile number',
                    hintStyle: TextStyle(
                      fontSize: 14,
                      color: context.textMutedAdaptive,
                    ),
                    contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
                    filled: true,
                    fillColor: surfaceColor,
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(14),
                      borderSide: BorderSide(color: borderColor),
                    ),
                    enabledBorder: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(14),
                      borderSide: BorderSide(color: borderColor),
                    ),
                  ),
                ),

                if (!_isOtpSent && _inlineError != null) ...[
                  const SizedBox(height: 10),
                  _buildInlineErrorBanner(context, _inlineError!),
                ],

                // Interactive OTP Input Card when OTP is sent
                if (_isOtpSent) ...[
                  const SizedBox(height: 20),
                  Container(
                    padding: const EdgeInsets.all(16),
                    decoration: BoxDecoration(
                      color: context.amberSurfaceAdaptive,
                      borderRadius: BorderRadius.circular(16),
                      border: Border.all(
                        color: isDark
                            ? BrandConfig.accentYellow.withValues(alpha: 0.45)
                            : BrandConfig.accentYellowDark.withValues(alpha: 0.45),
                      ),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Expanded(
                              child: Text(
                                strings.enterOtpTitle,
                                style: TextStyle(
                                  fontSize: 14,
                                  fontWeight: FontWeight.bold,
                                  color: onSurface,
                                ),
                              ),
                            ),
                            TextButton(
                              style: TextButton.styleFrom(
                                padding: EdgeInsets.zero,
                                minimumSize: Size.zero,
                                tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                              ),
                              onPressed: _isLoading ? null : _resetOtpFlow,
                              child: Text(
                                strings.changeMobileText,
                                style: TextStyle(
                                  fontSize: 12,
                                  fontWeight: FontWeight.bold,
                                  color: context.amberAccentAdaptive,
                                ),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 4),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Expanded(
                              child: Text(
                                '${strings.otpSentToNotice} +91 $_cleanPhone',
                                style: TextStyle(
                                  fontSize: 12,
                                  color: secondaryText,
                                ),
                              ),
                            ),
                            const SizedBox(width: 8),
                            Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 8,
                                vertical: 3,
                              ),
                              decoration: BoxDecoration(
                                color: _otpExpired
                                    ? (isDark
                                        ? const Color(0xFF3E1C1F)
                                        : const Color(0xFFFDECEA))
                                    : context.surfaceAdaptive,
                                borderRadius: BorderRadius.circular(8),
                                border: Border.all(
                                  color: _otpExpired
                                      ? AppColors.error.withValues(alpha: 0.5)
                                      : borderColor,
                                ),
                              ),
                              child: Text(
                                _otpExpired
                                    ? strings.otpExpiredBadge
                                    : strings.otpExpiresIn(
                                        _formatCountdown(_otpExpirySecondsRemaining),
                                      ),
                                style: TextStyle(
                                  fontSize: 11,
                                  fontWeight: FontWeight.w700,
                                  color: _otpExpired
                                      ? (isDark
                                          ? const Color(0xFFFFB4AB)
                                          : const Color(0xFFB71C1C))
                                      : secondaryText,
                                ),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 12),
                        TextField(
                          controller: _otpController,
                          keyboardType: TextInputType.text,
                          textCapitalization: TextCapitalization.characters,
                          autocorrect: false,
                          enableSuggestions: false,
                          enabled: !_isLoading && !_otpExpired && !_isRetryLimitExhausted,
                          maxLength: 6,
                          textAlign: TextAlign.center,
                          inputFormatters: [
                            FilteringTextInputFormatter.allow(RegExp(r'[a-zA-Z]')),
                            TextInputFormatter.withFunction(
                              (oldValue, newValue) => newValue.copyWith(
                                text: newValue.text.toUpperCase(),
                              ),
                            ),
                          ],
                          onChanged: (_) {
                            if (_inlineError != null && !_otpExpired && !_isRetryLimitExhausted) {
                              setState(() => _inlineError = null);
                            }
                          },
                          style: TextStyle(
                            fontSize: 22,
                            fontWeight: FontWeight.w900,
                            letterSpacing: 6,
                            color: onSurface,
                          ),
                          decoration: InputDecoration(
                            counterText: '',
                            hintText: '••••••',
                            hintStyle: TextStyle(
                              color: context.textMutedAdaptive,
                              letterSpacing: 6,
                            ),
                            filled: true,
                            fillColor: surfaceColor,
                            contentPadding: const EdgeInsets.symmetric(vertical: 12),
                            border: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(12),
                              borderSide: BorderSide(color: borderColor),
                            ),
                            enabledBorder: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(12),
                              borderSide: BorderSide(color: borderColor),
                            ),
                          ),
                        ),
                        if (_inlineError != null) ...[
                          const SizedBox(height: 10),
                          _buildInlineErrorBanner(context, _inlineError!),
                        ],
                        const SizedBox(height: 8),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.end,
                          children: [
                            TextButton(
                              onPressed: (_isLoading || _resendSecondsRemaining > 0)
                                  ? null
                                  : _handleSendOtp,
                              child: Text(
                                _resendSecondsRemaining > 0
                                    ? strings.resendOtpIn(_resendSecondsRemaining)
                                    : strings.resendOtpText,
                                style: TextStyle(
                                  fontSize: 12,
                                  fontWeight: FontWeight.bold,
                                  color: (_isLoading || _resendSecondsRemaining > 0)
                                      ? context.textMutedAdaptive
                                      : (isDark
                                          ? BrandConfig.accentYellow
                                          : BrandConfig.textPrimaryBlack),
                                ),
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ],

                const SizedBox(height: 20),

                // Primary Action Button (Continue / Verify & Continue)
                PrimaryButton(
                  text: _isLoading
                      ? (isMr ? 'कृपया प्रतीक्षा करा...' : 'Please wait...')
                      : (_isOtpSent ? strings.verifyAndContinue : strings.continueText),
                  enabled: !_isLoading &&
                      (!_isOtpSent || (!_otpExpired && !_isRetryLimitExhausted)),
                  isLoading: _isLoading,
                  onClick: _isLoading
                      ? null
                      : (_isOtpSent ? _handleVerifyOtp : _handleSendOtp),
                ),

                const SizedBox(height: 28),

                // Become a Driver Option
                Container(
                  padding: const EdgeInsets.all(16),
                  decoration: BoxDecoration(
                    color: surfaceColor,
                    borderRadius: BorderRadius.circular(16),
                    border: Border.all(color: borderColor),
                    boxShadow: [
                      BoxShadow(
                        color: Colors.black.withOpacity(0.03),
                        blurRadius: 8,
                        offset: const Offset(0, 2),
                      ),
                    ],
                  ),
                  child: Row(
                    children: [
                      Container(
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: isDark
                              ? context.amberSurfaceAdaptive
                              : BrandConfig.accentYellowLight,
                          borderRadius: BorderRadius.circular(12),
                        ),
                        child: Icon(
                          Icons.electric_rickshaw,
                          color: isDark
                              ? BrandConfig.accentYellow
                              : BrandConfig.textPrimaryBlack,
                          size: 26,
                        ),
                      ),
                      const SizedBox(width: 14),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              strings.becomeDriver,
                              style: TextStyle(
                                fontSize: 14.5,
                                fontWeight: FontWeight.bold,
                                color: onSurface,
                              ),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              strings.becomeDriverSubtitle,
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                fontSize: 11,
                                color: secondaryText,
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(width: 8),
                      ConstrainedBox(
                        constraints: const BoxConstraints(maxWidth: 136),
                        child: ElevatedButton(
                          style: ElevatedButton.styleFrom(
                            backgroundColor: BrandConfig.accentYellow,
                            foregroundColor: BrandConfig.textPrimaryBlack,
                            elevation: 0,
                            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                          ),
                          onPressed: () => context.go('/register'),
                          child: Text(
                            strings.applyAsDriver,
                            textAlign: TextAlign.center,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.bold),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),

                if (widget.enableDevTools && kDebugMode) ...[
                  const SizedBox(height: 28),

                  // Quick Demo Accounts for Development Testing Only
                  Center(
                    child: Text(
                      strings.loginDemoHint,
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                        color: secondaryText,
                      ),
                    ),
                  ),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Expanded(
                        child: _buildQuickDemoChip(
                          label: strings.demoCustomerBtn,
                          phone: DemoData.demoCustomer.phone,
                          icon: Icons.person_outline,
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: _buildQuickDemoChip(
                          label: strings.demoDriverBtn,
                          phone: DemoData.demoDriverUser.phone,
                          icon: Icons.electric_rickshaw_outlined,
                        ),
                      ),
                    ],
                  ),
                ],
                const SizedBox(height: 20),
              ],
            ),
          ),
        ),
    );
  }

  Widget _buildInlineErrorBanner(BuildContext context, String message) {
    final isDark = context.isDarkMode;
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
      decoration: BoxDecoration(
        color: isDark ? const Color(0xFF2D1618) : const Color(0xFFFDECEA),
        borderRadius: BorderRadius.circular(10),
        border: Border.all(
          color: AppColors.error.withValues(alpha: isDark ? 0.55 : 0.4),
        ),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(
            Icons.error_outline_rounded,
            size: 16,
            color: isDark ? const Color(0xFFFFB4AB) : const Color(0xFFB71C1C),
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              message,
              style: TextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w600,
                color: isDark ? const Color(0xFFFFB4AB) : const Color(0xFFB71C1C),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildQuickDemoChip({
    required String label,
    required String phone,
    required IconData icon,
  }) {
    final theme = Theme.of(context);
    final isDark = theme.brightness == Brightness.dark;
    final onSurface = theme.colorScheme.onSurface;
    return InkWell(
      onTap: () => _selectDemoAccount(phone),
      borderRadius: BorderRadius.circular(10),
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 6),
        decoration: BoxDecoration(
          color: isDark ? AppColors.darkSurface : AppColors.surface,
          borderRadius: BorderRadius.circular(10),
          border: Border.all(
            color: isDark ? AppColors.darkBorder : AppColors.border,
          ),
        ),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(icon, size: 14, color: onSurface),
            const SizedBox(width: 4),
            Flexible(
              child: Text(
                label,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  fontSize: 11.5,
                  fontWeight: FontWeight.bold,
                  color: onSurface,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
