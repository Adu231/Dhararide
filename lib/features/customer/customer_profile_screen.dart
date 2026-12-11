import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/brand/brand_config.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/app_state_widgets.dart';
import '../../core/widgets/auto_rickshaw_icon.dart';
import '../../core/widgets/responsive_container.dart';
import '../../data/models/enums.dart';
import '../../data/repositories/ride_repository.dart';
import '../../data/session/session_manager.dart';
import 'customer_edit_profile_screen.dart';

class CustomerProfileScreen extends ConsumerStatefulWidget {
  const CustomerProfileScreen({super.key});

  @override
  ConsumerState<CustomerProfileScreen> createState() =>
      _CustomerProfileScreenState();
}

class _CustomerProfileScreenState extends ConsumerState<CustomerProfileScreen> {
  bool _isRefreshing = false;

  Future<void> _handleRefresh() async {
    setState(() => _isRefreshing = true);
    await Future<void>.delayed(const Duration(milliseconds: 350));
    if (!mounted) return;
    setState(() => _isRefreshing = false);
  }

  Future<void> _openEditProfile() async {
    bool? updated;
    final router = GoRouter.maybeOf(context);
    if (router != null) {
      updated = await router.push<bool>('/customer/profile/edit');
    } else {
      updated = await Navigator.of(context).push<bool>(
        MaterialPageRoute(
          builder: (_) => const CustomerEditProfileScreen(),
        ),
      );
    }

    if (!mounted || updated != true) return;
    final strings = ref.read(stringsProvider);
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(strings.profileUpdateSuccess),
        backgroundColor: AppColors.success,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final user = ref.watch(currentUserProvider);
    final strings = ref.watch(stringsProvider);
    final isMr = strings.isMr;

    if (user == null) {
      return ResponsiveContainer(
        appBar: AppBar(
          title: Text(strings.tabProfile),
          centerTitle: false,
        ),
        child: _isRefreshing
            ? const SingleChildScrollView(
                physics: NeverScrollableScrollPhysics(),
                child: AppSkeletonProfile(),
              )
            : RefreshIndicator(
                color: BrandConfig.accentYellowDark,
                onRefresh: _handleRefresh,
                child: SingleChildScrollView(
                  physics: const AlwaysScrollableScrollPhysics(),
                  padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 32),
                  child: AppEmptyState(
                    icon: Icons.person_off_outlined,
                    title: isMr ? 'प्रोफाइल उपलब्ध नाही' : 'Profile Unavailable',
                    subtitle: isMr
                        ? 'तुमचे प्रोफाइल पाहण्यासाठी कृपया लॉगिन करा.'
                        : 'Please sign in to view your customer profile.',
                    actionLabel: isMr ? 'लॉगिन करा' : 'Go to Login',
                    onAction: () => context.go('/login'),
                  ),
                ),
              ),
      );
    }

    final activeLang = ref.watch(languageProvider);
    final theme = Theme.of(context);
    final isDark = theme.brightness == Brightness.dark;
    final surfaceColor = theme.colorScheme.surface;
    final onSurface = theme.colorScheme.onSurface;
    final secondaryText =
        isDark ? AppColors.darkTextSecondary : AppColors.textSecondary;
    final mutedText = isDark ? AppColors.darkTextMuted : AppColors.textMuted;
    final borderColor = isDark ? AppColors.darkBorder : AppColors.border;

