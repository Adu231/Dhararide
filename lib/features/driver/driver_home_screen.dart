import 'dart:async';
import 'package:flutter/foundation.dart' show kDebugMode;
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:latlong2/latlong.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../core/brand/brand_config.dart';
import '../../core/config/realtime_config.dart';
import '../../core/realtime/realtime_events.dart';
import '../../core/realtime/realtime_service.dart';
import '../../core/services/driver_location_publisher_service.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/app_state_widgets.dart';
import '../../core/widgets/auto_rickshaw_icon.dart';
import '../../core/widgets/cancel_ride_dialog.dart';
import '../../core/widgets/custom_buttons.dart';
import '../../core/widgets/dharashiv_map_widget.dart';
import '../../core/widgets/stat_card.dart';
import '../../data/models/driver_model.dart';
import '../../data/models/enums.dart';
import '../../data/models/ride_model.dart';
import '../../data/repositories/api_repository_support.dart';
import '../../data/repositories/driver_repository.dart';
import '../../data/repositories/ride_repository.dart';
import '../../data/session/session_manager.dart';
import '../../core/widgets/status_badge.dart';
import 'pending_approval_screen.dart';

enum MockRideStage {
  pendingRequest,
  accepted,
  arrivedAtPickup,
  rideStarted,
  completed,
  rejected,
}

class DriverHomeScreen extends ConsumerStatefulWidget {
  /// Gates the development-only [MockRideStage] card behind [kDebugMode].
  /// Defaults to [kDebugMode] and can be overridden in tests to verify
  /// production/release behavior.
  final bool enableDevSimulation;

  const DriverHomeScreen({
    super.key,
    this.enableDevSimulation = kDebugMode,
  });

  @override
  ConsumerState<DriverHomeScreen> createState() => _DriverHomeScreenState();
}

class _DriverHomeScreenState extends ConsumerState<DriverHomeScreen> {
  bool _isOnline = true;
  MockRideStage _mockRideStage = MockRideStage.pendingRequest;
  StreamSubscription<RealtimeInboundEvent>? _realtimeEventSub;

  @override
  void initState() {
    super.initState();
    _realtimeEventSub = ref.read(realtimeServiceProvider).events.listen((event) {
      if (!mounted) return;
      final repo = ref.read(rideRepositoryProvider.notifier);
      if (event is IncomingRideRequestEvent) {
        if (_isOnline) {
          repo.applyAuthoritativeRideSync(event.ride);
        }
      } else if (event is RideRequestExpiredEvent) {
        final active = ref.read(rideRepositoryProvider).activeRide;
        if (active != null &&
            active.id == event.rideId &&
            active.status == RideStatus.searching) {
          repo.clearActiveRide();
        }
      } else if (event is RideCancelledEvent) {
        repo.applyAuthoritativeCancellation(event);
      } else if (event is RideStateSyncEvent) {
        repo.applyAuthoritativeRideSync(event.ride);
      }
    });
  }

  @override
  void dispose() {
    _realtimeEventSub?.cancel();
    super.dispose();
  }

  Future<void> _openGoogleMaps(String address) async {
    final query = Uri.encodeComponent(address);
    final uri = Uri.parse('${BrandConfig.deepLinkMapsUrl}$query');
    if (await canLaunchUrl(uri)) {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    }
  }

