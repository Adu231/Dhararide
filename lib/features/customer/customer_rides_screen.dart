import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/brand/brand_config.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/app_state_widgets.dart';
import '../../core/widgets/auto_rickshaw_icon.dart';
import '../../core/widgets/rate_ride_dialog.dart';
import '../../core/widgets/responsive_container.dart';
import '../../core/widgets/status_badge.dart';
import '../../data/models/enums.dart';
import '../../data/models/ride_model.dart';
import '../../data/models/ride_rating_model.dart';
import '../../data/repositories/ride_repository.dart';
import '../../data/session/session_manager.dart';

class CustomerRidesScreen extends ConsumerStatefulWidget {
  const CustomerRidesScreen({super.key});

  @override
  ConsumerState<CustomerRidesScreen> createState() => _CustomerRidesScreenState();
}

class _CustomerRidesScreenState extends ConsumerState<CustomerRidesScreen> {
  int _selectedFilterIndex = 0; // 0: All, 1: Completed, 2: Cancelled

  Future<void> _onRefresh() async {
    await ref.read(rideRepositoryProvider.notifier).fetchRides();
  }

  @override
  Widget build(BuildContext context) {
    final strings = ref.watch(stringsProvider);
    final isMr = strings.isMr;
    final user = ref.watch(currentUserProvider);
    final rideState = ref.watch(rideRepositoryProvider);
    final rideRepo = ref.read(rideRepositoryProvider.notifier);
    final isDark = context.isDarkMode;
    final surfaceColor = context.surfaceAdaptive;
    final onSurface = context.textPrimaryAdaptive;
    final secondaryText = context.textSecondaryAdaptive;
    final mutedText = context.textMutedAdaptive;
    final borderColor = context.borderAdaptive;

    // Isolate rides specifically to this authenticated customer
    final allCustomerRides =
        user == null ? const <RideModel>[] : rideRepo.getRidesForCustomer(user.id);

    // Apply status filter
    List<RideModel> displayedRides;
    if (_selectedFilterIndex == 1) {
      displayedRides = allCustomerRides.where((r) => r.status == RideStatus.rideCompleted).toList();
    } else if (_selectedFilterIndex == 2) {
      displayedRides = allCustomerRides.where((r) => r.status == RideStatus.cancelled).toList();
    } else {
      displayedRides = allCustomerRides;
    }

    return ResponsiveContainer(
      appBar: AppBar(
        title: Text(strings.tabRides),
        centerTitle: false,
      ),
      child: Column(
        children: [
          // Filter Chips (All / Completed / Cancelled)
          if (rideState.errorMessage == null && allCustomerRides.isNotEmpty)
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
              child: SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: Row(
                  children: [
                    _buildFilterChip(0, isMr ? 'सर्व' : 'All (${allCustomerRides.length})'),
                    const SizedBox(width: 8),
                    _buildFilterChip(
                      1,
                      isMr
                          ? 'पूर्ण'
                          : 'Completed (${allCustomerRides.where((r) => r.status == RideStatus.rideCompleted).length})',
                    ),
                    const SizedBox(width: 8),
                    _buildFilterChip(2, isMr ? 'रद्द' : 'Cancelled'),
                  ],
                ),
              ),
            ),

          // Rides List, Error/Retry, or Empty State
          Expanded(
            child: rideState.isLoading
                ? const SingleChildScrollView(
                    child: AppSkeletonList(itemCount: 4),
                  )
                : rideState.errorMessage != null
                ? RefreshIndicator(
                    color: BrandConfig.accentYellowDark,
                    onRefresh: _onRefresh,
                    child: LayoutBuilder(
                      builder: (context, constraints) => SingleChildScrollView(
                        physics: const AlwaysScrollableScrollPhysics(),
                        child: ConstrainedBox(
                          constraints: BoxConstraints(minHeight: constraints.maxHeight),
                          child: AppErrorRetryState(
                            title: rideState.isOffline
                                ? (isMr
                                    ? 'इंटरनेट कनेक्शन उपलब्ध नाही'
                                    : 'No internet connection')
                                : (isMr
                                    ? 'प्रवास इतिहास लोड होऊ शकला नाही'
                                    : 'Failed to load ride history'),
                            message: rideState.errorMessage!,
                            retryLabel: isMr ? 'पुन्हा प्रयत्न करा' : 'Retry',
                            isOffline: rideState.isOffline,
                            onRetry: _onRefresh,
                          ),
                        ),
                      ),
                    ),
                  )
                : displayedRides.isEmpty
                ? RefreshIndicator(
                    color: BrandConfig.accentYellowDark,
                    onRefresh: _onRefresh,
                    child: LayoutBuilder(
                      builder: (context, constraints) => SingleChildScrollView(
                        physics: const AlwaysScrollableScrollPhysics(),
                        child: ConstrainedBox(
                          constraints: BoxConstraints(minHeight: constraints.maxHeight),
                          child: Center(
                            child: Padding(
                              padding: const EdgeInsets.all(24),
                              child: Column(
                                mainAxisAlignment: MainAxisAlignment.center,
                                children: [
                                  Container(
                                    width: 80,
                                    height: 80,
                                    decoration: BoxDecoration(
                                      color: isDark
                                          ? context.amberSurfaceAdaptive
                                          : AppColors.primaryLight,
                                      shape: BoxShape.circle,
                                      border: Border.all(
                                        color: isDark
                                            ? BrandConfig.accentYellow.withValues(alpha: 0.7)
                                            : BrandConfig.accentYellow,
                                      ),
                                    ),
                                    child: const Center(
                                      child: AutoRickshawIcon(size: 44),
                                    ),
                                  ),
                                  const SizedBox(height: 16),
                                  Text(
                                    isMr ? 'कोणताही प्रवास इतिहास नाही' : 'No Ride History Yet',
                                    textAlign: TextAlign.center,
                                    style: TextStyle(
                                      fontWeight: FontWeight.bold,
                                      fontSize: 17,
                                      color: onSurface,
                                    ),
                                  ),
                                  const SizedBox(height: 6),
                                  Text(
                                    isMr
                                        ? 'तुम्ही धाराशिवमध्ये ऑटो बुक केल्यावर तुमचा प्रवास येथे दिसेल.'
                                        : 'Book an auto in Dharashiv to see your ride details here.',
                                    textAlign: TextAlign.center,
                                    style: TextStyle(fontSize: 13, color: secondaryText),
                                  ),
                                  const SizedBox(height: 20),
                                  ElevatedButton(
                                    style: ElevatedButton.styleFrom(
                                      backgroundColor: BrandConfig.accentYellow,
                                      foregroundColor: BrandConfig.textPrimaryBlack,
                                      padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 12),
                                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                                    ),
                                    onPressed: () => context.go('/customer/home'),
                                    child: Text(
                                      isMr ? 'ऑटो बुक करा' : 'Book Auto Now',
                                      style: const TextStyle(fontWeight: FontWeight.bold),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                  )
                : RefreshIndicator(
                    color: BrandConfig.accentYellowDark,
                    onRefresh: _onRefresh,
                    child: ListView.separated(
                      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                      itemCount: displayedRides.length,
                      separatorBuilder: (context, index) => const SizedBox(height: 12),
                      itemBuilder: (context, index) {
                      final ride = displayedRides[index];
                      final isLive = ride.status != RideStatus.rideCompleted &&
                          ride.status != RideStatus.cancelled;

                      return InkWell(
                        onTap: () {
                          if (isLive) {
                            ref.read(rideRepositoryProvider.notifier).selectActiveRide(ride);
                            context.push('/customer/active-ride');
                          } else {
                            context.push('/ride-detail', extra: ride);
                          }
                        },
                        borderRadius: BorderRadius.circular(16),
                        child: Container(
                          padding: const EdgeInsets.all(16),
                          decoration: BoxDecoration(
                            color: surfaceColor,
                            borderRadius: BorderRadius.circular(16),
                            border: Border.all(
                              color: isLive ? BrandConfig.accentYellowDark : borderColor,
                              width: isLive ? 1.8 : 1,
                            ),
                            boxShadow: [
                              BoxShadow(
                                color: Colors.black.withOpacity(0.03),
                                blurRadius: 8,
                                offset: const Offset(0, 2),
                              ),
                            ],
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                children: [
                                  Row(
                                    children: [
                                      Container(
                                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                                        decoration: BoxDecoration(
                                          color: isDark ? AppColors.darkSurfaceElevated : AppColors.surface,
                                          borderRadius: BorderRadius.circular(8),
                                          border: Border.all(color: borderColor),
                                        ),
                                        child: Text(
                                          ride.id,
                                          style: TextStyle(
                                            fontWeight: FontWeight.bold,
                                            fontSize: 12,
                                            color: secondaryText,
                                          ),
                                        ),
                                      ),
                                      if (isLive) ...[
                                        const SizedBox(width: 8),
                                        Container(
                                          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                          decoration: BoxDecoration(
                                            color: BrandConfig.accentYellow,
                                            borderRadius: BorderRadius.circular(6),
                                          ),
                                          child: Text(
                                            isMr ? 'सक्रिय' : 'ACTIVE',
                                            style: const TextStyle(
                                              fontSize: 9.5,
                                              fontWeight: FontWeight.w900,
                                              color: BrandConfig.textPrimaryBlack,
                                            ),
                                          ),
                                        ),
                                      ],
                                    ],
                                  ),
                                  StatusBadge.fromRideStatus(ride.status),
                                ],
                              ),
                              const SizedBox(height: 12),

                              // Route Column
                              Row(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Column(
                                    children: [
                                      Container(
                                        width: 8,
                                        height: 8,
                                        decoration: const BoxDecoration(
                                          color: AppColors.success,
                                          shape: BoxShape.circle,
                                        ),
                                      ),
                                      Container(
                                        width: 1.5,
                                        height: 22,
                                        color: borderColor,
                                      ),
                                      Container(
                                        width: 8,
                                        height: 8,
                                        decoration: BoxDecoration(
                                          color: AppColors.error,
                                          borderRadius: BorderRadius.circular(1.5),
                                        ),
                                      ),
                                    ],
                                  ),
                                  const SizedBox(width: 10),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          ride.pickup.placeName,
                                          style: TextStyle(
                                            fontWeight: FontWeight.bold,
                                            fontSize: 13.5,
                                            color: onSurface,
                                          ),
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                        ),
                                        const SizedBox(height: 12),
                                        Text(
                                          ride.destination.placeName,
                                          style: TextStyle(
                                            fontWeight: FontWeight.bold,
                                            fontSize: 13.5,
                                            color: onSurface,
                                          ),
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                        ),
                                      ],
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 12),
                              Divider(height: 1, color: borderColor),
                              const SizedBox(height: 10),

                              // Driver & Fare Info
                              Row(
                                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                children: [
                                  Expanded(
                                    child: Row(
                                      children: [
                                        Icon(Icons.person, size: 16, color: secondaryText),
                                        const SizedBox(width: 4),
                                        Flexible(
                                          child: Text(
                                            ride.driverName ?? (isMr ? 'ऑटो चालक' : 'Auto Driver'),
                                            overflow: TextOverflow.ellipsis,
                                            style: TextStyle(fontSize: 12.5, color: secondaryText),
                                          ),
                                        ),
                                        if (ride.autoNumber != null) ...[
                                          const SizedBox(width: 6),
                                          Text(
                                            '(${ride.autoNumber})',
                                            style: TextStyle(fontSize: 11, color: mutedText),
                                          ),
                                        ],
                                      ],
                                    ),
                                  ),
                                  const SizedBox(width: 8),
                                  Text(
                                    '₹${ride.finalFare?.toStringAsFixed(0) ?? ride.suggestedFare.toStringAsFixed(0)}',
                                    style: TextStyle(
                                      fontWeight: FontWeight.w900,
                                      fontSize: 16,
                                      color: onSurface,
                                    ),
                                  ),
                                ],
                              ),
                              if (isLive) ...[
                                const SizedBox(height: 12),
                                SizedBox(
                                  width: double.infinity,
                                  child: ElevatedButton.icon(
                                    style: ElevatedButton.styleFrom(
                                      backgroundColor: BrandConfig.accentYellow,
                                      foregroundColor: BrandConfig.textPrimaryBlack,
                                      elevation: 0,
                                      padding: const EdgeInsets.symmetric(
                                        vertical: 10,
                                        horizontal: 14,
                                      ),
                                      shape: RoundedRectangleBorder(
                                        borderRadius: BorderRadius.circular(10),
                                      ),
                                    ),
                                    onPressed: () {
                                      ref
                                          .read(rideRepositoryProvider.notifier)
                                          .selectActiveRide(ride);
                                      context.push('/customer/active-ride');
                                    },
                                    icon: const Icon(Icons.my_location_rounded, size: 17),
                                    label: Text(
                                      isMr ? 'प्रवास ट्रॅक करा' : 'Track',
                                      style: const TextStyle(
                                        fontWeight: FontWeight.w800,
                                        fontSize: 13,
                                      ),
                                    ),
                                  ),
                                ),
                              ],
                              if (ride.status == RideStatus.rideCompleted) ...[
                                const SizedBox(height: 12),
                                if (ride.ratingGiven == null)
                                  SizedBox(
                                    width: double.infinity,
                                    child: OutlinedButton.icon(
                                      style: OutlinedButton.styleFrom(
                                        backgroundColor: BrandConfig.accentYellow
                                            .withValues(alpha: isDark ? 0.16 : 0.22),
                                        foregroundColor: isDark
                                            ? BrandConfig.accentYellow
                                            : BrandConfig.textPrimaryBlack,
                                        side: const BorderSide(
                                          color: BrandConfig.accentYellowDark,
                                          width: 1.2,
                                        ),
                                        padding: const EdgeInsets.symmetric(
                                          vertical: 9,
                                          horizontal: 14,
                                        ),
                                        shape: RoundedRectangleBorder(
                                          borderRadius: BorderRadius.circular(10),
                                        ),
                                      ),
                                      onPressed: () => showRateRideDialog(
                                        context: context,
                                        ref: ref,
                                        ride: ride,
                                      ),
                                      icon: const Icon(Icons.star_rounded, size: 18),
                                      label: Text(
                                        isMr ? 'ही राइड रेट करा' : 'Rate This Ride',
                                        style: const TextStyle(
                                          fontWeight: FontWeight.w800,
                                          fontSize: 13,
                                        ),
                                      ),
                                    ),
                                  )
                                else
                                  Container(
                                    width: double.infinity,
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 10,
                                      vertical: 8,
                                    ),
                                    decoration: BoxDecoration(
                                      color: isDark
                                          ? AppColors.darkSurfaceElevated
                                          : AppColors.surface,
                                      borderRadius: BorderRadius.circular(10),
                                      border: Border.all(color: borderColor),
                                    ),
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Row(
                                          children: [
                                            ...List.generate(
                                              5,
                                              (i) => Icon(
                                                i < (ride.ratingGiven ?? 0)
                                                    ? Icons.star_rounded
                                                    : Icons.star_outline_rounded,
                                                size: 16,
                                                color: i < (ride.ratingGiven ?? 0)
                                                    ? BrandConfig.accentYellow
                                                    : mutedText,
                                              ),
                                            ),
                                            const SizedBox(width: 6),
                                            Text(
                                              RideRatingModel.labelForStars(
                                                ride.ratingGiven ?? 0,
                                                isMr: isMr,
                                              ),
                                              style: TextStyle(
                                                fontWeight: FontWeight.w700,
                                                fontSize: 12,
                                                color: onSurface,
                                              ),
                                            ),
                                            const Spacer(),
                                            if (ride.ratingCreatedAt != null &&
                                                ride.ratingCreatedAt!.length >= 10)
                                              Text(
                                                ride.ratingCreatedAt!.substring(0, 10),
                                                style: TextStyle(
                                                  fontSize: 10.5,
                                                  color: mutedText,
                                                ),
                                              ),
                                          ],
                                        ),
                                        if (ride.ratingComment != null &&
                                            ride.ratingComment!.trim().isNotEmpty) ...[
                                          const SizedBox(height: 4),
                                          Text(
                                            '"${ride.ratingComment!}"',
                                            maxLines: 2,
                                            overflow: TextOverflow.ellipsis,
                                            style: TextStyle(
                                              fontSize: 11.5,
                                              fontStyle: FontStyle.italic,
                                              color: secondaryText,
                                            ),
                                          ),
                                        ],
                                      ],
                                    ),
                                  ),
                              ],
                            ],
                          ),
                        ),
                      );
                    },
                  ),
                ),
          ),
        ],
      ),
    );
  }

  Widget _buildFilterChip(int index, String label) {
    final isSelected = _selectedFilterIndex == index;
    return InkWell(
      onTap: () => setState(() => _selectedFilterIndex = index),
      borderRadius: BorderRadius.circular(20),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
        decoration: BoxDecoration(
          color: isSelected ? BrandConfig.accentYellow : context.surfaceAdaptive,
          borderRadius: BorderRadius.circular(20),
          border: Border.all(
            color: isSelected
                ? BrandConfig.accentYellowDark
                : context.borderAdaptive,
            width: isSelected ? 1.4 : 1,
          ),
        ),
        child: Text(
          label,
          style: TextStyle(
            fontSize: 12,
            fontWeight: isSelected ? FontWeight.w800 : FontWeight.w600,
            color: isSelected
                ? BrandConfig.textPrimaryBlack
                : context.textPrimaryAdaptive,
          ),
        ),
      ),
    );
  }
}
