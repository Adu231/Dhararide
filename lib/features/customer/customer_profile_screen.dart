import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/brand/brand_config.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/auto_rickshaw_icon.dart';
import '../../core/widgets/responsive_container.dart';
import '../../data/demo/demo_data.dart';
import '../../data/models/enums.dart';
import '../../data/repositories/ride_repository.dart';
import '../../data/session/session_manager.dart';

class CustomerProfileScreen extends ConsumerWidget {
  const CustomerProfileScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final user = ref.watch(currentUserProvider) ?? DemoData.demoCustomer;
    final strings = ref.watch(stringsProvider);
    final isMr = strings.isMr;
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
      child: SingleChildScrollView(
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
                ],
              ),
            ),
            const SizedBox(height: 16),

            // Saved Locations Card (Quick 1-Tap Booking)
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
                      Icon(Icons.bookmark_outline_rounded, size: 18, color: onSurface),
                      const SizedBox(width: 8),
                      Text(
                        isMr ? 'जतन केलेली ठिकाणे (Saved Locations)' : 'Saved Locations',
                        style: TextStyle(
                          fontWeight: FontWeight.bold,
                          fontSize: 14,
                          color: onSurface,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  _buildSavedLocationTile(
                    context: context,
                    icon: Icons.home_outlined,
                    title: isMr ? 'घर (Home)' : 'Home',
                    address: DemoData.popularPlaces[0].nameEn,
                    onTap: () => context.go('/customer/home'),
                  ),
                  const Divider(height: 12),
                  _buildSavedLocationTile(
                    context: context,
                    icon: Icons.work_outline,
                    title: isMr ? 'कार्यालय / कॉलेज (Work)' : 'Work / College',
                    address: DemoData.popularPlaces[2].nameEn,
                    onTap: () => context.go('/customer/home'),
                  ),
                  const Divider(height: 12),
                  _buildSavedLocationTile(
                    context: context,
                    icon: Icons.train_outlined,
                    title: isMr ? 'रेल्वे स्टेशन (Station)' : 'Railway Station',
                    address: DemoData.popularPlaces[1].nameEn,
                    onTap: () => context.go('/customer/home'),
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

            // Become a Driver Opportunity Card
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: BrandConfig.accentYellowLight,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: BrandConfig.accentYellowDark),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      const AutoRickshawIcon(size: 28, badgeColor: BrandConfig.accentYellow),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          strings.becomeDriver,
                          style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15, color: BrandConfig.textPrimaryBlack),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  Text(
                    strings.becomeDriverSubtitle,
                    style: const TextStyle(fontSize: 12, color: BrandConfig.textSecondary, height: 1.4),
                  ),
                  const SizedBox(height: 12),
                  SizedBox(
                    width: double.infinity,
                    child: ElevatedButton.icon(
                      style: ElevatedButton.styleFrom(
                        backgroundColor: BrandConfig.textPrimaryBlack,
                        foregroundColor: BrandConfig.accentYellow,
                        elevation: 0,
                        padding: const EdgeInsets.symmetric(vertical: 12),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                      ),
                      onPressed: () => context.push('/register'),
                      icon: const Icon(Icons.drive_eta, size: 18),
                      label: Text(
                        strings.applyAsDriver,
                        style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13),
                      ),
                    ),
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
                    leading: const Icon(Icons.notifications_outlined, size: 20),
                    title: Text(
                      isMr ? 'सूचना सेटिंग्ज' : 'Notification Settings',
                      style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
                    ),
                    trailing: const Icon(Icons.chevron_right, size: 20),
                    onTap: () => context.push('/notifications/settings'),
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
    );
  }

  Widget _buildSavedLocationTile({
    required BuildContext context,
    required IconData icon,
    required String title,
    required String address,
    required VoidCallback onTap,
  }) {
    final theme = Theme.of(context);
    final isDark = theme.brightness == Brightness.dark;
    final onSurface = theme.colorScheme.onSurface;
    final secondaryText =
        isDark ? AppColors.darkTextSecondary : AppColors.textSecondary;
    final mutedText = isDark ? AppColors.darkTextMuted : AppColors.textMuted;

    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 4),
        child: Row(
          children: [
            Icon(icon, size: 18, color: secondaryText),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w700,
                      color: onSurface,
                    ),
                  ),
                  Text(
                    address,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(fontSize: 11, color: mutedText),
                  ),
                ],
              ),
            ),
            Icon(Icons.chevron_right, size: 18, color: mutedText),
          ],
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
