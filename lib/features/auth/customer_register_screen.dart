import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/brand/brand_config.dart';
import '../../core/network/api_exception.dart';
import '../../core/services/customer_auth_service.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/auto_rickshaw_icon.dart';
import '../../core/widgets/custom_buttons.dart';
import '../../core/widgets/responsive_container.dart';
import '../../data/models/enums.dart';
import '../../data/repositories/api_repository_support.dart';
import '../../data/repositories/user_repository.dart';
import '../../data/session/session_manager.dart';

class CustomerRegisterScreen extends ConsumerStatefulWidget {
  final String verifiedPhone;
  final String? verifiedPhoneToken;

  const CustomerRegisterScreen({
    super.key,
    required this.verifiedPhone,
    this.verifiedPhoneToken,
  });

  @override
  ConsumerState<CustomerRegisterScreen> createState() => _CustomerRegisterScreenState();
}

class _CustomerRegisterScreenState extends ConsumerState<CustomerRegisterScreen> {
  final _nameController = TextEditingController();
  late AppLanguage _selectedLanguage;
  bool _isSubmitting = false;

  @override
  void initState() {
    super.initState();
    _selectedLanguage = ref.read(languageProvider);
  }

  @override
  void dispose() {
    _nameController.dispose();
    super.dispose();
  }

