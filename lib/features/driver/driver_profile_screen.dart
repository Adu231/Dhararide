import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/brand/brand_config.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/app_state_widgets.dart';
import '../../core/widgets/auto_rickshaw_icon.dart';
import '../../core/widgets/responsive_container.dart';
import '../../data/models/driver_model.dart';
import '../../data/models/enums.dart';
import '../../data/repositories/driver_repository.dart';
import '../../data/repositories/ride_repository.dart';
import '../../data/session/session_manager.dart';
import '../support/help_support_screen.dart';
import 'driver_edit_profile_screen.dart';

class DriverProfileScreen extends ConsumerStatefulWidget {
  const DriverProfileScreen({super.key});

  @override
  ConsumerState<DriverProfileScreen> createState() =>
      _DriverProfileScreenState();
}

class _DriverProfileScreenState extends ConsumerState<DriverProfileScreen> {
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
      updated = await router.push<bool>('/driver/profile/edit');
    } else {
      updated = await Navigator.of(context).push<bool>(
        MaterialPageRoute(
          builder: (_) => const DriverEditProfileScreen(),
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
    final sessionDriver = ref.watch(currentDriverProvider);
    final currentUser = ref.watch(currentUserProvider);
    final drivers = ref.watch(driverRepositoryProvider);
    DriverModel? driver = sessionDriver;
    if (driver == null &&
        currentUser != null &&
        currentUser.role == UserRole.driver) {
      for (final d in drivers) {
        if ((d.userId.isNotEmpty && d.userId == currentUser.id) ||
            (currentUser.phone.isNotEmpty && d.phone == currentUser.phone)) {
          driver = d;
          break;
        }
      }
    }

    final strings = ref.watch(stringsProvider);
    final isMr = strings.isMr;

    if (driver == null) {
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
                    title: isMr
                        ? 'चालक प्रोफाइल उपलब्ध नाही'
                        : 'Driver Profile Unavailable',
                    subtitle: isMr
                        ? 'तुमचे चालक प्रोफाइल पाहण्यासाठी कृपया लॉगिन करा.'
                        : 'Please sign in with a registered driver account to view your profile.',
                    actionLabel: isMr ? 'लॉगिन करा' : 'Go to Login',
                    onAction: () => context.go('/login'),
                  ),
                ),
              ),
      );
    }

    final activeLang = ref.watch(languageProvider);
    final rideRepo = ref.watch(rideRepositoryProvider.notifier);

    final earnings = rideRepo.calculateDriverEarnings(driver.id);
    final totalEarnings = earnings['totalEarnings'] as double? ?? driver.totalEarnings;
    final completedCount = earnings['totalRidesCount'] as int? ?? driver.totalRides;

    final kycColor = switch (driver.verificationStatus) {
      DriverVerificationStatus.approved => AppColors.success,
      DriverVerificationStatus.pending => AppColors.warning,
      DriverVerificationStatus.rejected => AppColors.error,
      DriverVerificationStatus.suspended => AppColors.error,
    };
    final kycIcon = switch (driver.verificationStatus) {
      DriverVerificationStatus.approved => Icons.verified,
      DriverVerificationStatus.pending => Icons.pending_actions,
      DriverVerificationStatus.rejected => Icons.cancel_outlined,
      DriverVerificationStatus.suspended => Icons.block_rounded,
    };

    return ResponsiveContainer(
      appBar: AppBar(
        title: Text(isMr ? 'चालक प्रोफाईल व वाहनाची माहिती' : 'Driver & Vehicle Profile'),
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
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // 1. Driver Identity & Verification Card
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                color: context.surfaceAdaptive,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: context.borderAdaptive),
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
                  Row(
                    children: [
                      Container(
                        width: 64,
                        height: 64,
                        decoration: BoxDecoration(
                          color: BrandConfig.accentYellow,
                          shape: BoxShape.circle,
                          border: Border.all(color: BrandConfig.textPrimaryBlack, width: 2),
                        ),
                        child: Center(
                          child: Text(
                            driver.name.isNotEmpty ? driver.name[0].toUpperCase() : 'D',
                            style: const TextStyle(
                              fontSize: 26,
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
                              driver.name,
                              style: TextStyle(
                                fontSize: 17,
                                fontWeight: FontWeight.bold,
                                color: context.textPrimaryAdaptive,
                              ),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              driver.phone,
                              style: TextStyle(
                                fontSize: 13,
                                color: context.textSecondaryAdaptive,
                              ),
                            ),
                            const SizedBox(height: 6),
                            Wrap(
                              spacing: 8,
                              runSpacing: 6,
                              crossAxisAlignment: WrapCrossAlignment.center,
                              children: [
                                Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                                  decoration: BoxDecoration(
                                    color: kycColor.withValues(alpha: 0.14),
                                    borderRadius: BorderRadius.circular(12),
                                    border: Border.all(color: kycColor),
                                  ),
                                  child: Row(
                                    mainAxisSize: MainAxisSize.min,
                                    children: [
                                      Icon(
                                        kycIcon,
                                        size: 13,
                                        color: kycColor,
                                      ),
                                      const SizedBox(width: 4),
                                      Text(
                                        strings.kycStatusLabel(driver.verificationStatus),
                                        style: TextStyle(
                                          fontSize: 11,
                                          fontWeight: FontWeight.bold,
                                          color: kycColor,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                                Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 3),
                                  decoration: BoxDecoration(
                                    color: context.elevatedAdaptive,
                                    borderRadius: BorderRadius.circular(6),
                                  ),
                                  child: Text(
                                    'ID: ${driver.id.toUpperCase()}',
                                    style: TextStyle(
                                      fontSize: 10.5,
                                      fontWeight: FontWeight.bold,
                                      color: context.textSecondaryAdaptive,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const Divider(height: 24),
                  // Rating & Completed Trips Row
                  Row(
                    children: [
                      Expanded(
                        child: Column(
                          children: [
                            Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                const Icon(Icons.star, size: 18, color: Color(0xFFFFA000)),
                                const SizedBox(width: 4),
                                Text(
                                  '${driver.rating}',
                                  style: TextStyle(
                                    fontWeight: FontWeight.w900,
                                    fontSize: 16,
                                    color: context.textPrimaryAdaptive,
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 2),
                            Text(
                              isMr ? 'रेटिंग' : 'Rating',
                              textAlign: TextAlign.center,
                              style: TextStyle(fontSize: 11, color: context.textSecondaryAdaptive),
                            ),
                          ],
                        ),
                      ),
                      Container(width: 1, height: 28, color: context.borderAdaptive),
                      Expanded(
                        child: Column(
                          children: [
                            Text(
                              '$completedCount',
                              style: TextStyle(
                                fontWeight: FontWeight.w900,
                                fontSize: 16,
                                color: context.textPrimaryAdaptive,
                              ),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              isMr ? 'एकूण प्रवास' : 'Completed Rides',
                              textAlign: TextAlign.center,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(fontSize: 11, color: context.textSecondaryAdaptive),
                            ),
                          ],
                        ),
                      ),
                      Container(width: 1, height: 28, color: context.borderAdaptive),
                      Expanded(
                        child: Column(
                          children: [
                            Text(
                              '₹${totalEarnings.toStringAsFixed(0)}',
                              style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 16, color: AppColors.success),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              isMr ? 'एकूण कमाई' : 'Total Earned',
                              textAlign: TextAlign.center,
                              style: TextStyle(fontSize: 11, color: context.textSecondaryAdaptive),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 16),
                  SizedBox(
                    width: double.infinity,
                    child: OutlinedButton.icon(
                      onPressed: _openEditProfile,
                      style: OutlinedButton.styleFrom(
                        foregroundColor: context.textPrimaryAdaptive,
                        side: BorderSide(color: context.borderAdaptive),
                        padding: const EdgeInsets.symmetric(
                          vertical: 11,
                          horizontal: 16,
                        ),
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

            // 2. Vehicle Details Card (Strictly Read-Only)
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: context.surfaceAdaptive,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: context.borderAdaptive),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      const AutoRickshawIcon(size: 22),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          isMr ? 'ऑटो रिक्षा तपशील' : 'Auto-Rickshaw Details',
                          style: TextStyle(
                            fontWeight: FontWeight.bold,
                            fontSize: 14,
                            color: context.textPrimaryAdaptive,
                          ),
                        ),
                      ),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 8,
                          vertical: 3,
                        ),
                        decoration: BoxDecoration(
                          color: context.elevatedAdaptive,
                          borderRadius: BorderRadius.circular(8),
                          border: Border.all(color: context.borderAdaptive),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(
                              Icons.lock_outline_rounded,
                              size: 12,
                              color: context.textSecondaryAdaptive,
                            ),
                            const SizedBox(width: 4),
                            Text(
                              strings.mobileReadOnlyBadge,
                              style: TextStyle(
                                fontSize: 10.5,
                                fontWeight: FontWeight.w700,
                                color: context.textSecondaryAdaptive,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  _buildDetailRow(
                    isMr ? 'नोंदणी क्रमांक' : 'Registration Number',
                    driver.autoNumber,
                    icon: Icons.confirmation_number_outlined,
                  ),
                  const Divider(height: 16),
                  _buildDetailRow(
                    isMr ? 'वाहन मॉडेल' : 'Vehicle Model',
                    'Bajaj Compact RE (3-Seater)',
                    icon: Icons.electric_rickshaw_outlined,
                  ),
                  const Divider(height: 16),
                  _buildDetailRow(
                    isMr ? 'परवाना व परमीट' : 'Permit Status',
                    'Dharashiv Municipal Auto Permit (Valid)',
                    icon: Icons.badge_outlined,
                  ),
                  const Divider(height: 16),
                  _buildDetailRow(
                    isMr ? 'इंधन प्रकार' : 'Fuel Type',
                    'CNG / Petrol',
                    icon: Icons.local_gas_station_outlined,
                  ),
                  const Divider(height: 18),
                  Text(
                    strings.vehicleOrKycCorrectionNote,
                    style: TextStyle(
                      fontSize: 11.5,
                      color: context.textSecondaryAdaptive,
                      height: 1.35,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Align(
                    alignment: Alignment.centerLeft,
                    child: TextButton.icon(
                      onPressed: _openSupport,
                      style: TextButton.styleFrom(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 4,
                          vertical: 2,
                        ),
                        minimumSize: Size.zero,
                        tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                      ),
                      icon: Icon(
                        Icons.support_agent_rounded,
                        size: 16,
                        color: context.isDarkMode
                            ? BrandConfig.accentYellow
                            : BrandConfig.textPrimaryBlack,
                      ),
                      label: Text(
                        strings.requestCorrectionViaSupport,
                        style: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                          color: context.isDarkMode
                              ? BrandConfig.accentYellow
                              : BrandConfig.textPrimaryBlack,
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),

            // 4. Language Selector Card
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: context.surfaceAdaptive,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: context.borderAdaptive),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Icon(Icons.language, size: 18, color: context.textPrimaryAdaptive),
                      const SizedBox(width: 8),
                      Text(
                        strings.languageSettings,
                        style: TextStyle(
                          fontWeight: FontWeight.bold,
                          fontSize: 14,
                          color: context.textPrimaryAdaptive,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Expanded(
                        child: _buildLangTile(
                          title: 'मराठी',
                          subtitle: 'Marathi',
                          isSelected: activeLang == AppLanguage.marathi,
                          onTap: () => ref.read(languageProvider.notifier).setLanguage(AppLanguage.marathi),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: _buildLangTile(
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

            // 5. Driver Support & Settings Links
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: context.surfaceAdaptive,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: context.borderAdaptive),
              ),
              child: Material(
                type: MaterialType.transparency,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      isMr ? 'चालक साहाय्य आणि सेटिंग्ज' : 'Driver Support & Settings',
                      style: TextStyle(
                        fontWeight: FontWeight.bold,
                        fontSize: 14,
                        color: context.textPrimaryAdaptive,
                      ),
                    ),
                    const SizedBox(height: 10),
                    ListTile(
                      dense: true,
                      contentPadding: EdgeInsets.zero,
                      leading: Icon(Icons.headset_mic_outlined, size: 20, color: context.textPrimaryAdaptive),
                      title: Text(
                        isMr ? 'धाराशिव ऑटो युनियन हेल्पलाइन' : 'Dharashiv Auto Driver Helpline',
                        style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: context.textPrimaryAdaptive),
                      ),
                      subtitle: Text(
                        BrandConfig.supportPhone,
                        style: TextStyle(fontSize: 11, color: context.textSecondaryAdaptive),
                      ),
                    ),
                    const Divider(height: 12),
                    ListTile(
                      dense: true,
                      contentPadding: EdgeInsets.zero,
                      leading: Icon(Icons.badge_outlined, size: 20, color: context.textPrimaryAdaptive),
                      title: Text(
                        isMr ? 'KYC स्थिती' : 'KYC Status',
                        style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: context.textPrimaryAdaptive),
                      ),
                      subtitle: Text(
                        isMr ? 'तुमच्या चालक पडताळणीची स्थिती पहा' : 'View your driver KYC verification status',
                        style: TextStyle(fontSize: 11, color: context.textSecondaryAdaptive),
                      ),
                      trailing: Icon(Icons.chevron_right_rounded, color: context.textMutedAdaptive),
                      onTap: () => context.push('/driver/documents'),
                    ),
                    const Divider(height: 12),
                    ListTile(
                      dense: true,
                      contentPadding: EdgeInsets.zero,
                      leading: Icon(Icons.help_outline_rounded, size: 20, color: context.textPrimaryAdaptive),
                      title: Text(
                        isMr ? 'मदत, FAQ आणि तक्रारी' : 'Help, FAQ & Complaints',
                        style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: context.textPrimaryAdaptive),
                      ),
                      subtitle: Text(
                        isMr ? 'समस्या कळवा किंवा तक्रार स्थिती पहा' : 'Submit complaint, report issue & view FAQ',
                        style: TextStyle(fontSize: 11, color: context.textSecondaryAdaptive),
                      ),
                      trailing: Icon(Icons.chevron_right_rounded, color: context.textMutedAdaptive),
                      onTap: () => context.push('/support'),
                    ),
                    const Divider(height: 12),
                    ListTile(
                      dense: true,
                      contentPadding: EdgeInsets.zero,
                      leading: Icon(Icons.privacy_tip_outlined, size: 20, color: context.textPrimaryAdaptive),
                      title: Text(
                        isMr ? 'गोपनीयता धोरण व अटी' : 'Privacy Policy & Terms',
                        style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: context.textPrimaryAdaptive),
                      ),
                      trailing: Icon(Icons.chevron_right_rounded, color: context.textMutedAdaptive),
                      onTap: () => context.push('/legal'),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 24),

            // 6. Driver Logout Action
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
                  isMr ? 'चालक लॉगआउट' : 'Driver Logout',
                  style: const TextStyle(
                    color: AppColors.error,
                    fontWeight: FontWeight.bold,
                    fontSize: 14,
                  ),
                ),
              ),
            ),
            const SizedBox(height: 20),
          ],
        ),
      ),
    ),
    );
  }

  Widget _buildDetailRow(String label, String value, {required IconData icon}) {
    return Builder(
      builder: (context) => Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.only(top: 1),
            child: Icon(icon, size: 16, color: context.textSecondaryAdaptive),
          ),
          const SizedBox(width: 8),
          Flexible(
            flex: 2,
            child: Text(
              label,
              style: TextStyle(fontSize: 12.5, color: context.textSecondaryAdaptive),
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
                fontWeight: FontWeight.bold,
                color: context.textPrimaryAdaptive,
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildLangTile({
    required String title,
    required String subtitle,
    required bool isSelected,
    required VoidCallback onTap,
  }) {
    return Builder(
      builder: (context) => InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(10),
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 12),
          decoration: BoxDecoration(
            color: isSelected ? BrandConfig.accentYellowLight : context.elevatedAdaptive,
            borderRadius: BorderRadius.circular(10),
            border: Border.all(
              color: isSelected ? BrandConfig.accentYellowDark : context.borderAdaptive,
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
                  color: isSelected ? BrandConfig.textPrimaryBlack : context.textPrimaryAdaptive,
                ),
              ),
              Text(
                subtitle,
                style: TextStyle(
                  fontSize: 10,
                  color: isSelected ? BrandConfig.textSecondary : context.textSecondaryAdaptive,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

