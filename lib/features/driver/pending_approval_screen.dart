import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/brand/brand_config.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/auto_rickshaw_icon.dart';
import '../../core/widgets/custom_buttons.dart';
import '../../core/widgets/responsive_container.dart';
import '../../data/models/enums.dart';
import '../../data/repositories/driver_repository.dart';
import '../../data/session/session_manager.dart';

class PendingApprovalScreen extends ConsumerWidget {
  const PendingApprovalScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final strings = ref.watch(stringsProvider);
    final isMr = strings.isMr;
    final driver = ref.watch(currentDriverProvider);
    final user = ref.watch(currentUserProvider);

    final autoNumber = (driver != null && driver.autoNumber.trim().isNotEmpty)
        ? driver.autoNumber
        : (isMr ? 'वाहन क्रमांक उपलब्ध नाही' : 'Vehicle number unavailable');
    final driverName = driver?.name ?? user?.name ?? (isMr ? 'चालक' : 'Driver');
    final phone = driver?.phone ?? user?.phone ?? '';

    return ResponsiveContainer(
      child: Scaffold(
        backgroundColor: Theme.of(context).scaffoldBackgroundColor,
        body: SafeArea(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 24),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.center,
              children: [
                const SizedBox(height: 12),
                const AutoRickshawIcon(size: 72, badgeColor: BrandConfig.accentYellow),
                const SizedBox(height: 18),
                Text(
                  strings.verificationPending,
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    fontSize: 22,
                    fontWeight: FontWeight.w900,
                    color: context.textPrimaryAdaptive,
                  ),
                ),
                const SizedBox(height: 8),
                Text(
                  strings.verificationPendingDesc,
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    fontSize: 13,
                    color: context.textSecondaryAdaptive,
                    height: 1.45,
                  ),
                ),
                const SizedBox(height: 24),

                // Application Status Summary Card
                Container(
                  width: double.infinity,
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
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Expanded(
                            child: Text(
                              driverName,
                              style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16),
                            ),
                          ),
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                            decoration: BoxDecoration(
                              color: BrandConfig.accentYellowLight,
                              borderRadius: BorderRadius.circular(10),
                              border: Border.all(color: BrandConfig.accentYellowDark),
                            ),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                const Icon(Icons.hourglass_top_rounded, size: 14, color: BrandConfig.textPrimaryBlack),
                                const SizedBox(width: 4),
                                Text(
                                  isMr ? 'पडताळणी सुरू' : 'Under Review',
                                  style: const TextStyle(
                                    fontWeight: FontWeight.bold,
                                    fontSize: 11,
                                    color: BrandConfig.textPrimaryBlack,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 8),
                      Text('🛺 Auto Number: $autoNumber', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: context.textPrimaryAdaptive)),
                      Text('📱 Mobile: +91 $phone', style: TextStyle(fontSize: 12, color: context.textSecondaryAdaptive)),
                      const Divider(height: 20),

                      // KYC Status Only (Documents restricted to Admin review)
                      Row(
                        children: [
                          Icon(
                            Icons.lock_outline_rounded,
                            size: 16,
                            color: context.textSecondaryAdaptive,
                          ),
                          const SizedBox(width: 6),
                          Expanded(
                            child: Text(
                              '${strings.kycStatusOnlyTitle}: ${strings.kycStatusLabel(driver?.verificationStatus ?? DriverVerificationStatus.pending)}',
                              style: TextStyle(
                                fontWeight: FontWeight.bold,
                                fontSize: 13,
                                color: context.textPrimaryAdaptive,
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      Text(
                        strings.kycDocsRestrictedNote,
                        style: TextStyle(
                          fontSize: 12,
                          color: context.textSecondaryAdaptive,
                          height: 1.4,
                        ),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        strings.vehicleOrKycCorrectionNote,
                        style: TextStyle(
                          fontSize: 11.5,
                          color: context.textMutedAdaptive,
                          height: 1.4,
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 16),

                // Office Walk-in Helpdesk & Help Support
                Container(
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: context.surfaceAdaptive,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: context.borderAdaptive),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Icon(
                            Icons.storefront_outlined,
                            size: 22,
                            color: context.textPrimaryAdaptive,
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  isMr ? 'त्वरित पडताळणी केंद्र' : 'Express Physical Verification',
                                  style: TextStyle(
                                    fontWeight: FontWeight.bold,
                                    fontSize: 12.5,
                                    color: context.textPrimaryAdaptive,
                                  ),
                                ),
                                Text(
                                  isMr
                                      ? 'धाराशिव मध्यवर्ती बस स्थानक ऑफिसमध्ये त्वरित पडताळणी उपलब्ध.'
                                      : 'Visit DharRide Helpdesk at Dharashiv Central Bus Stand for instant approval.',
                                  style: TextStyle(
                                    fontSize: 11,
                                    color: context.textSecondaryAdaptive,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 10),
                      SizedBox(
                        width: double.infinity,
                        child: OutlinedButton.icon(
                          onPressed: () => context.push('/support'),
                          style: OutlinedButton.styleFrom(
                            foregroundColor: context.textPrimaryAdaptive,
                            side: BorderSide(color: context.borderAdaptive),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(10),
                            ),
                          ),
                          icon: const Icon(Icons.support_agent_rounded, size: 17),
                          label: Text(
                            strings.requestCorrectionViaSupport,
                            style: const TextStyle(
                              fontWeight: FontWeight.w700,
                              fontSize: 12,
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 28),

                PrimaryButton(
                  text: isMr ? 'स्थिती तपासा (Refresh Status)' : 'Refresh Verification Status',
                  onClick: () {
                    // Check if driver has been approved in repository
                    final drivers = ref.read(driverRepositoryProvider);
                    final updatedDriver = drivers.firstWhere(
                      (d) => d.id == driver?.id || d.phone == phone,
                      orElse: () => driver!,
                    );

                    if (updatedDriver.verificationStatus == DriverVerificationStatus.approved) {
                      ref.read(currentDriverProvider.notifier).setDriver(updatedDriver);
                      ScaffoldMessenger.of(context).showSnackBar(
                        const SnackBar(
                          content: Text('Congratulations! Your driver account has been approved!'),
                          backgroundColor: AppColors.success,
                        ),
                      );
                      context.go('/driver/home');
                    } else {
                      ScaffoldMessenger.of(context).showSnackBar(
                        SnackBar(
                          content: Text(
                            isMr
                                ? 'कागदपत्रे तपासणी सुरू आहे. कृपया काही वेळ प्रतीक्षा करा.'
                                : 'Your application is still under review by DharRide admin.',
                          ),
                          backgroundColor: BrandConfig.textPrimaryBlack,
                          behavior: SnackBarBehavior.floating,
                        ),
                      );
                    }
                  },
                ),
                const SizedBox(height: 12),
                SecondaryButton(
                  text: strings.logout,
                  onClick: () {
                    ref.read(currentUserProvider.notifier).logout();
                    ref.read(currentDriverProvider.notifier).setDriver(null);
                    context.go('/login');
                  },
                ),
                const SizedBox(height: 16),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