  Future<void> _handleSubmit() async {
    if (_isSubmitting) return;
    final name = _nameController.text.trim();
    final cleanPhone = widget.verifiedPhone
        .trim()
        .replaceAll('+91', '')
        .replaceAll(' ', '')
        .replaceAll('-', '');
    final strings = ref.read(stringsProvider);

    if (!RegExp(r'^\d{10}$').hasMatch(cleanPhone)) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(strings.verifyPhoneBeforeSubmitError),
          backgroundColor: AppColors.error,
        ),
      );
      return;
    }

    if (name.length < 2) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            strings.isMr ? 'कृपया तुमचे पूर्ण नाव प्रविष्ट करा' : 'Please enter your full name',
          ),
          backgroundColor: AppColors.error,
        ),
      );
      return;
    }

    final isApiMode =
        ref.read(repositoryDataSourceModeProvider) == RepositoryDataSourceMode.api;

    if (isApiMode) {
      final token = widget.verifiedPhoneToken?.trim() ?? '';
      if (token.isEmpty) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(strings.verifyPhoneBeforeSubmitError),
            backgroundColor: AppColors.error,
          ),
        );
        return;
      }

      setState(() => _isSubmitting = true);
      try {
        final session = await ref.read(customerAuthServiceProvider).registerCustomer(
              verifiedPhoneToken: token,
              name: name,
              language: _selectedLanguage,
            );
        if (!mounted) return;
        ref.read(languageProvider.notifier).setLanguage(_selectedLanguage);
        ref.read(currentUserProvider.notifier).login(
              session.user,
              accessToken: session.accessToken,
              refreshToken: session.refreshToken,
              expiresAt: session.expiresAt,
              refreshExpiresAt: session.refreshExpiresAt,
              persist: true,
            );
        context.go('/customer/home');
      } on ApiException catch (e) {
        if (!mounted) return;
        setState(() => _isSubmitting = false);
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(e.message),
            backgroundColor: AppColors.error,
          ),
        );
      } catch (_) {
        if (!mounted) return;
        setState(() => _isSubmitting = false);
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(strings.otpNetworkError),
            backgroundColor: AppColors.error,
          ),
        );
      }
      return;
    }

    setState(() => _isSubmitting = true);

    // Local development/test-only repository fallback
    final userRepo = ref.read(userRepositoryProvider.notifier);
    final newUser = userRepo.registerCustomer(
      name: name,
      phone: cleanPhone,
      language: _selectedLanguage,
    );

    // 2. Save language preference
    ref.read(languageProvider.notifier).setLanguage(_selectedLanguage);

    // 3. Create persistent authenticated session and update state
    ref.read(currentUserProvider.notifier).login(newUser, persist: true);

    // 4. Navigate directly to Customer Dashboard
    try {
      context.go('/customer/home');
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    final strings = ref.watch(stringsProvider);
    final isMr = strings.isMr;
    final onSurface = context.textPrimaryAdaptive;
    final secondaryText = context.textSecondaryAdaptive;
    final surfaceColor = context.surfaceAdaptive;
    final borderColor = context.borderAdaptive;

    return Scaffold(
      backgroundColor: Theme.of(context).scaffoldBackgroundColor,
      appBar: AppBar(
        elevation: 0,
        leading: IconButton(
          icon: Icon(Icons.arrow_back, color: onSurface),
          onPressed: () => context.go('/login'),
        ),
        title: Text(
          BrandConfig.appName,
          style: TextStyle(
            color: onSurface,
            fontWeight: FontWeight.w900,
            fontSize: 18,
          ),
        ),
        centerTitle: true,
      ),
      body: ResponsiveContainer(
        child: SafeArea(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Center(
                  child: Column(
                    children: [
                      const AutoRickshawIcon(size: 52),
                      const SizedBox(height: 12),
                      Text(
                        strings.completeCustomerProfile,
                        style: TextStyle(
                          fontSize: 22,
                          fontWeight: FontWeight.w900,
                          color: onSurface,
                          letterSpacing: -0.3,
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        strings.completeProfileSubtitle,
                        textAlign: TextAlign.center,
                        style: TextStyle(
                          fontSize: 13,
                          color: secondaryText,
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 24),

                // Preverified Mobile Number Card (Read-only, no re-entry)
                Text(
                  strings.mobileNumber,
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.bold,
                    color: onSurface,
                  ),
                ),
                const SizedBox(height: 6),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                  decoration: BoxDecoration(
                    color: surfaceColor,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: borderColor),
                  ),
                  child: Row(
                    children: [
                      Icon(Icons.phone_android, size: 18, color: secondaryText),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          '+91 ${widget.verifiedPhone}',
                          style: TextStyle(
                            fontSize: 14,
                            fontWeight: FontWeight.w700,
                            color: onSurface,
                          ),
                        ),
                      ),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                        decoration: BoxDecoration(
                          color: AppColors.success.withOpacity(0.12),
                          borderRadius: BorderRadius.circular(8),
                          border: Border.all(color: AppColors.success.withOpacity(0.5)),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            const Icon(Icons.verified, size: 13, color: AppColors.success),
                            const SizedBox(width: 4),
                            Text(
                              strings.preverifiedMobileBadge,
                              style: const TextStyle(
                                fontSize: 11,
                                fontWeight: FontWeight.bold,
                                color: AppColors.success,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 18),

                // Full Name Input Field
                Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      strings.fullName,
                      style: TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.bold,
                        color: onSurface,
                      ),
                    ),
                    const SizedBox(width: 4),
                    const Text('*', style: TextStyle(color: AppColors.error, fontWeight: FontWeight.bold)),
                  ],
                ),
                const SizedBox(height: 6),
                TextField(
                  controller: _nameController,
                  textCapitalization: TextCapitalization.words,
                  style: TextStyle(color: onSurface),
                  decoration: InputDecoration(
                    prefixIcon: Icon(Icons.person_outline, size: 20, color: secondaryText),
                    hintText: isMr ? 'पूर्ण नाव' : 'Full Name',
                    hintStyle: TextStyle(
                      fontSize: 13.5,
                      color: context.textMutedAdaptive,
                    ),
                    contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                    filled: true,
                    fillColor: surfaceColor,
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
                const SizedBox(height: 20),

                // Preferred Language Selection
                Text(
                  strings.preferredLanguagePrompt,
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.bold,
                    color: onSurface,
                  ),
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: _buildLanguageOption(
                        language: AppLanguage.english,
                        label: 'English',
                        subLabel: 'इंग्रजी',
                        isSelected: _selectedLanguage == AppLanguage.english,
                        onTap: () {
                          setState(() => _selectedLanguage = AppLanguage.english);
                          ref.read(languageProvider.notifier).setLanguage(AppLanguage.english);
                        },
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: _buildLanguageOption(
                        language: AppLanguage.marathi,
                        label: 'मराठी',
                        subLabel: 'Marathi',
                        isSelected: _selectedLanguage == AppLanguage.marathi,
                        onTap: () {
                          setState(() => _selectedLanguage = AppLanguage.marathi);
                          ref.read(languageProvider.notifier).setLanguage(AppLanguage.marathi);
                        },
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 32),

                // Submit / Get Started Button
                PrimaryButton(
                  text: _isSubmitting ? (isMr ? 'सुरू होत आहे...' : 'Starting...') : strings.getStartedText,
                  onClick: _isSubmitting ? () {} : _handleSubmit,
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildLanguageOption({
    required AppLanguage language,
    required String label,
    required String subLabel,
    required bool isSelected,
    required VoidCallback onTap,
  }) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(12),
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 14, horizontal: 12),
        decoration: BoxDecoration(
          color: isSelected ? BrandConfig.accentYellow.withOpacity(0.15) : AppColors.surface,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(
            color: isSelected ? BrandConfig.accentYellowDark : AppColors.border,
            width: isSelected ? 1.8 : 1.0,
          ),
        ),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(
              isSelected ? Icons.radio_button_checked : Icons.radio_button_off,
              size: 18,
              color: isSelected ? BrandConfig.textPrimaryBlack : BrandConfig.textSecondary,
            ),
            const SizedBox(width: 8),
            Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  label,
                  style: TextStyle(
                    fontSize: 14,
                    fontWeight: isSelected ? FontWeight.w900 : FontWeight.bold,
                    color: BrandConfig.textPrimaryBlack,
                  ),
                ),
                Text(
                  subLabel,
                  style: const TextStyle(
                    fontSize: 11,
                    color: BrandConfig.textSecondary,
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
