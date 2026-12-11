import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/theme/app_colors.dart';
import '../../core/widgets/app_state_widgets.dart';
import '../../core/widgets/responsive_container.dart';
import '../../data/models/driver_model.dart';
import '../../data/models/enums.dart';
import '../../data/repositories/driver_repository.dart';
import '../../data/session/session_manager.dart';
import '../support/help_support_screen.dart';

class DriverDocumentsScreen extends ConsumerWidget {
  const DriverDocumentsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final strings = ref.watch(stringsProvider);
    final isMr = strings.isMr;
    final currentDriver = ref.watch(currentDriverProvider);
    final currentUser = ref.watch(currentUserProvider);
    final drivers = ref.watch(driverRepositoryProvider);

    DriverModel? driver = currentDriver;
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

    if (driver == null) {
      return ResponsiveContainer(
        appBar: AppBar(
          title: Text(isMr ? 'KYC स्थिती' : 'KYC Status'),
        ),
        child: AppEmptyState(
          icon: Icons.verified_user_outlined,
          title: isMr ? 'KYC माहिती उपलब्ध नाही' : 'KYC Status Unavailable',
          subtitle: isMr
              ? 'तुमची KYC स्थिती पाहण्यासाठी कृपया तुमच्या चालक खात्यातून लॉगिन करा.'
              : 'Sign in with a registered driver account to check KYC verification status.',
          actionLabel: isMr ? 'लॉगिन करा' : 'Go to Login',
          onAction: () => context.go('/login'),
        ),
      );
    }

    final statusColor = switch (driver.verificationStatus) {
      DriverVerificationStatus.approved => AppColors.success,
      DriverVerificationStatus.pending => AppColors.warning,
      DriverVerificationStatus.rejected => AppColors.error,
      DriverVerificationStatus.suspended => AppColors.error,
    };

    final statusIcon = switch (driver.verificationStatus) {
      DriverVerificationStatus.approved => Icons.verified_user_rounded,
      DriverVerificationStatus.pending => Icons.pending_actions_rounded,
      DriverVerificationStatus.rejected => Icons.cancel_outlined,
      DriverVerificationStatus.suspended => Icons.block_rounded,
    };

    final statusDescription = switch (driver.verificationStatus) {
      DriverVerificationStatus.approved => isMr
          ? 'तुमचे चालक खाते व KYC पडताळणी मंजूर झाली आहे. तुम्ही राइड्स स्वीकारू शकता.'
          : 'Your driver account and KYC verification are approved. You are eligible to accept rides.',
      DriverVerificationStatus.pending => isMr
          ? 'तुमची KYC पडताळणी सध्या DharRide Admin कडे प्रलंबित आहे.'
          : 'Your KYC verification is currently pending review by the DharRide Admin team.',
      DriverVerificationStatus.rejected => isMr
          ? 'तुमची KYC पडताळणी नाकारली गेली आहे. दुरुस्तीसाठी मदत व साहाय्य (Help & Support) द्वारे संपर्क साधा.'
          : 'Your KYC verification was rejected. Please submit a correction request via Help & Support.',
      DriverVerificationStatus.suspended => isMr
          ? 'तुमचे चालक खाते सध्या निलंबित आहे. अधिक माहितीसाठी मदत व साहाय्य (Help & Support) कडे संपर्क साधा.'
          : 'Your driver account is currently suspended. Please contact Help & Support for Admin review.',
    };

    return ResponsiveContainer(
      appBar: AppBar(
        title: Text(isMr ? 'KYC स्थिती' : 'KYC Status'),
      ),
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: context.surfaceAdaptive,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: statusColor.withValues(alpha: 0.45)),
              ),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: statusColor.withValues(alpha: 0.14),
                      shape: BoxShape.circle,
                    ),
                    child: Icon(
                      statusIcon,
                      color: statusColor,
                      size: 24,
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          '${driver.name} • ${driver.autoNumber}',
                          style: TextStyle(
                            fontWeight: FontWeight.w800,
                            fontSize: 14,
                            color: context.textPrimaryAdaptive,
                          ),
                        ),
                        const SizedBox(height: 6),
                        Text(
                          'KYC Status: ${driver.verificationStatus.name.toUpperCase()}',
                          style: TextStyle(
                            fontWeight: FontWeight.bold,
                            fontSize: 12.5,
                            color: statusColor,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          strings.kycStatusLabel(driver.verificationStatus),
                          style: TextStyle(
                            fontWeight: FontWeight.w700,
                            fontSize: 12,
                            color: statusColor,
                          ),
                        ),
                        const SizedBox(height: 6),
                        Text(
                          statusDescription,
                          style: TextStyle(
                            fontSize: 12,
                            color: context.textSecondaryAdaptive,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),

            // Strict Restricted Access & Correction Notice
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
                      Icon(
                        Icons.lock_outline_rounded,
                        size: 18,
                        color: context.textSecondaryAdaptive,
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          isMr
                              ? 'कागदपत्र प्रवेश मर्यादित आहे'
                              : 'Document Access Restricted',
                          style: TextStyle(
                            fontSize: 13.5,
                            fontWeight: FontWeight.w800,
                            color: context.textPrimaryAdaptive,
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  Text(
                    strings.kycDocsRestrictedNote,
                    style: TextStyle(
                      fontSize: 12,
                      color: context.textSecondaryAdaptive,
                      height: 1.4,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    strings.vehicleOrKycCorrectionNote,
                    style: TextStyle(
                      fontSize: 12,
                      color: context.textSecondaryAdaptive,
                      height: 1.4,
                    ),
                  ),
                  const SizedBox(height: 14),
                  SizedBox(
                    width: double.infinity,
                    child: OutlinedButton.icon(
                      onPressed: () {
                        final router = GoRouter.maybeOf(context);
                        if (router != null) {
                          router.push('/support');
                        } else {
                          Navigator.of(context).push(
                            MaterialPageRoute(
                              builder: (_) => const HelpSupportScreen(),
                            ),
                          );
                        }
                      },
                      style: OutlinedButton.styleFrom(
                        foregroundColor: context.textPrimaryAdaptive,
                        side: BorderSide(color: context.borderAdaptive),
                        padding: const EdgeInsets.symmetric(
                          vertical: 11,
                          horizontal: 14,
                        ),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(12),
                        ),
                      ),
                      icon: const Icon(Icons.support_agent_rounded, size: 18),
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
          ],
        ),
      ),
    );
  }
}
