import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/brand/brand_config.dart';
import '../../core/theme/app_colors.dart';
import '../../core/validation/display_name_validator.dart';
import '../../core/widgets/app_state_widgets.dart';
import '../../core/widgets/custom_buttons.dart';
import '../../core/widgets/responsive_container.dart';
import '../../data/models/driver_model.dart';
import '../../data/models/enums.dart';
import '../../data/repositories/driver_repository.dart';
import '../../data/repositories/user_repository.dart';
import '../../data/session/session_manager.dart';
import '../support/help_support_screen.dart';

class DriverEditProfileScreen extends ConsumerStatefulWidget {
  const DriverEditProfileScreen({super.key});

  @override
  ConsumerState<DriverEditProfileScreen> createState() =>
      _DriverEditProfileScreenState();
}

class _DriverEditProfileScreenState
    extends ConsumerState<DriverEditProfileScreen> {
  late final TextEditingController _nameController;

  bool _isSaving = false;
  bool _hasSubmittedAttempt = false;
  bool _showValidationBanner = false;
  String? _saveErrorBanner;
  String? _successBanner;

  DriverModel? _resolveDriver({bool listen = false}) {
    final current = listen
        ? ref.watch(currentDriverProvider)
        : ref.read(currentDriverProvider);
    if (current != null) return current;
    final user = listen
        ? ref.watch(currentUserProvider)
        : ref.read(currentUserProvider);
    if (user == null || user.role != UserRole.driver) return null;
    final all = listen
        ? ref.watch(driverRepositoryProvider)
        : ref.read(driverRepositoryProvider);
    for (final d in all) {
      if ((d.userId.isNotEmpty && d.userId == user.id) ||
          (user.phone.isNotEmpty && d.phone == user.phone)) {
        return d;
      }
    }
    return null;
  }

  @override
  void initState() {
    super.initState();
    final initialDriver = _resolveDriver();
    _nameController = TextEditingController(
      text: initialDriver != null
          ? DisplayNameValidator.normalize(initialDriver.name)
          : '',
    );
  }

  @override
  void dispose() {
    _nameController.dispose();
    super.dispose();
  }

  Future<void> _handleSave() async {
    if (_isSaving) return;

    final strings = ref.read(stringsProvider);
    final validationError = DisplayNameValidator.validate(
      _nameController.text,
      strings: strings,
    );

    setState(() {
      _hasSubmittedAttempt = true;
      _saveErrorBanner = null;
      _successBanner = null;
      _showValidationBanner = validationError != null;
    });

    if (validationError != null) {
      return;
    }

    final normalizedName = DisplayNameValidator.normalize(_nameController.text);
    _nameController.value = TextEditingValue(
      text: normalizedName,
      selection: TextSelection.collapsed(offset: normalizedName.length),
    );

    setState(() => _isSaving = true);

    try {
      await Future<void>.delayed(const Duration(milliseconds: 220));
      if (!mounted) return;

      final driver = _resolveDriver();
      if (driver == null) {
        setState(() {
          _isSaving = false;
          _saveErrorBanner = strings.profileUpdateError;
        });
        return;
      }

      // Strictly update ONLY display name; mobile number, vehicle details, and KYC remain unchanged.
      ref
          .read(driverRepositoryProvider.notifier)
          .updateDriverName(driver.id, normalizedName);
      ref
          .read(currentDriverProvider.notifier)
          .updateDisplayName(normalizedName, fallbackDriver: driver);

      final user = ref.read(currentUserProvider);
      if (user != null && user.role == UserRole.driver) {
        ref.read(currentUserProvider.notifier).updateProfileName(
              normalizedName,
              fallbackUser: user,
              persist: true,
            );
      }
      ref
          .read(userRepositoryProvider.notifier)
          .updateDriverUserName(driver.userId, normalizedName);

      if (!mounted) return;
      setState(() {
        _isSaving = false;
        _successBanner = strings.profileUpdateSuccess;
      });

      if (!_popWithResult(true)) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(strings.profileUpdateSuccess),
            backgroundColor: AppColors.success,
          ),
        );
      }
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _isSaving = false;
        _saveErrorBanner = strings.profileUpdateError;
      });
    }
  }

  bool _popWithResult(bool saved) {
    final router = GoRouter.maybeOf(context);
    if (router != null) {
      if (router.canPop()) {
        router.pop(saved);
        return true;
      }
      return false;
    }
    final navigator = Navigator.of(context);
    if (navigator.canPop()) {
      navigator.pop(saved);
      return true;
    }
    return false;
  }

  void _handleCancel() {
    if (_isSaving) return;
    _popWithResult(false);
  }

  void _openSupport() {
    final router = GoRouter.maybeOf(context);
    if (router != null) {
      router.push('/support');
    } else {
      Navigator.of(context).push(
        MaterialPageRoute(builder: (_) => const HelpSupportScreen()),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final driver = _resolveDriver(listen: true);
    final strings = ref.watch(stringsProvider);
    final isMr = strings.isMr;

    if (driver == null) {
      return ResponsiveContainer(
        appBar: AppBar(
          title: Text(strings.editProfile),
        ),
        child: AppEmptyState(
          icon: Icons.person_off_outlined,
          title: isMr
              ? 'चालक प्रोफाइल उपलब्ध नाही'
              : 'Driver Profile Unavailable',
          subtitle: isMr
              ? 'नाव बदलण्यासाठी कृपया तुमच्या चालक खात्यातून लॉगिन करा.'
              : 'Please sign in with a registered driver account to edit your profile.',
          actionLabel: isMr ? 'लॉगिन करा' : 'Go to Login',
          onAction: () => context.go('/login'),
        ),
      );
    }
    final surfaceColor = context.surfaceAdaptive;
    final elevatedColor = context.elevatedAdaptive;
    final onSurface = context.textPrimaryAdaptive;
    final secondaryText = context.textSecondaryAdaptive;
    final mutedText = context.textMutedAdaptive;
    final borderColor = context.borderAdaptive;

    final previewName = DisplayNameValidator.normalize(_nameController.text);
    final avatarInitial = previewName.isNotEmpty
        ? previewName[0].toUpperCase()
        : (driver.name.isNotEmpty ? driver.name[0].toUpperCase() : 'D');
    final fieldError = _hasSubmittedAttempt
        ? DisplayNameValidator.validate(_nameController.text, strings: strings)
        : null;
    final activeErrorBanner = _saveErrorBanner ??
        ((_showValidationBanner && fieldError != null)
            ? strings.profileValidationErrorBanner
            : null);

    final kycColor = switch (driver.verificationStatus) {
      DriverVerificationStatus.approved => AppColors.success,
      DriverVerificationStatus.pending => AppColors.warning,
      DriverVerificationStatus.rejected => AppColors.error,
      DriverVerificationStatus.suspended => AppColors.error,
    };

    return ResponsiveContainer(
      appBar: AppBar(
        title: Text(strings.editProfile),
        leading: IconButton(
          icon: const Icon(Icons.arrow_back),
          onPressed: _isSaving ? null : _handleCancel,
        ),
      ),
      child: SingleChildScrollView(
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            // Driver Identity Preview Card
            Container(
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                color: surfaceColor,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: borderColor),
              ),
              child: Row(
                children: [
                  Container(
                    width: 60,
                    height: 60,
                    decoration: BoxDecoration(
                      color: BrandConfig.accentYellow,
                      shape: BoxShape.circle,
                      border: Border.all(
                        color: BrandConfig.textPrimaryBlack,
                        width: 2,
                      ),
                    ),
                    child: Center(
                      child: Text(
                        avatarInitial,
                        style: const TextStyle(
                          fontSize: 24,
                          fontWeight: FontWeight.w900,
                          color: BrandConfig.textPrimaryBlack,
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          previewName.isNotEmpty ? previewName : driver.name,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 16,
                            fontWeight: FontWeight.w800,
                            color: onSurface,
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          strings.driverEditProfileSubtitle,
                          style: TextStyle(
                            fontSize: 12,
                            color: secondaryText,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),

            if (activeErrorBanner != null) ...[
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: AppColors.error.withValues(alpha: 0.12),
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(
                    color: AppColors.error.withValues(alpha: 0.45),
                  ),
                ),
                child: Row(
                  children: [
                    const Icon(
                      Icons.error_outline_rounded,
                      size: 18,
                      color: AppColors.error,
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        activeErrorBanner,
                        style: TextStyle(
                          fontSize: 12.5,
                          fontWeight: FontWeight.w600,
                          color: context.isDarkMode
                              ? const Color(0xFFFFB4AB)
                              : AppColors.error,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 14),
            ],

            if (_successBanner != null) ...[
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: AppColors.success.withValues(alpha: 0.12),
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(
                    color: AppColors.success.withValues(alpha: 0.45),
                  ),
                ),
                child: Row(
                  children: [
                    const Icon(
                      Icons.check_circle_outline_rounded,
                      size: 18,
                      color: AppColors.success,
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        _successBanner!,
                        style: TextStyle(
                          fontSize: 12.5,
                          fontWeight: FontWeight.w700,
                          color: context.isDarkMode
                              ? const Color(0xFF81C784)
                              : AppColors.success,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 14),
            ],

            // Editable Display Name + Read-Only Mobile Card
            Container(
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                color: surfaceColor,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: borderColor),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    strings.driverDisplayNameLabel,
                    style: TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w700,
                      color: onSurface,
                    ),
                  ),
                  const SizedBox(height: 8),
                  TextFormField(
                    controller: _nameController,
                    enabled: !_isSaving,
                    textCapitalization: TextCapitalization.words,
                    textInputAction: TextInputAction.done,
                    style: TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w600,
                      color: onSurface,
                    ),
                    decoration: InputDecoration(
                      hintText: strings.displayNameHint,
                      errorText: fieldError,
                      errorMaxLines: 2,
                      prefixIcon: Icon(
                        Icons.person_outline_rounded,
                        color: secondaryText,
                      ),
                      suffixIcon: _nameController.text.isNotEmpty && !_isSaving
                          ? IconButton(
                              tooltip: strings.isMr ? 'साफ करा' : 'Clear',
                              icon: Icon(
                                Icons.close_rounded,
                                size: 18,
                                color: mutedText,
                              ),
                              onPressed: () {
                                _nameController.clear();
                                setState(() {
                                  _saveErrorBanner = null;
                                  _successBanner = null;
                                  _showValidationBanner = false;
                                });
                              },
                            )
                          : null,
                      helperText: strings.isMr
                          ? '२ ते ५० अक्षरे'
                          : '2 to 50 characters',
                      helperStyle: TextStyle(fontSize: 11.5, color: mutedText),
                    ),
                    onChanged: (_) {
                      setState(() {
                        _saveErrorBanner = null;
                        _successBanner = null;
                        _showValidationBanner = false;
                      });
                    },
                    onFieldSubmitted: (_) => _handleSave(),
                  ),
                  const SizedBox(height: 20),

                  // Registered Mobile Number (Read-only)
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          strings.registeredMobileLabel,
                          style: TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w700,
                            color: onSurface,
                          ),
                        ),
                      ),
                      _buildReadOnlyBadge(
                        strings.mobileReadOnlyBadge,
                        elevatedColor,
                        borderColor,
                        secondaryText,
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  _buildLockedFieldRow(
                    icon: Icons.phone_android_rounded,
                    value: driver.phone,
                    trailingIcon: Icons.verified_rounded,
                    trailingColor: AppColors.success,
                    elevatedColor: elevatedColor,
                    borderColor: borderColor,
                    textColor: secondaryText,
                    mutedText: mutedText,
                  ),
                  const SizedBox(height: 6),
                  Text(
                    strings.mobileReadOnlyNote,
                    style: TextStyle(fontSize: 11.5, color: mutedText),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),

            // Read-Only Vehicle Details & KYC Verification Status Card
            Container(
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                color: surfaceColor,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: borderColor),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          strings.vehicleDetailsReadOnlyTitle,
                          style: TextStyle(
                            fontSize: 13.5,
                            fontWeight: FontWeight.w800,
                            color: onSurface,
                          ),
                        ),
                      ),
                      _buildReadOnlyBadge(
                        strings.mobileReadOnlyBadge,
                        elevatedColor,
                        borderColor,
                        secondaryText,
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  _buildLockedDetailRow(
                    label: isMr ? 'नोंदणी क्रमांक' : 'Registration Number',
                    value: driver.autoNumber,
                    onSurface: onSurface,
                    secondaryText: secondaryText,
                  ),
                  const Divider(height: 16),
                  _buildLockedDetailRow(
                    label: isMr ? 'वाहन मॉडेल' : 'Vehicle Model',
                    value: 'Bajaj Compact RE (3-Seater)',
                    onSurface: onSurface,
                    secondaryText: secondaryText,
                  ),
                  const Divider(height: 16),
                  _buildLockedDetailRow(
                    label: isMr ? 'परवाना व परमीट' : 'Permit Status',
                    value: 'Dharashiv Municipal Auto Permit (Valid)',
                    onSurface: onSurface,
                    secondaryText: secondaryText,
                  ),
                  const Divider(height: 16),
                  _buildLockedDetailRow(
                    label: isMr ? 'इंधन प्रकार' : 'Fuel Type',
                    value: 'CNG / Petrol',
                    onSurface: onSurface,
                    secondaryText: secondaryText,
                  ),
                  const Divider(height: 20),

                  // Status-Only KYC Verification Display (Zero document access)
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          strings.kycStatusOnlyTitle,
                          style: TextStyle(
                            fontSize: 13.5,
                            fontWeight: FontWeight.w800,
                            color: onSurface,
                          ),
                        ),
                      ),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 4,
                        ),
                        decoration: BoxDecoration(
                          color: kycColor.withValues(alpha: 0.14),
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(
                            color: kycColor.withValues(alpha: 0.45),
                          ),
                        ),
                        child: Text(
                          strings.kycStatusLabel(driver.verificationStatus),
                          style: TextStyle(
                            fontSize: 11.5,
                            fontWeight: FontWeight.w800,
                            color: kycColor,
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  Text(
                    strings.kycDocsRestrictedNote,
                    style: TextStyle(
                      fontSize: 11.5,
                      color: secondaryText,
                      height: 1.4,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    strings.vehicleOrKycCorrectionNote,
                    style: TextStyle(
                      fontSize: 11.5,
                      color: mutedText,
                      height: 1.4,
                    ),
                  ),
                  const SizedBox(height: 12),
                  SizedBox(
                    width: double.infinity,
                    child: OutlinedButton.icon(
                      onPressed: _isSaving ? null : _openSupport,
                      style: OutlinedButton.styleFrom(
                        foregroundColor: onSurface,
                        side: BorderSide(color: borderColor),
                        padding: const EdgeInsets.symmetric(
                          vertical: 10,
                          horizontal: 14,
                        ),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(12),
                        ),
                      ),
                      icon: const Icon(Icons.support_agent_rounded, size: 17),
                      label: Text(
                        strings.requestCorrectionViaSupport,
                        style: const TextStyle(
                          fontWeight: FontWeight.w700,
                          fontSize: 12.5,
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 22),

            PrimaryButton(
              text: _isSaving ? strings.savingChanges : strings.saveChanges,
              icon: Icons.check_circle_outline_rounded,
              isLoading: _isSaving,
              enabled: !_isSaving,
              onClick: _handleSave,
            ),
            const SizedBox(height: 12),
            SecondaryButton(
              text: strings.cancel,
              onClick: _isSaving ? null : _handleCancel,
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildReadOnlyBadge(
    String label,
    Color elevatedColor,
    Color borderColor,
    Color textColor,
  ) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: elevatedColor,
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: borderColor),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(Icons.lock_outline_rounded, size: 12, color: textColor),
          const SizedBox(width: 4),
          Text(
            label,
            style: TextStyle(
              fontSize: 10.5,
              fontWeight: FontWeight.w700,
              color: textColor,
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildLockedFieldRow({
    required IconData icon,
    required String value,
    required IconData trailingIcon,
    required Color trailingColor,
    required Color elevatedColor,
    required Color borderColor,
    required Color textColor,
    required Color mutedText,
  }) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
      decoration: BoxDecoration(
        color: elevatedColor,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: borderColor),
      ),
      child: Row(
        children: [
          Icon(icon, size: 18, color: mutedText),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              value,
              style: TextStyle(
                fontSize: 15,
                fontWeight: FontWeight.w700,
                color: textColor,
              ),
            ),
          ),
          Icon(trailingIcon, size: 18, color: trailingColor),
        ],
      ),
    );
  }

  Widget _buildLockedDetailRow({
    required String label,
    required String value,
    required Color onSurface,
    required Color secondaryText,
  }) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Flexible(
          flex: 2,
          child: Text(
            label,
            style: TextStyle(fontSize: 12.5, color: secondaryText),
          ),
        ),
        const SizedBox(width: 12),
        Expanded(
          flex: 3,
          child: Text(
            value,
            textAlign: TextAlign.end,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              fontSize: 12.5,
              fontWeight: FontWeight.w700,
              color: onSurface,
            ),
          ),
        ),
      ],
    );
  }
}