  void _showCustomerLocationModal(BuildContext context, {RideModel? ride}) {
    final isMr = ref.read(stringsProvider).isMr;
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) => Container(
        height: MediaQuery.of(ctx).size.height * 0.8,
        decoration: BoxDecoration(
          color: ctx.surfaceAdaptive,
          borderRadius: const BorderRadius.vertical(top: Radius.circular(24)),
        ),
        padding: const EdgeInsets.fromLTRB(20, 12, 20, 20),
        child: ride == null
            ? Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Center(
                    child: Container(
                      width: 44,
                      height: 4,
                      decoration: BoxDecoration(
                        color: ctx.borderAdaptive,
                        borderRadius: BorderRadius.circular(2),
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  Align(
                    alignment: Alignment.centerRight,
                    child: IconButton(
                      icon: Icon(Icons.close, color: ctx.textPrimaryAdaptive),
                      onPressed: () => Navigator.pop(ctx),
                    ),
                  ),
                  Expanded(
                    child: AppEmptyState(
                      icon: Icons.location_off_outlined,
                      title: isMr
                          ? 'प्रवाशाचे स्थान उपलब्ध नाही'
                          : 'Customer Location Unavailable',
                      subtitle: isMr
                          ? 'सक्रिय राइड माहिती उपलब्ध झाल्यावर प्रवाशाचे पिकअप स्थान येथे दिसेल.'
                          : 'Passenger pickup location will appear here when an active ride is assigned.',
                    ),
                  ),
                ],
              )
            : Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Center(
                    child: Container(
                      width: 44,
                      height: 4,
                      decoration: BoxDecoration(
                        color: ctx.borderAdaptive,
                        borderRadius: BorderRadius.circular(2),
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Expanded(
                        child: Row(
                          children: [
                            const Icon(Icons.location_on, color: AppColors.error, size: 24),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    isMr ? 'प्रवाशाचे थेट स्थान' : 'Customer Live Location',
                                    style: TextStyle(
                                      fontWeight: FontWeight.bold,
                                      fontSize: 16,
                                      color: ctx.textPrimaryAdaptive,
                                    ),
                                  ),
                                  Text(
                                    '${ride.customerName} • ${ride.pickup.placeName}',
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: TextStyle(
                                      fontSize: 11,
                                      color: ctx.textMutedAdaptive,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                      ),
                      IconButton(
                        icon: Icon(Icons.close, color: ctx.textPrimaryAdaptive),
                        onPressed: () => Navigator.pop(ctx),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: ctx.elevatedAdaptive,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: ctx.borderAdaptive),
                    ),
                    child: Row(
                      children: [
                        const Icon(Icons.near_me, color: AppColors.info, size: 20),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                isMr
                                    ? 'पिकअप ठिकाण: ${ride.pickup.placeName}'
                                    : 'Pickup Spot: ${ride.pickup.placeName}',
                                style: TextStyle(
                                  fontWeight: FontWeight.bold,
                                  fontSize: 13,
                                  color: ctx.textPrimaryAdaptive,
                                ),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                ride.pickup.address.isNotEmpty
                                    ? ride.pickup.address
                                    : ride.destination.placeName,
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                  fontSize: 11,
                                  color: ctx.textSecondaryAdaptive,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 10),
                  Expanded(
                    child: ClipRRect(
                      borderRadius: BorderRadius.circular(16),
                      child: DharashivMapWidget(
                        pickup: LatLng(
                          ride.pickup.latitude,
                          ride.pickup.longitude,
                        ),
                        destination: LatLng(
                          ride.destination.latitude,
                          ride.destination.longitude,
                        ),
                        userLocation: const LatLng(18.1870, 76.0415),
                        pickupLabel: '${ride.customerName} (${ride.pickup.placeName})',
                        destinationLabel: ride.destination.placeName,
                        height: 280,
                        isFullScreen: false,
                        showControls: true,
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Expanded(
                        child: PrimaryButton(
                          text: isMr ? 'Google Maps मध्ये उघडा' : 'Open in Google Maps',
                          icon: Icons.navigation_outlined,
                          onClick: () {
                            _openGoogleMaps(
                              ride.pickup.address.isNotEmpty
                                  ? ride.pickup.address
                                  : ride.pickup.placeName,
                            );
                          },
                        ),
                      ),
                      const SizedBox(width: 10),
                      SizedBox(
                        height: 52,
                        child: OutlinedButton(
                          style: OutlinedButton.styleFrom(
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                            side: BorderSide(color: ctx.borderAdaptive),
                          ),
                          onPressed: () => Navigator.pop(ctx),
                          child: Text(
                            isMr ? 'बंद करा' : 'Close',
                            style: TextStyle(color: ctx.textPrimaryAdaptive),
                          ),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
      ),
    );
  }

  Widget _buildDemoStepper(int currentStep) {
    final steps = ['Accepted', 'Arrived', 'In Ride', 'Completed'];

    return Container(
      padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 12),
      decoration: BoxDecoration(
        color: context.elevatedAdaptive,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: context.borderAdaptive),
      ),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: List.generate(steps.length, (index) {
          final isPast = index < currentStep;
          final isCurrent = index == currentStep;

          final Color circleBg = isPast
              ? context.successAdaptive
              : (isCurrent ? BrandConfig.accentYellow : Colors.transparent);
          final Color circleBorder = isPast
              ? context.successAdaptive
              : (isCurrent ? context.amberAccentAdaptive : context.borderAdaptive);
          final Color iconColor = isPast
              ? Colors.white
              : (isCurrent ? BrandConfig.textPrimaryBlack : context.textMutedAdaptive);
          final Color textColor = isCurrent
              ? context.textPrimaryAdaptive
              : (isPast ? context.successAdaptive : context.textMutedAdaptive);

          return Row(
            children: [
              Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(
                    width: 20,
                    height: 20,
                    decoration: BoxDecoration(
                      color: circleBg,
                      shape: BoxShape.circle,
                      border: Border.all(color: circleBorder, width: 1.5),
                    ),
                    child: Center(
                      child: isPast
                          ? const Icon(Icons.check, size: 12, color: Colors.white)
                          : Text(
                              '${index + 1}',
                              style: TextStyle(
                                fontSize: 10,
                                fontWeight: FontWeight.bold,
                                color: iconColor,
                              ),
                            ),
                    ),
                  ),
                  const SizedBox(height: 3),
                  Text(
                    steps[index],
                    style: TextStyle(
                      fontSize: 10,
                      color: textColor,
                      fontWeight: isCurrent ? FontWeight.bold : FontWeight.w500,
                    ),
                  ),
                ],
              ),
              if (index < steps.length - 1)
                Container(
                  width: 18,
                  height: 2,
                  margin: const EdgeInsets.only(bottom: 14),
                  color: index < currentStep
                      ? context.successAdaptive
                      : context.borderAdaptive,
                ),
            ],
          );
        }),
      ),
    );
  }

  Widget _buildMockRideRequestCard(BuildContext context, RideModel ride) {
    final isMr = ref.watch(stringsProvider).isMr;
    final isDark = context.isDarkMode;
    final fare = (ride.finalFare ?? ride.suggestedFare).toStringAsFixed(0);
    final paymentText = ride.paymentMethod == PaymentMethod.cash
        ? (isMr ? 'रोख' : 'Cash')
        : 'UPI';
    switch (_mockRideStage) {
      case MockRideStage.pendingRequest:
        return Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: isDark ? context.amberSurfaceAdaptive : AppColors.primaryLight,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: BrandConfig.accentYellow, width: 2),
            boxShadow: [
              BoxShadow(
                color: AppColors.primaryDark.withOpacity(0.18),
                blurRadius: 10,
                offset: const Offset(0, 4),
              ),
            ],
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // Header with Demo Request badge
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Row(
                    children: [
                      const Icon(Icons.notification_important, color: AppColors.warning, size: 22),
                      const SizedBox(width: 8),
                      Text(
                        'New Ride Request',
                        style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15, color: context.textPrimaryAdaptive),
                      ),
                    ],
                  ),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                    decoration: BoxDecoration(
                      color: BrandConfig.textPrimaryBlack,
                      borderRadius: BorderRadius.circular(10),
                      border: isDark
                          ? Border.all(
                              color: BrandConfig.accentYellow.withValues(alpha: 0.45),
                            )
                          : null,
                    ),
                    child: const Text(
                      'REQUEST',
                      style: TextStyle(
                        color: BrandConfig.accentYellow,
                        fontWeight: FontWeight.bold,
                        fontSize: 10,
                        letterSpacing: 0.5,
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 12),

              // Customer Info
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                decoration: BoxDecoration(
                  color: context.surfaceAdaptive,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: context.borderAdaptive),
                ),
                child: Row(
                  children: [
                    const CircleAvatar(
                      radius: 20,
                      backgroundColor: BrandConfig.accentYellow,
                      child: Icon(Icons.person, color: BrandConfig.textPrimaryBlack, size: 20),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            ride.customerName,
                            style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14, color: context.textPrimaryAdaptive),
                          ),
                          const SizedBox(height: 2),
                          Row(
                            children: [
                              Icon(Icons.payments_outlined, size: 14, color: context.amberAccentAdaptive),
                              const SizedBox(width: 4),
                              Text(
                                '${ride.passengerCount} ${ride.passengerCount == 1 ? 'Passenger' : 'Passengers'} • $paymentText',
                                style: TextStyle(fontSize: 11, color: context.textSecondaryAdaptive),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                    InkWell(
                      onTap: () => _showCustomerLocationModal(context, ride: ride),
                      borderRadius: BorderRadius.circular(8),
                      child: Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                        decoration: BoxDecoration(
                          color: isDark ? context.amberSurfaceAdaptive : AppColors.primaryLight,
                          borderRadius: BorderRadius.circular(8),
                          border: Border.all(color: context.amberAccentAdaptive.withValues(alpha: 0.5)),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            const Icon(Icons.location_on, size: 14, color: AppColors.error),
                            const SizedBox(width: 3),
                            Text('Map', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: context.textPrimaryAdaptive)),
                          ],
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 10),

              // Route Information
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: context.surfaceAdaptive,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: context.borderAdaptive),
                ),
                child: Column(
                  children: [
                    InkWell(
                      onTap: () => _showCustomerLocationModal(context, ride: ride),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Icon(Icons.my_location, color: context.successAdaptive, size: 18),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                  children: [
                                    Text('Pickup Location:', style: TextStyle(fontSize: 10, color: context.textMutedAdaptive)),
                                    const Row(
                                      children: [
                                        Icon(Icons.near_me, size: 11, color: AppColors.info),
                                        SizedBox(width: 2),
                                        Text('See on Map >', style: TextStyle(fontSize: 10, fontWeight: FontWeight.bold, color: AppColors.info)),
                                      ],
                                    ),
                                  ],
                                ),
                                Text(ride.pickup.placeName, style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13, color: context.textPrimaryAdaptive)),
                                if (ride.pickup.address.isNotEmpty)
                                  Text(ride.pickup.address, style: TextStyle(fontSize: 11, color: context.textSecondaryAdaptive)),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                    Padding(
                      padding: const EdgeInsets.only(left: 8),
                      child: Align(
                        alignment: Alignment.centerLeft,
                        child: Icon(Icons.more_vert, size: 14, color: context.textMutedAdaptive),
                      ),
                    ),
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Icon(Icons.location_on, color: AppColors.error, size: 18),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text('Destination Drop:', style: TextStyle(fontSize: 10, color: context.textMutedAdaptive)),
                              Text(ride.destination.placeName, style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13, color: context.textPrimaryAdaptive)),
                              if (ride.destination.address.isNotEmpty)
                                Text(ride.destination.address, style: TextStyle(fontSize: 11, color: context.textSecondaryAdaptive)),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 10),

              // Fare Details
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                decoration: BoxDecoration(
                  color: context.surfaceAdaptive,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: context.borderAdaptive),
                ),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceAround,
                  children: [
                    Column(
                      children: [
                        Text('Payment', style: TextStyle(fontSize: 10, color: context.textMutedAdaptive)),
                        const SizedBox(height: 2),
                        Text(paymentText, style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14, color: context.textPrimaryAdaptive)),
                      ],
                    ),
                    Container(height: 24, width: 1, color: context.borderAdaptive),
                    Column(
                      children: [
                        Text('Passengers', style: TextStyle(fontSize: 10, color: context.textMutedAdaptive)),
                        const SizedBox(height: 2),
                        Text('${ride.passengerCount}', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14, color: context.textPrimaryAdaptive)),
                      ],
                    ),
                    Container(height: 24, width: 1, color: context.borderAdaptive),
                    Column(
                      children: [
                        Text('Suggested Fare', style: TextStyle(fontSize: 10, color: context.textMutedAdaptive)),
                        const SizedBox(height: 2),
                        Text('₹$fare', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15, color: context.successAdaptive)),
                      ],
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 6),
              Center(
                child: Text(
                  '0% Platform Fee • 100% fare directly to you in $paymentText',
                  style: TextStyle(fontSize: 11, color: context.successAdaptive, fontWeight: FontWeight.bold),
                ),
              ),
              const SizedBox(height: 10),

              // Option to see customer current location
              SizedBox(
                width: double.infinity,
                height: 44,
                child: OutlinedButton.icon(
                  style: OutlinedButton.styleFrom(
                    foregroundColor: context.textPrimaryAdaptive,
                    side: BorderSide(color: context.borderAdaptive, width: 1.2),
                    backgroundColor: context.surfaceAdaptive,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                  ),
                  icon: const Icon(Icons.location_searching_rounded, size: 18, color: AppColors.error),
                  label: Text(
                    'See Customer Current Location',
                    style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13, color: context.textPrimaryAdaptive),
                  ),
                  onPressed: () => _showCustomerLocationModal(context, ride: ride),
                ),
              ),
              const SizedBox(height: 10),

              // Accept & Reject Buttons
              Row(
                children: [
                  Expanded(
                    child: PrimaryButton(
                      text: 'Accept',
                      icon: Icons.check_circle_outline,
                      onClick: () {
                        setState(() => _mockRideStage = MockRideStage.accepted);
                        ScaffoldMessenger.of(context).showSnackBar(
                          const SnackBar(
                            content: Text('Dev Ride Accepted - Drive to Pickup'),
                            duration: Duration(seconds: 2),
                          ),
                        );
                      },
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: SecondaryButton(
                      text: 'Reject',
                      icon: Icons.cancel_outlined,
                      borderColor: AppColors.error,
                      onClick: () {
                        setState(() => _mockRideStage = MockRideStage.rejected);
                        ScaffoldMessenger.of(context).showSnackBar(
                          const SnackBar(
                            content: Text('Dev Ride Request Rejected'),
                            duration: Duration(seconds: 2),
                          ),
                        );
                      },
                    ),
                  ),
                ],
              ),
            ],
          ),
        );

      case MockRideStage.accepted:
        return Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: context.surfaceAdaptive,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: AppColors.info.withOpacity(0.5), width: 1.5),
            boxShadow: [
              BoxShadow(
                color: Colors.black.withOpacity(0.04),
                blurRadius: 8,
                offset: const Offset(0, 3),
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
                      const Icon(Icons.directions_car, color: AppColors.info, size: 20),
                      const SizedBox(width: 8),
                      Text(
                        'Ride Details',
                        style: TextStyle(
                          fontWeight: FontWeight.bold,
                          fontSize: 15,
                          color: context.textPrimaryAdaptive,
                        ),
                      ),
                    ],
                  ),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                    decoration: BoxDecoration(
                      color: AppColors.info.withOpacity(0.15),
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: AppColors.info.withOpacity(0.4)),
                    ),
                    child: const Text(
                      'Heading to Pickup',
                      style: TextStyle(color: AppColors.info, fontWeight: FontWeight.bold, fontSize: 11),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 12),

              _buildDemoStepper(0),
              const SizedBox(height: 12),

              // Customer info
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: context.elevatedAdaptive,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: context.borderAdaptive),
                ),
                child: Row(
                  children: [
                    const CircleAvatar(
                      radius: 20,
                      backgroundColor: BrandConfig.accentYellow,
                      child: Icon(Icons.person, color: BrandConfig.textPrimaryBlack, size: 20),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            ride.customerName,
                            style: TextStyle(
                              fontWeight: FontWeight.bold,
                              fontSize: 14,
                              color: context.textPrimaryAdaptive,
                            ),
                          ),
                          Text(
                            ride.customerPhone,
                            style: TextStyle(fontSize: 12, color: context.textSecondaryAdaptive),
                          ),
                        ],
                      ),
                    ),
                    IconButton(
                      icon: const Icon(Icons.location_on, color: AppColors.error),
                      tooltip: 'See Customer Location',
                      onPressed: () => _showCustomerLocationModal(context, ride: ride),
                    ),
                    IconButton(
                      icon: Icon(Icons.phone, color: context.successAdaptive),
                      tooltip: 'Call Customer',
                      onPressed: () {
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(
                            content: Text(
                              isMr
                                  ? '${ride.customerName} ला कॉल करत आहे: ${ride.customerPhone}'
                                  : 'Calling ${ride.customerName}: ${ride.customerPhone}',
                            ),
                          ),
                        );
                      },
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 12),

              // Route & Fare
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: context.elevatedAdaptive,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: context.borderAdaptive),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    InkWell(
                      onTap: () => _showCustomerLocationModal(context, ride: ride),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  isMr ? 'पिकअप ठिकाण:' : 'Pickup Location:',
                                  style: TextStyle(fontSize: 10, color: context.textMutedAdaptive),
                                ),
                                Text(
                                  ride.pickup.placeName,
                                  style: TextStyle(
                                    fontWeight: FontWeight.bold,
                                    fontSize: 13,
                                    color: context.textPrimaryAdaptive,
                                  ),
                                ),
                              ],
                            ),
                          ),
                          const Icon(Icons.near_me, size: 16, color: AppColors.info),
                        ],
                      ),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      isMr ? 'गंतव्य ठिकाण:' : 'Destination Drop:',
                      style: TextStyle(fontSize: 10, color: context.textMutedAdaptive),
                    ),
                    Text(
                      ride.destination.placeName,
                      style: TextStyle(
                        fontWeight: FontWeight.bold,
                        fontSize: 13,
                        color: context.textPrimaryAdaptive,
                      ),
                    ),
                    Divider(height: 18, color: context.borderAdaptive),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text(
                          isMr ? 'प्रवासी: ${ride.passengerCount}' : 'Passengers: ${ride.passengerCount}',
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                            color: context.textPrimaryAdaptive,
                          ),
                        ),
                        Text(
                          isMr ? 'भाडे: ₹$fare ($paymentText)' : 'Fare: ₹$fare ($paymentText)',
                          style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14, color: context.successAdaptive),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 16),

              // Functional Button: Arrived at Pickup
              PrimaryButton(
                text: 'Arrived at Pickup',
                icon: Icons.pin_drop_rounded,
                onClick: () {
                  setState(() => _mockRideStage = MockRideStage.arrivedAtPickup);
                  ScaffoldMessenger.of(context).showSnackBar(
                    const SnackBar(
                      content: Text('Status updated: Arrived at Pickup'),
                      duration: Duration(seconds: 2),
                    ),
                  );
                },
              ),
              const SizedBox(height: 6),
              Center(
                child: TextButton(
                  onPressed: () async {
                    final selection = await showCancelRideDialog(
                      context: context,
                      ref: ref,
                      fallbackRole: UserRole.driver,
                      executeRepositoryCancel: false,
                    );
                    if (selection != null && mounted) {
                      setState(() => _mockRideStage = MockRideStage.rejected);
                    }
                  },
                  child: const Text('Decline / Cancel Ride', style: TextStyle(color: AppColors.error, fontSize: 11)),
                ),
              ),
            ],
          ),
        );

      case MockRideStage.arrivedAtPickup:
        return Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: context.surfaceAdaptive,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: AppColors.warning.withOpacity(0.5), width: 1.5),
            boxShadow: [
              BoxShadow(
                color: Colors.black.withOpacity(0.04),
                blurRadius: 8,
                offset: const Offset(0, 3),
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
                      const Icon(Icons.how_to_reg, color: AppColors.warning, size: 20),
                      const SizedBox(width: 8),
                      Text(
                        'Ride Details',
                        style: TextStyle(
                          fontWeight: FontWeight.bold,
                          fontSize: 15,
                          color: context.textPrimaryAdaptive,
                        ),
                      ),
                    ],
                  ),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                    decoration: BoxDecoration(
                      color: AppColors.warning.withOpacity(0.15),
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: AppColors.warning.withOpacity(0.4)),
                    ),
                    child: const Text(
                      'At Pickup',
                      style: TextStyle(color: AppColors.warning, fontWeight: FontWeight.bold, fontSize: 11),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 12),

              _buildDemoStepper(1),
              const SizedBox(height: 12),

              // Alert Banner
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: isDark ? context.amberSurfaceAdaptive : AppColors.primaryLight,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: BrandConfig.accentYellow),
                ),
                child: Row(
                  children: [
                    Icon(Icons.check_circle, color: context.successAdaptive, size: 18),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        'Arrived at ${ride.pickup.placeName}. Customer notified. Board passenger and start ride.',
                        style: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w600,
                          color: context.textPrimaryAdaptive,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 12),

              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: context.elevatedAdaptive,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: context.borderAdaptive),
                ),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            isMr
                                ? 'प्रवासी: ${ride.customerName} (${ride.customerPhone})'
                                : 'Customer: ${ride.customerName} (${ride.customerPhone})',
                            style: TextStyle(
                              fontWeight: FontWeight.bold,
                              fontSize: 13,
                              color: context.textPrimaryAdaptive,
                            ),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            isMr
                                ? 'गंतव्य: ${ride.destination.placeName}'
                                : 'Destination: ${ride.destination.placeName}',
                            style: TextStyle(fontSize: 12, color: context.textSecondaryAdaptive),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            isMr
                                ? 'भाडे: ₹$fare ($paymentText)'
                                : 'Fare: ₹$fare ($paymentText)',
                            style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold, color: context.successAdaptive),
                          ),
                        ],
                      ),
                    ),
                    IconButton(
                      icon: const Icon(Icons.location_on, color: AppColors.error),
                      tooltip: 'See Customer Location',
                      onPressed: () => _showCustomerLocationModal(context, ride: ride),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 16),

              // Functional Button: Start Ride
              PrimaryButton(
                text: isMr ? 'प्रवास सुरू करा' : 'Start Ride',
                icon: Icons.play_arrow_rounded,
                onClick: () {
                  setState(() => _mockRideStage = MockRideStage.rideStarted);
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(
                      content: Text(
                        isMr
                            ? 'प्रवास सुरू - ${ride.destination.placeName} कडे निघालो'
                            : 'Ride in Progress - Heading to ${ride.destination.placeName}',
                      ),
                      duration: const Duration(seconds: 2),
                    ),
                  );
                },
              ),
            ],
          ),
        );

      case MockRideStage.rideStarted:
        return Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: context.surfaceAdaptive,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: context.amberAccentAdaptive, width: 2),
            boxShadow: [
              BoxShadow(
                color: AppColors.primaryDark.withOpacity(0.12),
                blurRadius: 8,
                offset: const Offset(0, 3),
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
                      Icon(Icons.electric_rickshaw, color: context.amberAccentAdaptive, size: 22),
                      const SizedBox(width: 8),
                      Text(
                        'Ride Details',
                        style: TextStyle(
                          fontWeight: FontWeight.bold,
                          fontSize: 15,
                          color: context.textPrimaryAdaptive,
                        ),
                      ),
                    ],
                  ),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                    decoration: BoxDecoration(
                      color: BrandConfig.accentYellow,
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: const Text(
                      'Trip in Progress',
                      style: TextStyle(color: BrandConfig.textPrimaryBlack, fontWeight: FontWeight.bold, fontSize: 11),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 12),

              _buildDemoStepper(2),
              const SizedBox(height: 12),

              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: context.elevatedAdaptive,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: context.borderAdaptive),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Icon(Icons.navigation, color: context.amberAccentAdaptive, size: 18),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            isMr
                                ? '${ride.destination.placeName} कडे निघालो'
                                : 'En route to ${ride.destination.placeName}',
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
                      isMr
                          ? 'प्रवासी: ${ride.customerName}'
                          : 'Passenger: ${ride.customerName}',
                      style: TextStyle(fontSize: 12, color: context.textSecondaryAdaptive),
                    ),
                    Divider(height: 18, color: context.borderAdaptive),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text(
                          isMr ? 'ड्रॉपवर घ्यायचे भाडे: ₹$fare' : 'Fare to Collect at Drop: ₹$fare',
                          style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13, color: context.successAdaptive),
                        ),
                        Text(
                          isMr ? '०% कमिशन' : '0% Commission',
                          style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: context.successAdaptive),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 16),

              // Functional Button: Complete Ride
              PrimaryButton(
                text: isMr ? 'प्रवास पूर्ण करा' : 'Complete Ride',
                icon: Icons.check_circle_rounded,
                onClick: () {
                  setState(() => _mockRideStage = MockRideStage.completed);
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(
                      content: Text(
                        isMr
                            ? 'प्रवास पूर्ण! ₹$fare ($paymentText) प्राप्त झाले'
                            : 'Ride Completed! ₹$fare ($paymentText) received',
                      ),
                      duration: const Duration(seconds: 3),
                    ),
                  );
                },
              ),
            ],
          ),
        );

      case MockRideStage.completed:
        return Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: context.surfaceAdaptive,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: context.successAdaptive.withValues(alpha: 0.5), width: 1.5),
            boxShadow: [
              BoxShadow(
                color: AppColors.success.withOpacity(0.08),
                blurRadius: 10,
                offset: const Offset(0, 3),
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
                      Icon(Icons.task_alt, color: context.successAdaptive, size: 22),
                      const SizedBox(width: 8),
                      Text(
                        'Ride Completed!',
                        style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15, color: context.successAdaptive),
                      ),
                    ],
                  ),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                    decoration: BoxDecoration(
                      color: AppColors.success.withOpacity(0.15),
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Text(
                      'COMPLETED',
                      style: TextStyle(color: context.successAdaptive, fontWeight: FontWeight.bold, fontSize: 11),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 12),

              _buildDemoStepper(3),
              const SizedBox(height: 12),

              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: AppColors.success.withOpacity(0.08),
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: context.successAdaptive.withValues(alpha: 0.3)),
                ),
                child: Column(
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text('Fare Received:', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13, color: context.textPrimaryAdaptive)),
                        Text('₹$fare ($paymentText)', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16, color: context.successAdaptive)),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text('Platform Fee:', style: TextStyle(fontSize: 12, color: context.textSecondaryAdaptive)),
                        Text('₹0 (0% Fee - 100% to Driver)', style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold, color: context.successAdaptive)),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text('Trip Route:', style: TextStyle(fontSize: 12, color: context.textSecondaryAdaptive)),
                        Flexible(
                          child: Text(
                            '${ride.pickup.placeName} → ${ride.destination.placeName}',
                            textAlign: TextAlign.end,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: context.textPrimaryAdaptive),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 16),

              // Button to show mock request again
              PrimaryButton(
                text: 'Show Mock Request Again',
                icon: Icons.replay_rounded,
                onClick: () {
                  setState(() => _mockRideStage = MockRideStage.pendingRequest);
                },
              ),
            ],
          ),
        );

      case MockRideStage.rejected:
        return Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: context.surfaceAdaptive,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: context.borderAdaptive),
            boxShadow: [
              BoxShadow(
                color: Colors.black.withOpacity(0.03),
                blurRadius: 8,
                offset: const Offset(0, 3),
              ),
            ],
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Row(
                    children: [
                      Icon(Icons.cancel_outlined, color: AppColors.error, size: 22),
                      SizedBox(width: 8),
                      Text(
                        'Mock Request Rejected',
                        style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14, color: AppColors.error),
                      ),
                    ],
                  ),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                    decoration: BoxDecoration(
                      color: AppColors.error.withOpacity(0.12),
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: const Text(
                      'REJECTED',
                      style: TextStyle(color: AppColors.error, fontWeight: FontWeight.bold, fontSize: 11),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              Text(
                'You declined the ride request. You can re-trigger and test it again anytime below.',
                style: TextStyle(fontSize: 12, color: context.textSecondaryAdaptive),
              ),
              const SizedBox(height: 14),

              // Button to show mock request again
              PrimaryButton(
                text: 'Show Mock Request Again',
                icon: Icons.refresh_rounded,
                onClick: () {
                  setState(() => _mockRideStage = MockRideStage.pendingRequest);
                },
              ),
            ],
          ),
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
    final rideState = ref.watch(rideRepositoryProvider);

    if (driver == null) {
      return Scaffold(
        backgroundColor: Theme.of(context).scaffoldBackgroundColor,
        appBar: AppBar(
          title: Row(
            children: [
              const AutoRickshawIcon(size: 34),
              const SizedBox(width: 10),
              Text(
                BrandConfig.appName,
                style: TextStyle(
                  fontSize: 16,
                  fontWeight: FontWeight.bold,
                  color: context.textPrimaryAdaptive,
                ),
              ),
            ],
          ),
        ),
        body: AppEmptyState(
          icon: Icons.person_off_outlined,
          title: isMr
              ? 'चालक प्रोफाइल उपलब्ध नाही'
              : 'Driver Profile Unavailable',
          subtitle: isMr
              ? 'सवारी विनंत्या आणि कमाई पाहण्यासाठी कृपया तुमच्या चालक खात्यातून लॉगिन करा.'
              : 'Please sign in with a registered driver account to view ride requests and earnings.',
          actionLabel: isMr ? 'लॉगिन करा' : 'Go to Login',
          onAction: () => context.go('/login'),
        ),
      );
    }

    if (driver.verificationStatus == DriverVerificationStatus.pending) {
      return const PendingApprovalScreen();
    }

    final activeRide = rideState.activeRide;
    final currentDriverId = driver.id;
    final hasSearchingRide = _isOnline && activeRide != null && activeRide.status == RideStatus.searching;
    final hasActiveOngoingRide = _isOnline &&
        activeRide != null &&
        activeRide.driverId == currentDriverId &&
        activeRide.status != RideStatus.searching &&
        activeRide.status != RideStatus.cancelled &&
        activeRide.status != RideStatus.rideCompleted;

    final rideRepo = ref.read(rideRepositoryProvider.notifier);
    final earnings = rideRepo.calculateDriverEarnings(currentDriverId);
    final todayEarnings = (earnings['todayEarnings'] as double? ?? 0.0).toStringAsFixed(0);
    final todayRides = (earnings['todayRidesCount'] as int? ?? 0).toString();
    final driverRating = driver.rating;
    final totalRides = driver.totalRides > 0
        ? driver.totalRides
        : (earnings['totalRidesCount'] as int? ?? 0);
    final driverRides = rideRepo.getRidesForDriver(currentDriverId);
    final RideModel? simulationRide = activeRide ??
        (driverRides.isNotEmpty
            ? driverRides.first
            : (rideState.rides.isNotEmpty ? rideState.rides.first : null));
    final showDevSimulation = widget.enableDevSimulation &&
        kDebugMode &&
        !hasSearchingRide &&
        !hasActiveOngoingRide &&
        simulationRide != null;
    final isDark = context.isDarkMode;

    return Scaffold(
      backgroundColor: Theme.of(context).scaffoldBackgroundColor,
      appBar: AppBar(
        title: Row(
          children: [
            const AutoRickshawIcon(size: 34),
            const SizedBox(width: 10),
            Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(driver.name, style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold, color: context.textPrimaryAdaptive)),
                Text(driver.autoNumber, style: TextStyle(fontSize: 12, color: context.textMutedAdaptive)),
              ],
            ),
          ],
        ),
        actions: [
          IconButton(
            icon: const Icon(Icons.person),
            onPressed: () => context.go('/driver/profile'),
          ),
        ],
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // Online/Offline Toggle Card
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
              decoration: BoxDecoration(
                color: _isOnline ? AppColors.success.withOpacity(0.12) : context.surfaceAdaptive,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(
                  color: _isOnline ? AppColors.success.withOpacity(0.35) : context.borderAdaptive,
                ),
              ),
              child: Row(
                children: [
                  Container(
                    width: 12,
                    height: 12,
                    decoration: BoxDecoration(
                      color: _isOnline ? context.successAdaptive : context.textMutedAdaptive,
                      shape: BoxShape.circle,
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          _isOnline ? strings.statusOnline : strings.statusOffline,
                          style: TextStyle(
                            fontSize: 16,
                            fontWeight: FontWeight.bold,
                            color: _isOnline ? context.successAdaptive : context.textSecondaryAdaptive,
                          ),
                        ),
                        Text(
                          _isOnline ? strings.driverOnlineDesc : strings.driverOfflineDesc,
                          style: TextStyle(fontSize: 11, color: context.textMutedAdaptive),
                        ),
                      ],
                    ),
                  ),
                  Switch(
                    value: _isOnline,
                    activeColor: AppColors.success,
                    onChanged: (val) {
                      setState(() => _isOnline = val);
                      ref
                          .read(driverRepositoryProvider.notifier)
                          .toggleOnlineStatus(driver!.id, val);
                      final publisher =
                          ref.read(driverLocationPublisherProvider.notifier);
                      if (val) {
                        unawaited(
                          publisher.startTracking(
                            driverId: driver.id,
                            activeRideId: activeRide?.id,
                          ),
                        );
                      } else {
                        unawaited(publisher.stopTracking());
                      }

                      final mode = ref.read(repositoryDataSourceModeProvider);
                      final realtime = ref.read(realtimeServiceProvider);
                      final contract = ref.read(realtimeEventContractProvider);
                      if (mode == RepositoryDataSourceMode.api &&
                          realtime.currentState.isConnected &&
                          contract.isEventConfigured(
                            contract.driverAvailabilityEmitEvent,
                          )) {
                        try {
                          realtime.emitEvent(
                            contract.driverAvailabilityEmitEvent,
                            DriverAvailabilityPayload(
                              driverId: driver.id,
                              availability: val
                                  ? DriverAvailability.online
                                  : DriverAvailability.offline,
                              h3Index: driver.h3Index,
                              timestamp: DateTime.now().toUtc(),
                            ).toPayload(),
                          );
                        } on RealtimeException {
                          // Connection status is surfaced independently by RealtimeService.
                        }
                      }
                    },
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),

            // Development-Only Mock Ride Simulation Section (never rendered in production)
            if (showDevSimulation) ...[
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Row(
                    children: [
                      Icon(Icons.bolt, color: context.amberAccentAdaptive, size: 18),
                      const SizedBox(width: 6),
                      Text(
                        'Mock Ride Simulation',
                        style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13, color: context.textSecondaryAdaptive),
                      ),
                    ],
                  ),
                  if (_mockRideStage != MockRideStage.pendingRequest)
                    TextButton.icon(
                      style: TextButton.styleFrom(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                        visualDensity: VisualDensity.compact,
                      ),
                      icon: Icon(Icons.refresh, size: 14, color: context.textPrimaryAdaptive),
                      label: Text('Reset', style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold, color: context.textPrimaryAdaptive)),
                      onPressed: () {
                        setState(() => _mockRideStage = MockRideStage.pendingRequest);
                      },
                    ),
                ],
              ),
              const SizedBox(height: 8),

              // The Interactive Mock Ride Card (driven by existing ride record)
              _buildMockRideRequestCard(context, simulationRide),
              const SizedBox(height: 16),
            ] else if (!hasSearchingRide && !hasActiveOngoingRide) ...[
              Container(
                width: double.infinity,
                decoration: BoxDecoration(
                  color: context.surfaceAdaptive,
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(color: context.borderAdaptive),
                ),
                child: AppEmptyState(
                  icon: _isOnline
                      ? Icons.electric_rickshaw_outlined
                      : Icons.power_settings_new_rounded,
                  title: _isOnline
                      ? (isMr ? 'सध्या कोणतीही राइड विनंती नाही' : 'No Ride Requests Right Now')
                      : strings.statusOffline,
                  subtitle: _isOnline
                      ? strings.driverOnlineDesc
                      : strings.driverOfflineDesc,
                ),
              ),
              const SizedBox(height: 16),
            ],

            // Real Searching Ride Request Card (if customer booked concurrently)
            if (hasSearchingRide) ...[
              Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: isDark ? context.amberSurfaceAdaptive : AppColors.primaryLight,
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(color: BrandConfig.accentYellow, width: 2),
                  boxShadow: [
                    BoxShadow(color: AppColors.primaryDark.withOpacity(0.15), blurRadius: 10, offset: const Offset(0, 4)),
                  ],
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Expanded(
                          child: Row(
                            children: [
                              const Icon(Icons.notification_important, color: AppColors.warning, size: 20),
                              const SizedBox(width: 6),
                              Flexible(
                                child: Text(
                                  strings.newRideRequest,
                                  style: TextStyle(
                                    fontWeight: FontWeight.bold,
                                    fontSize: 14,
                                    color: context.textPrimaryAdaptive,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                          decoration: BoxDecoration(
                            color: BrandConfig.accentYellow,
                            borderRadius: BorderRadius.circular(12),
                          ),
                          child: const Text(
                            'New',
                            style: TextStyle(
                              fontWeight: FontWeight.bold,
                              fontSize: 11,
                              color: BrandConfig.textPrimaryBlack,
                            ),
                          ),
                        ),
                      ],
                    ),
                    Divider(height: 20, color: context.borderAdaptive),
                    Row(
                      children: [
                        Icon(Icons.my_location, color: context.successAdaptive, size: 16),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            activeRide.pickup.placeName,
                            style: TextStyle(
                              fontWeight: FontWeight.w600,
                              color: context.textPrimaryAdaptive,
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        const Icon(Icons.location_on, color: AppColors.error, size: 16),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            activeRide.destination.placeName,
                            style: TextStyle(
                              fontWeight: FontWeight.w600,
                              color: context.textPrimaryAdaptive,
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 14),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text(
                          'Suggested Fare: ₹${activeRide.suggestedFare.toStringAsFixed(0)}',
                          style: TextStyle(
                            fontWeight: FontWeight.bold,
                            color: context.textPrimaryAdaptive,
                          ),
                        ),
                        Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                              decoration: BoxDecoration(
                                color: BrandConfig.accentYellowLight,
                                borderRadius: BorderRadius.circular(8),
                              ),
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  const Icon(Icons.people_outline, size: 13, color: BrandConfig.textPrimaryBlack),
                                  const SizedBox(width: 4),
                                  Text(
                                    '${activeRide.passengerCount} ${activeRide.passengerCount == 1 ? strings.passengerSingular : strings.passengerPlural}',
                                    style: const TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: BrandConfig.textPrimaryBlack),
                                  ),
                                ],
                              ),
                            ),
                            const SizedBox(width: 8),
                            Text('0% Fee', style: TextStyle(color: context.successAdaptive, fontWeight: FontWeight.bold, fontSize: 12)),
                          ],
                        ),
                      ],
                    ),
                    const SizedBox(height: 16),
                    Row(
                      children: [
                        Expanded(
                          child: PrimaryButton(
                            text: strings.accept,
                            onClick: () async {
                              final mode = ref.read(repositoryDataSourceModeProvider);
                              if (mode == RepositoryDataSourceMode.api) {
                                final messenger = ScaffoldMessenger.of(context);
                                final router = GoRouter.of(context);
                                try {
                                  final confirmed = await ref
                                      .read(rideRepositoryProvider.notifier)
                                      .requestDriverAcceptRideRemote(
                                        activeRide.id,
                                        driver!,
                                      );
                                  if (!mounted) return;
                                  if (confirmed) {
                                    router.push('/driver/active-ride');
                                  } else {
                                    messenger.showSnackBar(
                                      SnackBar(
                                        content: Text(
                                          strings.isMr
                                              ? 'ही राइड इतर चालकाने स्वीकारली किंवा कालबाह्य झाली आहे.'
                                              : 'Ride request already claimed or expired.',
                                        ),
                                      ),
                                    );
                                  }
                                } on RealtimeException catch (e) {
                                  if (!mounted) return;
                                  messenger.showSnackBar(
                                    SnackBar(content: Text(e.message)),
                                  );
                                }
                                return;
                              }
                              ref
                                  .read(rideRepositoryProvider.notifier)
                                  .driverAcceptRide(activeRide.id, driver!);
                              context.push('/driver/active-ride');
                            },
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: SecondaryButton(
                            text: strings.reject,
                            onClick: () async {
                              await showCancelRideDialog(
                                context: context,
                                ref: ref,
                                ride: activeRide,
                                fallbackRole: UserRole.driver,
                              );
                            },
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 16),
            ],

            // Real Ongoing Active Ride Card (allows driver to return to active ride control)
            if (hasActiveOngoingRide) ...[
              Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: context.surfaceAdaptive,
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(color: AppColors.info, width: 1.5),
                  boxShadow: [
                    BoxShadow(color: Colors.black.withOpacity(0.04), blurRadius: 8, offset: const Offset(0, 3)),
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
                            const Icon(Icons.directions_car, color: AppColors.info, size: 20),
                            const SizedBox(width: 8),
                            Text(
                              isMr ? 'सक्रिय ग्राहक प्रवास' : 'Ongoing Customer Ride',
                              style: TextStyle(
                                fontWeight: FontWeight.bold,
                                fontSize: 14,
                                color: context.textPrimaryAdaptive,
                              ),
                            ),
                          ],
                        ),
                        StatusBadge.fromRideStatus(activeRide.status),
                      ],
                    ),
                    const Divider(height: 18),
                    Text(
                      '${isMr ? 'प्रवासी: ' : 'Customer: '}${activeRide.customerName} (${activeRide.customerPhone})',
                      style: TextStyle(
                        fontWeight: FontWeight.w600,
                        fontSize: 13,
                        color: context.textPrimaryAdaptive,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      '${isMr ? 'पिकअप: ' : 'Pickup: '}${activeRide.pickup.placeName}',
                      style: TextStyle(fontSize: 12, color: context.textSecondaryAdaptive),
                    ),
                    Text(
                      '${isMr ? 'ड्रॉप: ' : 'Drop: '}${activeRide.destination.placeName}',
                      style: TextStyle(fontSize: 12, color: context.textSecondaryAdaptive),
                    ),
                    const SizedBox(height: 14),
                    PrimaryButton(
                      text: isMr
                          ? 'चालू प्रवास व्यवस्थापित करा (${activeRide.status.label})'
                          : 'Manage Live Ride (${activeRide.status.label})',
                      icon: Icons.navigation_outlined,
                      onClick: () => context.push('/driver/active-ride'),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 16),
            ],

            // Daily Earnings Card
            Row(
              children: [
                Expanded(
                  child: StatCard(
                    title: strings.todaysEarnings,
                    value: '₹$todayEarnings',
                    icon: Icons.account_balance_wallet,
                    subtitle: isMr ? '१००% थेट तुम्हाला (०% फी)' : '100% directly to you (0% fee)',
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: StatCard(
                    title: strings.todaysRides,
                    value: todayRides,
                    icon: Icons.electric_rickshaw,
                    subtitle: isMr ? 'पूर्ण झालेले प्रवास' : 'Completed rides',
                  ),
                ),
              ],
            ),
            const SizedBox(height: 20),

            // Driver rating & stats
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: context.surfaceAdaptive,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: context.borderAdaptive),
              ),
              child: Row(
                children: [
                  Icon(Icons.star, size: 36, color: context.amberAccentAdaptive),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          '$driverRating Rating',
                          style: TextStyle(
                            fontSize: 16,
                            fontWeight: FontWeight.bold,
                            color: context.textPrimaryAdaptive,
                          ),
                        ),
                        Text(
                          'Based on $totalRides total rides in Dharashiv',
                          style: TextStyle(
                            fontSize: 12,
                            color: context.textMutedAdaptive,
                          ),
                        ),
                      ],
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