    return ResponsiveContainer(
      appBar: AppBar(
        title: Text(strings.tabProfile),
        centerTitle: false,
      ),
      child: _isRefreshing
          ? const SingleChildScrollView(
              physics: NeverScrollableScrollPhysics(),
              child: AppSkeletonProfile(),
            )
          : RefreshIndicator(
              color: BrandConfig.accentYellowDark,
              onRefresh: _handleRefresh,
              child: SingleChildScrollView(
                physics: const AlwaysScrollableScrollPhysics(),
                padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 16),
                child: Column(
          children: [
            // User Avatar & Identity Card
            Container(
              width: double.infinity,
              padding: const EdgeInsets.symmetric(vertical: 20, horizontal: 16),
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
              child: Column(
                children: [
                  Container(
                    width: 72,
                    height: 72,
                    decoration: BoxDecoration(
                      color: BrandConfig.accentYellow,
                      shape: BoxShape.circle,
                      border: Border.all(color: BrandConfig.textPrimaryBlack, width: 2),
                    ),
                    child: Center(
                      child: Text(
                        user.name.isNotEmpty ? user.name[0].toUpperCase() : 'C',
                        style: const TextStyle(
                          fontSize: 28,
                          fontWeight: FontWeight.w900,
                          color: BrandConfig.textPrimaryBlack,
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  Text(
                    user.name,
                    style: TextStyle(
                      fontSize: 18,
                      fontWeight: FontWeight.bold,
                      color: onSurface,
                    ),
                  ),
                  const SizedBox(height: 3),
                  Text(
                    user.phone,
                    style: TextStyle(fontSize: 13, color: secondaryText),
                  ),
                  const SizedBox(height: 8),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                    decoration: BoxDecoration(
                      color: AppColors.primaryLight,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: BrandConfig.accentYellow),
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(Icons.verified_user, size: 14, color: BrandConfig.textPrimaryBlack),
                        const SizedBox(width: 4),
                        Text(
                          isMr ? 'सत्यापित ग्राहक' : 'Verified Customer',
                          style: const TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.bold,
                            color: BrandConfig.textPrimaryBlack,
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 14),
                  SizedBox(
                    width: double.infinity,
                    child: OutlinedButton.icon(
                      onPressed: _openEditProfile,
                      style: OutlinedButton.styleFrom(
                        foregroundColor: onSurface,
                        side: BorderSide(color: borderColor),
                        padding: const EdgeInsets.symmetric(vertical: 11, horizontal: 16),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(12),
                        ),
                      ),
                      icon: const Icon(Icons.edit_outlined, size: 17),
                      label: Text(
                        strings.editProfile,
                        style: const TextStyle(
                          fontWeight: FontWeight.w700,
                          fontSize: 13.5,
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),

            // Language Selector Card
            Container(
              padding: const EdgeInsets.all(16),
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
                      Icon(Icons.language, size: 18, color: onSurface),
                      const SizedBox(width: 8),
                      Text(
                        strings.languageSettings,
                        style: TextStyle(
                          fontWeight: FontWeight.bold,
                          fontSize: 14,
                          color: onSurface,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Expanded(
                        child: _buildLangTile(
                          context: context,
                          title: 'मराठी',
                          subtitle: 'Marathi',
                          isSelected: activeLang == AppLanguage.marathi,
                          onTap: () => ref.read(languageProvider.notifier).setLanguage(AppLanguage.marathi),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: _buildLangTile(
                          context: context,
                          title: 'English',
                          subtitle: 'इंग्रजी',
                          isSelected: activeLang == AppLanguage.english,
                          onTap: () => ref.read(languageProvider.notifier).setLanguage(AppLanguage.english),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),

            // Payment Methods & 0% Commission Policy Card
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: surfaceColor,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: borderColor),
              ),
              child: Material(
                type: MaterialType.transparency,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                  Text(
                    isMr ? 'पेमेंट आणि धाराशिव धोरण' : 'Payment & Dharashiv Policy',
                    style: TextStyle(
                      fontWeight: FontWeight.bold,
                      fontSize: 14,
                      color: onSurface,
                    ),
                  ),
                  const SizedBox(height: 12),
                  ListTile(
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    leading: Container(
                      padding: const EdgeInsets.all(8),
                      decoration: BoxDecoration(
                        color: AppColors.success.withOpacity(0.1),
                        shape: BoxShape.circle,
                      ),
                      child: const Icon(Icons.shield_outlined, size: 18, color: AppColors.success),
                    ),
                    title: Text(
                      isMr ? '०% प्लॅटफॉर्म कमिशन' : '0% Platform Commission',
                      style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13),
                    ),
                    subtitle: Text(
                      isMr
                          ? 'ग्राहक आणि स्थानिक ऑटो चालक यांच्यात थेट व्यवहार. कोणतेही छुपे शुल्क नाही.'
                          : '100% of the fare goes directly to the local auto driver. No hidden cuts.',
                      style: const TextStyle(fontSize: 11),
                    ),
                  ),
                  const Divider(height: 16),
                  ListTile(
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    leading: Container(
                      padding: const EdgeInsets.all(8),
                      decoration: BoxDecoration(
                        color: BrandConfig.accentYellow.withOpacity(0.25),
                        shape: BoxShape.circle,
                      ),
                      child: Icon(
                        Icons.phone_in_talk,
                        size: 18,
                        color: isDark ? BrandConfig.accentYellow : BrandConfig.textPrimaryBlack,
                      ),
                    ),
                    title: Text(
                      BrandConfig.supportPhone,
                      style: TextStyle(
                        fontWeight: FontWeight.bold,
                        fontSize: 13,
                        color: onSurface,
                      ),
                    ),
                    subtitle: Text(
                      isMr ? 'धाराशिव हेल्पलाइन व ग्राहक मदत कक्ष' : 'Dharashiv Direct Customer Helpline',
                      style: TextStyle(fontSize: 11, color: secondaryText),
                    ),
                  ),
                  const Divider(height: 16),
                  ListTile(
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    leading: Icon(Icons.help_outline_rounded, size: 20, color: onSurface),
                    title: Text(
                      isMr ? 'मदत, FAQ आणि तक्रारी' : 'Help, FAQ & Complaints',
                      style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: onSurface),
                    ),
                    subtitle: Text(
                      isMr ? 'तक्रार नोंदवा, समस्या कळवा व FAQ पहा' : 'Submit complaint, report issue & track status',
                      style: TextStyle(fontSize: 11, color: secondaryText),
                    ),
                    trailing: Icon(Icons.chevron_right_rounded, color: secondaryText),
                    onTap: () => context.push('/support'),
                  ),
                  const Divider(height: 16),
                  ListTile(
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    leading: Icon(Icons.privacy_tip_outlined, size: 20, color: onSurface),
                    title: Text(
                      isMr ? 'गोपनीयता धोरण व अटी' : 'Privacy Policy & Terms',
                      style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: onSurface),
                    ),
                    trailing: Icon(Icons.chevron_right_rounded, color: secondaryText),
                    onTap: () => context.push('/legal'),
                  ),
                ],
                ),
              ),
            ),
            const SizedBox(height: 24),

            // Logout Action
            SizedBox(
              width: double.infinity,
              child: OutlinedButton.icon(
                style: OutlinedButton.styleFrom(
                  padding: const EdgeInsets.symmetric(vertical: 14),
                  side: const BorderSide(color: AppColors.error, width: 1.2),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                ),
                onPressed: () {
                  ref.read(currentUserProvider.notifier).logout();
                  ref.read(currentDriverProvider.notifier).setDriver(null);
                  ref.read(rideRepositoryProvider.notifier).clearActiveRide();
                  context.go('/login');
                },
                icon: const Icon(Icons.logout, size: 18, color: AppColors.error),
                label: Text(
                  strings.logout,
                  style: const TextStyle(
                    color: AppColors.error,
                    fontWeight: FontWeight.bold,
                    fontSize: 14,
                  ),
                ),
              ),
            ),
            const SizedBox(height: 16),
          ],
        ),
      ),
    ),
    );
  }

  Widget _buildLangTile({
    required BuildContext context,
    required String title,
    required String subtitle,
    required bool isSelected,
    required VoidCallback onTap,
  }) {
    final theme = Theme.of(context);
    final isDark = theme.brightness == Brightness.dark;
    final bgColor = isSelected
        ? BrandConfig.accentYellowLight
        : (isDark ? AppColors.darkSurfaceElevated : AppColors.surface);
    final borderColor = isSelected
        ? BrandConfig.accentYellowDark
        : (isDark ? AppColors.darkBorder : AppColors.border);
    final titleColor = isSelected
        ? BrandConfig.textPrimaryBlack
        : theme.colorScheme.onSurface;
    final subColor = isSelected
        ? BrandConfig.textSecondary
        : (isDark ? AppColors.darkTextSecondary : AppColors.textSecondary);

    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(10),
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 12),
        decoration: BoxDecoration(
          color: bgColor,
          borderRadius: BorderRadius.circular(10),
          border: Border.all(
            color: borderColor,
            width: isSelected ? 1.5 : 1,
          ),
        ),
        child: Column(
          children: [
            Text(
              title,
              style: TextStyle(
                fontWeight: isSelected ? FontWeight.w900 : FontWeight.bold,
                fontSize: 13.5,
                color: titleColor,
              ),
            ),
            Text(subtitle, style: TextStyle(fontSize: 10, color: subColor)),
          ],
        ),
      ),
    );
  }
}
