import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/brand/brand_config.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/auto_rickshaw_icon.dart';
import '../../core/widgets/responsive_container.dart';
import '../../core/widgets/status_badge.dart';
import '../../data/models/enums.dart';
import '../../data/models/ride_model.dart';
import '../../data/session/session_manager.dart';

class RideDetailScreen extends ConsumerWidget {
  final RideModel ride;

  const RideDetailScreen({super.key, required this.ride});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final user = ref.watch(currentUserProvider);
    final strings = ref.watch(stringsProvider);
    final isMr = strings.isMr;
    final isDriver = user?.role == UserRole.driver;

    final fare = (ride.finalFare ?? ride.suggestedFare).toStringAsFixed(0);

    return ResponsiveContainer(
      appBar: AppBar(
        title: Text('${isMr ? 'प्रवास तपशील' : 'Ride Details'} • ${ride.id}'),
        actions: [
          StatusBadge.fromRideStatus(ride.status),
          const SizedBox(width: 16),
        ],
      ),
      child: SingleChildScrollView(
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 16),
        child: Column(
          children: [
            // Receipt Header Card
            Container(
              padding: const EdgeInsets.all(20),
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
                  const AutoRickshawIcon(size: 50),
                  const SizedBox(height: 10),
                  Text(
                    isMr ? 'धाराशिव ऑटो प्रवास पावती' : 'Dharashiv Auto Ride Receipt',
                    style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16, color: context.textPrimaryAdaptive),
                  ),
                  Text(ride.createdAt, style: TextStyle(fontSize: 12, color: context.textMutedAdaptive)),
                  const Divider(height: 24),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text(
                        isDriver
                            ? (isMr ? 'चालक कमाई (१००% थेट)' : 'Driver Earnings (100% Direct)')
                            : (isMr ? 'एकूण ठरलेले भाडे' : 'Total Agreed Fare'),
                        style: TextStyle(color: context.textSecondaryAdaptive, fontSize: 13),
                      ),
                      Text('₹$fare', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 22, color: context.textPrimaryAdaptive)),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text(
                        isMr ? 'प्लॅटफॉर्म कमिशन' : 'Platform Fee',
                        style: TextStyle(color: context.textSecondaryAdaptive, fontSize: 12.5),
                      ),
                      const Text(
                        '₹0.00 (0% Commission)',
                        style: TextStyle(color: AppColors.success, fontWeight: FontWeight.bold, fontSize: 12.5),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text(
                        isMr ? 'पेमेंट पद्धत' : 'Payment Method',
                        style: TextStyle(color: context.textSecondaryAdaptive, fontSize: 12.5),
                      ),
                      Text(
                        ride.paymentMethod == PaymentMethod.cash ? 'Cash' : 'Online UPI',
                        style: TextStyle(fontWeight: FontWeight.bold, fontSize: 12.5, color: context.textPrimaryAdaptive),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),

            // Route Breakdown
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: context.elevatedAdaptive,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: context.borderAdaptive),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    isMr ? 'प्रवास मार्ग' : 'Trip Route',
                    style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14, color: context.textPrimaryAdaptive),
                  ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      const Icon(Icons.my_location, color: AppColors.success, size: 18),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          ride.pickup.placeName,
                          style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13, color: context.textPrimaryAdaptive),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      const Icon(Icons.location_on, color: AppColors.error, size: 18),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          ride.destination.placeName,
                          style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13, color: context.textPrimaryAdaptive),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),

            // Role-Aware Party Details Card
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
                  children: [
                    // Driver Info (shown to customer and admin)
                    if (!isDriver) ...[
                      ListTile(
                        dense: true,
                        contentPadding: EdgeInsets.zero,
                        leading: Icon(Icons.electric_rickshaw, color: context.textPrimaryAdaptive),
                        title: Text(ride.driverName ?? (isMr ? 'ऑटो चालक' : 'Auto Driver'), style: TextStyle(fontWeight: FontWeight.bold, color: context.textPrimaryAdaptive)),
                        subtitle: Text('Auto: ${ride.autoNumber ?? 'MH-25-AZ-4589'} • Phone: ${ride.driverPhone ?? '+91 94220 54321'}', style: TextStyle(color: context.textSecondaryAdaptive)),
                      ),
                      if (user?.role == UserRole.admin) const Divider(),
                    ],
                    // Passenger Info (shown to driver and admin)
                    if (isDriver || user?.role == UserRole.admin) ...[
                      ListTile(
                        dense: true,
                        contentPadding: EdgeInsets.zero,
                        leading: Icon(Icons.person, color: context.textPrimaryAdaptive),
                        title: Text('${isMr ? 'प्रवासी: ' : 'Passenger: '}${ride.customerName}', style: TextStyle(fontWeight: FontWeight.bold, color: context.textPrimaryAdaptive)),
                        subtitle: Text('Phone: ${ride.customerPhone}', style: TextStyle(color: context.textSecondaryAdaptive)),
                      ),
                    ],
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
