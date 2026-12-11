import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/brand/brand_config.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/auto_rickshaw_icon.dart';
import '../../core/widgets/rate_ride_dialog.dart';
import '../../core/widgets/responsive_container.dart';
import '../../core/widgets/status_badge.dart';
import '../../data/models/enums.dart';
import '../../data/models/ride_model.dart';
import '../../data/models/ride_rating_model.dart';
import '../../data/repositories/ride_repository.dart';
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
    ref.watch(rideRepositoryProvider);
    final currentRide =
        ref.read(rideRepositoryProvider.notifier).getRideById(ride.id) ?? ride;

    final fare =
        (currentRide.finalFare ?? currentRide.suggestedFare).toStringAsFixed(0);
    final canCustomerViewRating = !isDriver &&
        currentRide.status == RideStatus.rideCompleted &&
        (user == null ||
            (user.role == UserRole.customer &&
                currentRide.customerId == user.id));

    return ResponsiveContainer(
      appBar: AppBar(
        title:
            Text('${isMr ? 'प्रवास तपशील' : 'Ride Details'} • ${currentRide.id}'),
        actions: [
          StatusBadge.fromRideStatus(currentRide.status),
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
                    isMr
                        ? 'धाराशिव ऑटो प्रवास पावती'
                        : 'Dharashiv Auto Ride Receipt',
                    style: TextStyle(
                      fontWeight: FontWeight.bold,
                      fontSize: 16,
                      color: context.textPrimaryAdaptive,
                    ),
                  ),
                  Text(
                    currentRide.createdAt,
                    style: TextStyle(
                      fontSize: 12,
                      color: context.textMutedAdaptive,
                    ),
                  ),
                  const Divider(height: 24),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Expanded(
                        child: Text(
                          isDriver
                              ? (isMr
                                  ? 'चालक कमाई (१००% थेट)'
                                  : 'Driver Earnings (100% Direct)')
                              : (isMr
                                  ? 'एकूण ठरलेले भाडे'
                                  : 'Total Agreed Fare'),
                          style: TextStyle(
                            color: context.textSecondaryAdaptive,
                            fontSize: 13,
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Text(
                        '₹$fare',
                        style: TextStyle(
                          fontWeight: FontWeight.w900,
                          fontSize: 22,
                          color: context.textPrimaryAdaptive,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Flexible(
                        child: Text(
                          isMr ? 'प्लॅटफॉर्म कमिशन' : 'Platform Fee',
                          style: TextStyle(
                            color: context.textSecondaryAdaptive,
                            fontSize: 12.5,
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Flexible(
                        child: Text(
                          '₹0.00 (0% Commission)',
                          textAlign: TextAlign.end,
                          style: TextStyle(
                            color: context.successAdaptive,
                            fontWeight: FontWeight.bold,
                            fontSize: 12.5,
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Expanded(
                        child: Text(
                          isMr ? 'पेमेंट पद्धत' : 'Payment Method',
                          style: TextStyle(
                            color: context.textSecondaryAdaptive,
                            fontSize: 12.5,
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Text(
                        currentRide.paymentMethod == PaymentMethod.cash
                            ? 'Cash'
                            : 'Online UPI',
                        style: TextStyle(
                          fontWeight: FontWeight.bold,
                          fontSize: 12.5,
                          color: context.textPrimaryAdaptive,
                        ),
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
                    style: TextStyle(
                      fontWeight: FontWeight.bold,
                      fontSize: 14,
                      color: context.textPrimaryAdaptive,
                    ),
                  ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      const Icon(Icons.my_location,
                          color: AppColors.success, size: 18),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          currentRide.pickup.placeName,
                          style: TextStyle(
                            fontWeight: FontWeight.w600,
                            fontSize: 13,
                            color: context.textPrimaryAdaptive,
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      const Icon(Icons.location_on,
                          color: AppColors.error, size: 18),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          currentRide.destination.placeName,
                          style: TextStyle(
                            fontWeight: FontWeight.w600,
                            fontSize: 13,
                            color: context.textPrimaryAdaptive,
                          ),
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
                        leading: Icon(Icons.electric_rickshaw,
                            color: context.textPrimaryAdaptive),
                        title: Text(
                          currentRide.driverName ??
                              (isMr ? 'ऑटो चालक' : 'Auto Driver'),
                          style: TextStyle(
                            fontWeight: FontWeight.bold,
                            color: context.textPrimaryAdaptive,
                          ),
                        ),
                        subtitle: Text(
                          'Auto: ${currentRide.autoNumber ?? (isMr ? 'उपलब्ध नाही' : 'N/A')} • Phone: ${currentRide.driverPhone ?? (isMr ? 'उपलब्ध नाही' : 'N/A')}',
                          style: TextStyle(color: context.textSecondaryAdaptive),
                        ),
                      ),
                      if (user?.role == UserRole.admin) const Divider(),
                    ],
                    // Passenger Info (shown to driver and admin)
                    if (isDriver || user?.role == UserRole.admin) ...[
                      ListTile(
                        dense: true,
                        contentPadding: EdgeInsets.zero,
                        leading: Icon(Icons.person,
                            color: context.textPrimaryAdaptive),
                        title: Text(
                          '${isMr ? 'प्रवासी: ' : 'Passenger: '}${currentRide.customerName}',
                          style: TextStyle(
                            fontWeight: FontWeight.bold,
                            color: context.textPrimaryAdaptive,
                          ),
                        ),
                        subtitle: Text(
                          'Phone: ${currentRide.customerPhone}',
                          style: TextStyle(color: context.textSecondaryAdaptive),
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ),

            // Customer Rating & Review Section (Completed rides only)
            if (canCustomerViewRating) ...[
              const SizedBox(height: 16),
              _buildCustomerRatingSection(
                context: context,
                ref: ref,
                ride: currentRide,
                isMr: isMr,
              ),
            ] else if (isDriver &&
                currentRide.status == RideStatus.rideCompleted) ...[
              const SizedBox(height: 16),
              _buildDriverViewRatingSection(
                context: context,
                ride: currentRide,
                isMr: isMr,
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _buildCustomerRatingSection({
    required BuildContext context,
    required WidgetRef ref,
    required RideModel ride,
    required bool isMr,
  }) {
    final isDark = context.isDarkMode;
    final hasRating = ride.ratingGiven != null;

    if (!hasRating) {
      return Container(
        width: double.infinity,
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: context.amberSurfaceAdaptive,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(
            color: isDark
                ? BrandConfig.accentYellow.withValues(alpha: 0.55)
                : BrandConfig.accentYellowDark,
            width: 1.3,
          ),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(
                  Icons.star_rounded,
                  color: context.amberAccentAdaptive,
                  size: 22,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    isMr ? 'तुमचा प्रवास कसा झाला?' : 'How was your ride?',
                    style: TextStyle(
                      fontWeight: FontWeight.w800,
                      fontSize: 15,
                      color: context.textPrimaryAdaptive,
                    ),
                  ),
                ),
                Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                  decoration: BoxDecoration(
                    color: BrandConfig.accentYellow,
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Text(
                    isMr ? 'प्रलंबित' : 'Pending',
                    style: const TextStyle(
                      fontSize: 10.5,
                      fontWeight: FontWeight.w800,
                      color: BrandConfig.textPrimaryBlack,
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 6),
            Text(
              isMr
                  ? 'रेट देण्यासाठी स्टारवर टॅप करा किंवा खालील बटण दाबा.'
                  : 'Tap any star below or click Rate This Ride to submit your feedback.',
              style: TextStyle(
                fontSize: 12.5,
                color: context.textSecondaryAdaptive,
              ),
            ),
            const SizedBox(height: 12),
            Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: List.generate(
                5,
                (index) {
                  final starValue = index + 1;
                  return InkWell(
                    borderRadius: BorderRadius.circular(20),
                    onTap: () => showRateRideDialog(
                      context: context,
                      ref: ref,
                      ride: ride,
                      initialStars: starValue,
                    ),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 6,
                        vertical: 4,
                      ),
                      child: Icon(
                        Icons.star_outline_rounded,
                        size: 32,
                        color: context.amberAccentAdaptive,
                      ),
                    ),
                  );
                },
              ),
            ),
            const SizedBox(height: 14),
            SizedBox(
              width: double.infinity,
              child: ElevatedButton.icon(
                style: ElevatedButton.styleFrom(
                  backgroundColor: BrandConfig.accentYellow,
                  foregroundColor: BrandConfig.textPrimaryBlack,
                  elevation: 0,
                  padding: const EdgeInsets.symmetric(vertical: 12),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(12),
                  ),
                ),
                onPressed: () => showRateRideDialog(
                  context: context,
                  ref: ref,
                  ride: ride,
                ),
                icon: const Icon(Icons.star_rounded, size: 19),
                label: Text(
                  isMr ? 'ही राइड रेट करा' : 'Rate This Ride',
                  style: const TextStyle(
                    fontWeight: FontWeight.w900,
                    fontSize: 14,
                  ),
                ),
              ),
            ),
          ],
        ),
      );
    }

    return _buildSubmittedRatingCard(
      context: context,
      ride: ride,
      title: isMr ? 'तुमचे रेटिंग आणि अभिप्राय' : 'Your Rating & Review',
      isMr: isMr,
    );
  }

  Widget _buildDriverViewRatingSection({
    required BuildContext context,
    required RideModel ride,
    required bool isMr,
  }) {
    if (ride.ratingGiven == null) {
      return Container(
        width: double.infinity,
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: context.surfaceAdaptive,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: context.borderAdaptive),
        ),
        child: Row(
          children: [
            Icon(
              Icons.star_outline_rounded,
              size: 20,
              color: context.textMutedAdaptive,
            ),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                isMr
                    ? 'प्रवाशाकडून अद्याप रेटिंग दिलेले नाही'
                    : 'Not rated by customer yet',
                style: TextStyle(
                  fontSize: 12.5,
                  fontWeight: FontWeight.w600,
                  color: context.textSecondaryAdaptive,
                ),
              ),
            ),
          ],
        ),
      );
    }

    return _buildSubmittedRatingCard(
      context: context,
      ride: ride,
      title: isMr ? 'प्रवाशाने दिलेले रेटिंग' : 'Customer Rating & Review',
      isMr: isMr,
    );
  }

  Widget _buildSubmittedRatingCard({
    required BuildContext context,
    required RideModel ride,
    required String title,
    required bool isMr,
  }) {
    final isDark = context.isDarkMode;
    final stars = ride.ratingGiven!;
    final label = RideRatingModel.labelForStars(stars, isMr: isMr);
    final submittedDate = (ride.ratingCreatedAt != null &&
            ride.ratingCreatedAt!.length >= 10)
        ? ride.ratingCreatedAt!.substring(0, 10)
        : null;

    return Container(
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
              Text(
                title,
                style: TextStyle(
                  fontWeight: FontWeight.w800,
                  fontSize: 14.5,
                  color: context.textPrimaryAdaptive,
                ),
              ),
              if (submittedDate != null)
                Text(
                  submittedDate,
                  style: TextStyle(
                    fontSize: 11,
                    color: context.textMutedAdaptive,
                  ),
                ),
            ],
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              ...List.generate(
                5,
                (i) => Icon(
                  i < stars ? Icons.star_rounded : Icons.star_outline_rounded,
                  size: 24,
                  color: i < stars
                      ? BrandConfig.accentYellow
                      : context.textMutedAdaptive,
                ),
              ),
              const SizedBox(width: 8),
              Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                decoration: BoxDecoration(
                  color: BrandConfig.accentYellow
                      .withValues(alpha: isDark ? 0.18 : 0.24),
                  borderRadius: BorderRadius.circular(14),
                ),
                child: Text(
                  '$stars/5 • $label',
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w800,
                    color: isDark
                        ? BrandConfig.accentYellow
                        : BrandConfig.textPrimaryBlack,
                  ),
                ),
              ),
            ],
          ),
          if (ride.ratingComment != null &&
              ride.ratingComment!.trim().isNotEmpty) ...[
            const SizedBox(height: 10),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: context.elevatedAdaptive,
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: context.borderAdaptive),
              ),
              child: Text(
                '"${ride.ratingComment!}"',
                style: TextStyle(
                  fontSize: 12.5,
                  fontStyle: FontStyle.italic,
                  color: context.textPrimaryAdaptive,
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}
