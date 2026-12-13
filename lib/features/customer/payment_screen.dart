import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/brand/brand_config.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/app_state_widgets.dart';
import '../../core/widgets/custom_buttons.dart';
import '../../core/widgets/responsive_container.dart';
import '../../data/models/enums.dart';
import '../../data/repositories/ride_repository.dart';
import '../../data/session/session_manager.dart';

class PaymentScreen extends ConsumerWidget {
  const PaymentScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final strings = ref.watch(stringsProvider);
    final isMr = strings.isMr;
    final user = ref.watch(currentUserProvider);
    final rawActiveRide = ref.watch(rideRepositoryProvider).activeRide;
    final activeRide = (rawActiveRide != null &&
            (user == null || rawActiveRide.customerId == user.id))
        ? rawActiveRide
        : null;

    if (activeRide == null) {
      return ResponsiveContainer(
        appBar: AppBar(
          title: Text(strings.paymentMethod),
        ),
        child: AppEmptyState(
          icon: Icons.payments_outlined,
          title: isMr ? 'कोणतेही सक्रिय पेमेंट नाही' : 'No Active Ride Payment',
          subtitle: isMr
              ? 'पेमेंट तपशील पाहण्यासाठी कृपया सक्रिय सवारी सुरू करा.'
              : 'Start or select an active ride before completing payment.',
          actionLabel: isMr ? 'मुख्य पानावर जा' : 'Return Home',
          onAction: () => context.go('/customer/home'),
        ),
      );
    }

    final upiId = activeRide.driverUpiId?.trim();
    final hasUpiId = upiId != null && upiId.isNotEmpty;
    final fare = activeRide.finalFare ?? activeRide.suggestedFare;

    return ResponsiveContainer(
      appBar: AppBar(
        title: Text(strings.paymentMethod),
      ),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 16),
        child: Column(
          children: [
            // Amount Banner
            Container(
              padding: const EdgeInsets.symmetric(vertical: 20, horizontal: 24),
              decoration: BoxDecoration(
                color: context.surfaceAdaptive,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: context.borderAdaptive),
              ),
              child: Column(
                children: [
                  Text(strings.finalFare, style: TextStyle(fontSize: 13, color: context.textSecondaryAdaptive)),
                  const SizedBox(height: 4),
                  Text(
                    '₹${fare.toStringAsFixed(0)}',
                    style: TextStyle(fontSize: 34, fontWeight: FontWeight.w900, color: context.textPrimaryAdaptive),
                  ),
                  const SizedBox(height: 6),
                  Text(strings.noCommissionNote, style: const TextStyle(fontSize: 11, color: AppColors.success, fontWeight: FontWeight.bold)),
                ],
              ),
            ),
            const SizedBox(height: 24),

            // UPI QR Mockup
            Container(
              padding: const EdgeInsets.all(20),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: context.borderAdaptive),
              ),
              child: Column(
                children: [
                  Container(
                    width: 160,
                    height: 160,
                    decoration: BoxDecoration(
                      color: AppColors.surface,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: AppColors.border),
                    ),
                    child: const Center(
                      child: Icon(Icons.qr_code_2, size: 140, color: AppColors.textPrimary),
                    ),
                  ),
                  const SizedBox(height: 14),
                  Text(
                    strings.scanQrToPay,
                    style: const TextStyle(fontSize: 12, color: AppColors.textSecondary),
                  ),
                  const SizedBox(height: 8),
                  if (hasUpiId)
                    InkWell(
                      onTap: () {
                        Clipboard.setData(ClipboardData(text: upiId));
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(
                            content: Text(
                              strings.isMr
                                  ? 'UPI ID कॉपी केला!'
                                  : 'UPI ID copied to clipboard!',
                            ),
                          ),
                        );
                      },
                      borderRadius: BorderRadius.circular(8),
                      child: Container(
                        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                        decoration: BoxDecoration(
                          color: AppColors.primaryLight,
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(
                              upiId,
                              style: const TextStyle(
                                fontWeight: FontWeight.bold,
                                fontSize: 13,
                                color: BrandConfig.textPrimaryBlack,
                              ),
                            ),
                            const SizedBox(width: 6),
                            const Icon(Icons.copy, size: 14, color: BrandConfig.textPrimaryBlack),
                          ],
                        ),
                      ),
                    )
                  else
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                      decoration: BoxDecoration(
                        color: AppColors.surface,
                        borderRadius: BorderRadius.circular(8),
                        border: Border.all(color: AppColors.border),
                      ),
                      child: Text(
                        isMr
                            ? 'चालकाचा UPI ID उपलब्ध नाही. रोख पेमेंट वापरा.'
                            : 'Driver UPI ID unavailable. Pay cash directly.',
                        style: const TextStyle(
                          fontWeight: FontWeight.w600,
                          fontSize: 12,
                          color: AppColors.textSecondary,
                        ),
                      ),
                    ),
                ],
              ),
            ),
            const Spacer(),

            PrimaryButton(
              text: strings.iHavePaid,
              icon: Icons.check_circle_outline,
              onClick: () {
                ref.read(rideRepositoryProvider.notifier).updatePayment(
                  PaymentMethod.onlineUpi,
                  PaymentStatus.markedPaid,
                  fare,
                );
                context.pushReplacement('/customer/rating');
              },
            ),
            const SizedBox(height: 12),
          ],
        ),
      ),
    );
  }
}
