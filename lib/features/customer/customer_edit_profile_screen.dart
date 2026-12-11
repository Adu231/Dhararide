import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/brand/brand_config.dart';
import '../../core/theme/app_colors.dart';
import '../../core/validation/display_name_validator.dart';
import '../../core/widgets/app_state_widgets.dart';
import '../../core/widgets/custom_buttons.dart';
import '../../core/widgets/responsive_container.dart';
import '../../data/repositories/user_repository.dart';
import '../../data/session/session_manager.dart';

typedef CustomerNameValidator = DisplayNameValidator;

class CustomerEditProfileScreen extends ConsumerStatefulWidget {
  const CustomerEditProfileScreen({super.key});

  @override
  ConsumerState<CustomerEditProfileScreen> createState() =>
      _CustomerEditProfileScreenState();
}

class _CustomerEditProfileScreenState
    extends ConsumerState<CustomerEditProfileScreen> {
  late final TextEditingController _nameController;

  bool _isSaving = false;
  bool _hasSubmittedAttempt = false;
  bool _showValidationBanner = false;
  String? _saveErrorBanner;
  String? _successBanner;

  @override
  void initState() {
    super.initState();
    final initialUser = ref.read(currentUserProvider);
    _nameController = TextEditingController(
      text: initialUser != null
          ? CustomerNameValidator.normalize(initialUser.name)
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
    final validationError = CustomerNameValidator.validate(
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

    final normalizedName = CustomerNameValidator.normalize(_nameController.text);
    _nameController.value = TextEditingValue(
      text: normalizedName,
      selection: TextSelection.collapsed(offset: normalizedName.length),
    );

    setState(() => _isSaving = true);

    try {
      await Future<void>.delayed(const Duration(milliseconds: 220));
      if (!mounted) return;

      final currentUser = ref.read(currentUserProvider);
      if (currentUser == null) {
        setState(() {
          _isSaving = false;
          _saveErrorBanner = strings.profileUpdateError;
        });
        return;
      }

      ref.read(currentUserProvider.notifier).updateProfileName(
            normalizedName,
            fallbackUser: currentUser,
            persist: true,
          );
      ref.read(userRepositoryProvider.notifier).updateCustomerName(
            currentUser.id,
            normalizedName,
          );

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

  @override
  Widget build(BuildContext context) {
    final user = ref.watch(currentUserProvider);
    final strings = ref.watch(stringsProvider);
    if (user == null) {
      return ResponsiveContainer(
        appBar: AppBar(
          title: Text(strings.editProfile),
        ),
        child: AppEmptyState(
          icon: Icons.person_off_outlined,
          title: strings.isMr ? 'प्रोफाइल उपलब्ध नाही' : 'Profile Unavailable',
          subtitle: strings.isMr
              ? 'नाव बदलण्यासाठी कृपया तुमच्या खात्यातून लॉगिन करा.'
              : 'Please sign in to edit your profile.',
          actionLabel: strings.isMr ? 'लॉगिन करा' : 'Go to Login',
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

    final previewName = CustomerNameValidator.normalize(_nameController.text);
    final avatarInitial = previewName.isNotEmpty
        ? previewName[0].toUpperCase()
        : (user.name.isNotEmpty ? user.name[0].toUpperCase() : 'C');
    final fieldError = _hasSubmittedAttempt
        ? CustomerNameValidator.validate(_nameController.text, strings: strings)
        : null;
    final activeErrorBanner = _saveErrorBanner ??
        ((_showValidationBanner && fieldError != null)
            ? strings.profileValidationErrorBanner
            : null);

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
        child: Form(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              // Identity Header Preview Card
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
                            previewName.isNotEmpty ? previewName : user.name,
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
                            strings.editProfileSubtitle,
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

              // Form Card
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
                      strings.displayNameLabel,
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

                    // Registered Mobile Number (Read-Only)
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
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 8,
                            vertical: 3,
                          ),
                          decoration: BoxDecoration(
                            color: elevatedColor,
                            borderRadius: BorderRadius.circular(8),
                            border: Border.all(color: borderColor),
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Icon(
                                Icons.lock_outline_rounded,
                                size: 12,
                                color: secondaryText,
                              ),
                              const SizedBox(width: 4),
                              Text(
                                strings.mobileReadOnlyBadge,
                                style: TextStyle(
                                  fontSize: 10.5,
                                  fontWeight: FontWeight.w700,
                                  color: secondaryText,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.symmetric(
                        horizontal: 14,
                        vertical: 14,
                      ),
                      decoration: BoxDecoration(
                        color: elevatedColor,
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(color: borderColor),
                      ),
                      child: Row(
                        children: [
                          Icon(
                            Icons.phone_android_rounded,
                            size: 18,
                            color: mutedText,
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Text(
                              user.phone,
                              style: TextStyle(
                                fontSize: 15,
                                fontWeight: FontWeight.w700,
                                color: secondaryText,
                              ),
                            ),
                          ),
                          Icon(
                            Icons.verified_rounded,
                            size: 18,
                            color: AppColors.success,
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      strings.mobileReadOnlyNote,
                      style: TextStyle(fontSize: 11.5, color: mutedText),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 22),

              // Primary Save Action
              PrimaryButton(
                text: _isSaving ? strings.savingChanges : strings.saveChanges,
                icon: Icons.check_circle_outline_rounded,
                isLoading: _isSaving,
                enabled: !_isSaving,
                onClick: _handleSave,
              ),
              const SizedBox(height: 12),

              // Secondary Cancel Action
              SecondaryButton(
                text: strings.cancel,
                onClick: _isSaving ? null : _handleCancel,
              ),
            ],
          ),
        ),
      ),
    );
  }
}
