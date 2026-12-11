import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:latlong2/latlong.dart';
import '../../core/brand/brand_config.dart';
import '../../core/services/fare_calculation_service.dart';
import '../../core/services/local_notification_service.dart';
import '../../core/services/routing_service.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/cancel_ride_dialog.dart';
import '../../core/widgets/dharashiv_map_widget.dart';
import '../../core/widgets/responsive_container.dart';
import '../../data/models/driver_model.dart';
import '../../data/models/enums.dart';
import '../../data/models/location_model.dart';
import '../../data/models/notification_model.dart';
import '../../data/repositories/driver_repository.dart';
import '../../data/repositories/ride_repository.dart';
import '../../data/session/session_manager.dart';

class FarePreviewScreen extends ConsumerStatefulWidget {
  final LocationPointModel pickup;
  final LocationPointModel destination;

  const FarePreviewScreen({
    super.key,
    required this.pickup,
    required this.destination,
  });

  @override
  ConsumerState<FarePreviewScreen> createState() => _FarePreviewScreenState();
}

class _FarePreviewScreenState extends ConsumerState<FarePreviewScreen> {
  PaymentMethod _selectedPayment = PaymentMethod.cash;
  int _passengerCount = 1;
  final RoutingService _routingService = const RoutingService();
  bool _isSubmitting = false;

  RouteEstimateResult? _roadRoute;
  bool _isLoadingRoute = true;
  bool _hasMapTileError = false;
  int _tileReloadNonce = 0;

  @override
  void initState() {
    super.initState();
    _fetchRoadRoute();
  }

  Future<void> _fetchRoadRoute({bool clearTileError = false}) async {
    final pickupLatLng = LatLng(widget.pickup.latitude, widget.pickup.longitude);
    final destLatLng = LatLng(widget.destination.latitude, widget.destination.longitude);
    setState(() {
      _isLoadingRoute = true;
      if (clearTileError) {
        _hasMapTileError = false;
        _tileReloadNonce++;
      }
    });

    try {
      final route = await _routingService.calculateRoadRoute(pickupLatLng, destLatLng);
      if (!mounted) return;
      setState(() {
        _roadRoute = route;
        _isLoadingRoute = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _roadRoute = _routingService.calculateEstimate(pickupLatLng, destLatLng);
        _isLoadingRoute = false;
      });
    }
  }

  Future<void> _confirmBooking(double fare) async {
    if (_isSubmitting) return;

    final user = ref.read(currentUserProvider);
    if (user == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Please log in to book a ride.')),
      );
      return;
    }

    final existingActive =
        ref.read(rideRepositoryProvider.notifier).getActiveRideForCustomer(user.id);
    if (existingActive != null &&
        existingActive.status != RideStatus.rideCompleted &&
        existingActive.status != RideStatus.cancelled) {
      final isMr = ref.read(stringsProvider).isMr;
      await showDialog<void>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: Text(
            isMr ? 'सक्रिय प्रवास सुरू आहे' : 'Active Ride in Progress',
          ),
          content: Text(
            isMr
                ? 'तुमचा ${existingActive.id} हा प्रवास आधीपासून सुरू आहे. नवीन रिक्षा बुक करण्यापूर्वी कृपया हा प्रवास पूर्ण करा किंवा रद्द करा.'
                : 'You already have an active ride (${existingActive.id}). Please complete or cancel it before booking another ride.',
          ),
          actions: [
            TextButton(
              onPressed: () async {
                Navigator.of(ctx).pop();
                await showCancelRideDialog(
                  context: context,
                  ref: ref,
                  ride: existingActive,
                  fallbackRole: UserRole.customer,
                );
              },
              style: TextButton.styleFrom(foregroundColor: AppColors.error),
              child: Text(isMr ? 'प्रवास रद्द करा' : 'Cancel Ride'),
            ),
            ElevatedButton(
              onPressed: () {
                Navigator.of(ctx).pop();
                ref.read(rideRepositoryProvider.notifier).selectActiveRide(existingActive);
                context.go('/customer/active-ride');
              },
              style: ElevatedButton.styleFrom(
                backgroundColor: BrandConfig.accentYellow,
                foregroundColor: BrandConfig.textPrimaryBlack,
              ),
              child: Text(isMr ? 'प्रवास पहा / पूर्ण करा' : 'View / Complete'),
            ),
          ],
        ),
      );
      return;
    }

    setState(() => _isSubmitting = true);

    try {
      final newRide = ref.read(rideRepositoryProvider.notifier).createRideRequest(
        customer: user,
        pickup: widget.pickup,
        destination: widget.destination,
        suggestedFare: fare,
        paymentMethod: _selectedPayment,
        passengerCount: _passengerCount,
      );

      // Trigger actual native driver notification for incoming booking request
      try {
        final notifService = ref.read(localNotificationServiceProvider);
        final isMr = ref.read(stringsProvider).isMr;
        final notif = NotificationModel(
          id: 'notif_new_${newRide.id}',
          type: NotificationType.newRideRequest,
          titleEn: 'New Ride Request',
          titleMr: 'नवीन राइड विनंती',
          bodyEn: '$_passengerCount ${_passengerCount == 1 ? 'Passenger' : 'Passengers'} • Pickup: ${widget.pickup.placeName} • Drop: ${widget.destination.placeName}',
          bodyMr: '$_passengerCount प्रवासी • पिकअप: ${widget.pickup.placeName} • ड्रॉप: ${widget.destination.placeName}',
          rideId: newRide.id,
          pickupAddress: widget.pickup.placeName,
          destinationAddress: widget.destination.placeName,
          pickupDistance: '0.8 km',
          dropDistance: '${_roadRoute?.distanceKm.toStringAsFixed(1) ?? '3.5'} km',
          fare: fare,
        );
        notifService.showNotificationForModel(notif, userRole: UserRole.driver, isMr: isMr);
      } catch (_) {}

      if (mounted) {
        context.pushReplacement('/customer/searching');
      }
    } catch (e) {
      if (mounted) {
        setState(() => _isSubmitting = false);
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text('Booking failed: $e'),
            backgroundColor: AppColors.error,
          ),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final strings = ref.watch(stringsProvider);
    final isMr = strings.isMr;
    final allDrivers = ref.watch(driverRepositoryProvider);
    final h3Service = ref.watch(h3ServiceProvider);

    final pickupLatLng = LatLng(widget.pickup.latitude, widget.pickup.longitude);
    final destLatLng = LatLng(widget.destination.latitude, widget.destination.longitude);

    // Calculate real road route estimation via modular RoutingService
    final effectiveRoute = _roadRoute ?? _routingService.calculateEstimate(pickupLatLng, destLatLng);

    // Dynamic suggested fare calculation using centralized FareCalculationService
    final fareService = ref.watch(fareCalculationServiceProvider);
    final fareBreakdown = fareService.calculateFare(distanceKm: effectiveRoute.distanceKm);
    final roundedFare = fareBreakdown.cashRoundedFare;
    final distanceKm = effectiveRoute.distanceKm;

    // Query available drivers nearby using Uber H3 indexing & distance ranking
    final nearbyResults = h3Service.findNearbyDrivers(
      pickupLatitude: widget.pickup.latitude,
      pickupLongitude: widget.pickup.longitude,
      allDrivers: allDrivers,
      ringSize: 2, // 2-ring neighborhood coverage in Dharashiv
      maxDistanceKm: 6.0,
    );
    final nearbyDrivers = nearbyResults.map((r) => r.driver).toList();

    return ResponsiveContainer(
      appBar: AppBar(
        title: Text(strings.reviewBooking),
        leading: IconButton(
          icon: const Icon(Icons.arrow_back),
          onPressed: _isSubmitting ? null : () => context.pop(),
        ),
      ),
      child: SingleChildScrollView(
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // 1. Interactive Route Map Preview (OSM - No Google API key required)
            ClipRRect(
              borderRadius: BorderRadius.circular(16),
              child: Container(
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(color: AppColors.border),
                ),
                child: DharashivMapWidget(
                  pickup: pickupLatLng,
                  destination: destLatLng,
                  pickupLabel: widget.pickup.placeName,
                  destinationLabel: widget.destination.placeName,
                  nearbyDrivers: nearbyDrivers,
                  routePolyline: effectiveRoute.polylinePoints,
                  height: 200,
                  tileReloadNonce: _tileReloadNonce,
                  onTileLoadError: () {
                    if (!_hasMapTileError && mounted) {
                      setState(() => _hasMapTileError = true);
                    }
                  },
                  onDriverSelected: (driver) => _showDriverBottomSheet(context, driver),
                ),
              ),
            ),
            if (_isLoadingRoute)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: LinearProgressIndicator(
                  minHeight: 2,
                  backgroundColor: Colors.transparent,
                  valueColor: AlwaysStoppedAnimation<Color>(BrandConfig.accentYellow),
                ),
              ),
            if ((!_isLoadingRoute && !effectiveRoute.isRealRoadRoute) || _hasMapTileError) ...[
              const SizedBox(height: 10),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                decoration: BoxDecoration(
                  color: AppColors.warning.withValues(alpha: 0.12),
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(
                    color: AppColors.warning.withValues(alpha: 0.45),
                  ),
                ),
                child: Row(
                  children: [
                    Icon(
                      Icons.wifi_off_rounded,
                      size: 16,
                      color: context.isDarkMode
                          ? BrandConfig.accentYellow
                          : const Color(0xFFB45309),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        !effectiveRoute.isRealRoadRoute
                            ? (strings.isMr
                                ? 'OSRM मार्ग सेवा ऑफलाइन — अंदाजे अंतर वापरले आहे.'
                                : 'Route service offline — showing estimated distance.')
                            : (strings.isMr
                                ? 'नकाशा टाइल्स लोड होऊ शकल्या नाहीत.'
                                : 'Map tiles failed to load.'),
                        style: TextStyle(
                          fontSize: 11.5,
                          fontWeight: FontWeight.w600,
                          color: context.textPrimaryAdaptive,
                        ),
                      ),
                    ),
                    TextButton(
                      onPressed: _isLoadingRoute
                          ? null
                          : () => _fetchRoadRoute(clearTileError: true),
                      style: TextButton.styleFrom(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                        minimumSize: Size.zero,
                        tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                      ),
                      child: Text(
                        strings.isMr ? 'पुन्हा प्रयत्न करा' : 'Retry',
                        style: TextStyle(
                          fontSize: 11.5,
                          fontWeight: FontWeight.w800,
                          color: context.isDarkMode
                              ? BrandConfig.accentYellow
                              : const Color(0xFFB45309),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ],
            const SizedBox(height: 12),

            // Distance, ETA & Nearby Autos Indicator
            Row(
              children: [
                Expanded(
                  child: Container(
                    padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 10),
                    decoration: BoxDecoration(
                      color: context.surfaceAdaptive,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(
                        color: (!_isLoadingRoute && !effectiveRoute.isRealRoadRoute)
                            ? AppColors.warning.withValues(alpha: 0.5)
                            : context.borderAdaptive,
                      ),
                    ),
                    child: FittedBox(
                      fit: BoxFit.scaleDown,
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(Icons.route, size: 16, color: context.textSecondaryAdaptive),
                          const SizedBox(width: 6),
                          Text(
                            '$distanceKm km',
                            style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13, color: context.textPrimaryAdaptive),
                          ),
                        if (effectiveRoute.isRealRoadRoute) ...[
                          const SizedBox(width: 4),
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 1),
                            decoration: BoxDecoration(
                              color: AppColors.success.withOpacity(0.12),
                              borderRadius: BorderRadius.circular(4),
                            ),
                            child: const Text(
                              'Road',
                              style: TextStyle(fontSize: 9, fontWeight: FontWeight.bold, color: AppColors.success),
                            ),
                          ),
                        ] else if (!_isLoadingRoute) ...[
                          const SizedBox(width: 4),
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 1),
                            decoration: BoxDecoration(
                              color: AppColors.warning.withValues(alpha: 0.16),
                              borderRadius: BorderRadius.circular(4),
                            ),
                            child: Text(
                              strings.isMr ? 'अंदाजे' : 'Est.',
                              style: TextStyle(
                                fontSize: 9,
                                fontWeight: FontWeight.bold,
                                color: context.isDarkMode
                                    ? BrandConfig.accentYellow
                                    : const Color(0xFFB45309),
                              ),
                            ),
                          ),
                        ],
                        ],
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Container(
                    padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 10),
                    decoration: BoxDecoration(
                      color: context.surfaceAdaptive,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: context.borderAdaptive),
                    ),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Icon(Icons.timer_outlined, size: 16, color: context.textSecondaryAdaptive),
                        const SizedBox(width: 6),
                        Text(
                          '~${effectiveRoute.estimatedDurationMinutes} min',
                          style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13, color: context.textPrimaryAdaptive),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                Container(
                  padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 10),
                  decoration: BoxDecoration(
                    color: AppColors.primaryLight,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: BrandConfig.accentYellow),
                  ),
                  child: Row(
                    children: [
                      const Icon(Icons.electric_rickshaw, size: 16, color: BrandConfig.textPrimaryBlack),
                      const SizedBox(width: 4),
                      Text(
                        '${nearbyDrivers.length} auto',
                        style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 12, color: BrandConfig.textPrimaryBlack),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: 14),

            // 2. Clear Location Relationship Card
            Container(
              padding: const EdgeInsets.all(14),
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
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Container(
                        width: 12,
                        height: 12,
                        margin: const EdgeInsets.only(top: 3),
                        decoration: BoxDecoration(
                          color: AppColors.success,
                          shape: BoxShape.circle,
                          border: Border.all(color: Colors.white, width: 2),
                          boxShadow: [
                            BoxShadow(color: AppColors.success.withOpacity(0.4), blurRadius: 4),
                          ],
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              strings.pickupLocation.toUpperCase(),
                              style: const TextStyle(
                                fontSize: 9.5,
                                fontWeight: FontWeight.w700,
                                color: AppColors.textMuted,
                                letterSpacing: 0.5,
                              ),
                            ),
                            const SizedBox(height: 1),
                            Text(
                              widget.pickup.placeName,
                              style: TextStyle(
                                fontWeight: FontWeight.w700,
                                fontSize: 13.5,
                                color: context.textPrimaryAdaptive,
                              ),
                            ),
                            if (widget.pickup.address.isNotEmpty && widget.pickup.address != widget.pickup.placeName)
                              Text(
                                widget.pickup.address,
                                style: TextStyle(fontSize: 11, color: context.textSecondaryAdaptive),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const Padding(
                    padding: EdgeInsets.only(left: 5),
                    child: Align(
                      alignment: Alignment.centerLeft,
                      child: SizedBox(
                        height: 18,
                        child: VerticalDivider(color: Color(0xFFCED4DA), thickness: 1.5),
                      ),
                    ),
                  ),
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Container(
                        width: 12,
                        height: 12,
                        margin: const EdgeInsets.only(top: 3),
                        decoration: BoxDecoration(
                          color: AppColors.error,
                          borderRadius: BorderRadius.circular(2.5),
                          border: Border.all(color: Colors.white, width: 2),
                          boxShadow: [
                            BoxShadow(color: AppColors.error.withOpacity(0.4), blurRadius: 4),
                          ],
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              strings.destinationLocation.toUpperCase(),
                              style: const TextStyle(
                                fontSize: 9.5,
                                fontWeight: FontWeight.w700,
                                color: AppColors.textMuted,
                                letterSpacing: 0.5,
                              ),
                            ),
                            const SizedBox(height: 1),
                            Text(
                              widget.destination.placeName,
                              style: TextStyle(
                                fontWeight: FontWeight.w700,
                                fontSize: 13.5,
                                color: context.textPrimaryAdaptive,
                              ),
                            ),
                            if (widget.destination.address.isNotEmpty && widget.destination.address != widget.destination.placeName)
                              Text(
                                widget.destination.address,
                                style: TextStyle(fontSize: 11, color: context.textSecondaryAdaptive),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),

            // 3. Transparent Fare Breakdown Card
            Container(
              padding: const EdgeInsets.all(16),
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
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            strings.estimatedFare,
                            style: TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w600,
                              color: context.textSecondaryAdaptive,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            '₹${roundedFare.toStringAsFixed(0)}',
                            style: TextStyle(
                              fontSize: 26,
                              fontWeight: FontWeight.w900,
                              color: context.textPrimaryAdaptive,
                            ),
                          ),
                        ],
                      ),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                        decoration: BoxDecoration(
                          color: AppColors.success.withOpacity(0.1),
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(color: AppColors.success.withOpacity(0.3)),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            const Icon(Icons.verified, size: 14, color: AppColors.success),
                            const SizedBox(width: 4),
                            Text(
                              isMr ? '०% कमिशन' : '0% Commission',
                              style: const TextStyle(
                                fontSize: 11,
                                fontWeight: FontWeight.bold,
                                color: AppColors.success,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const Divider(height: 20, color: AppColors.border),

                  // Itemized Breakdown
                  _buildFareLine(
                    isMr
                        ? 'बेस भाडे (पहिल्या ${fareBreakdown.baseDistanceKm.toStringAsFixed(1)} किमीपर्यंत)'
                        : 'Base Fare (first ${fareBreakdown.baseDistanceKm.toStringAsFixed(1)} km)',
                    '₹${fareBreakdown.baseFare.toStringAsFixed(0)}',
                  ),
                  const SizedBox(height: 6),
                  _buildFareLine(
                    isMr
                        ? 'अंतर भाडे (${fareBreakdown.billableDistanceKm.toStringAsFixed(1)} किमी @ ₹${fareBreakdown.ratePerKm.toStringAsFixed(0)}/किमी)'
                        : 'Distance Fare (${fareBreakdown.billableDistanceKm.toStringAsFixed(1)} km @ ₹${fareBreakdown.ratePerKm.toStringAsFixed(0)}/km)',
                    '₹${fareBreakdown.distanceFare.toStringAsFixed(0)}',
                  ),
                  const SizedBox(height: 6),
                  _buildFareLine(
                    isMr ? 'धाराशिव प्लॅटफॉर्म फी' : 'DharRide Platform Fee',
                    isMr ? '₹० (०% कमिशन)' : '₹0 (0% Commission)',
                    isHighlight: true,
                  ),
                  const Divider(height: 20, color: AppColors.border),

                  Row(
                    children: [
                      const Icon(Icons.info_outline, size: 14, color: AppColors.textMuted),
                      const SizedBox(width: 6),
                      Expanded(
                        child: Text(
                          strings.mutualFareNote,
                          style: const TextStyle(fontSize: 10.5, color: AppColors.textMuted),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),

            // 4. Number of Passengers Selector
            Text(
              strings.passengersCountLabel,
              style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: context.textPrimaryAdaptive),
            ),
            const SizedBox(height: 8),
            Row(
              children: [1, 2, 3, 4].map((count) {
                final isSelected = _passengerCount == count;
                return Expanded(
                  child: Padding(
                    padding: EdgeInsets.only(right: count < 4 ? 8 : 0),
                    child: InkWell(
                      onTap: () => setState(() => _passengerCount = count),
                      borderRadius: BorderRadius.circular(12),
                      child: Container(
                        padding: const EdgeInsets.symmetric(vertical: 10),
                        decoration: BoxDecoration(
                          color: isSelected ? AppColors.primaryLight : context.surfaceAdaptive,
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(
                            color: isSelected ? BrandConfig.accentYellowDark : context.borderAdaptive,
                            width: isSelected ? 1.8 : 1,
                          ),
                        ),
                        child: Row(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            Icon(
                              count == 1 ? Icons.person_outline : Icons.people_outline,
                              size: 16,
                              color: isSelected ? BrandConfig.textPrimaryBlack : context.textSecondaryAdaptive,
                            ),
                            const SizedBox(width: 4),
                            Text(
                              '$count',
                              style: TextStyle(
                                fontWeight: isSelected ? FontWeight.w900 : FontWeight.bold,
                                fontSize: 14,
                                color: isSelected ? BrandConfig.textPrimaryBlack : context.textPrimaryAdaptive,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                );
              }).toList(),
            ),
            const SizedBox(height: 16),

            // 5. Payment Method Selector
            Text(
              strings.paymentMethod,
              style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: context.textPrimaryAdaptive),
            ),
            const SizedBox(height: 8),
            Row(
              children: [
                Expanded(
                  child: _buildPaymentTile(
                    label: strings.cash,
                    sublabel: isMr ? 'ड्रायव्हरला थेट द्या' : 'Pay driver directly',
                    icon: Icons.payments_outlined,
                    method: PaymentMethod.cash,
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: _buildPaymentTile(
                    label: strings.onlineUpi,
                    sublabel: isMr ? 'सवारीनंतर QR स्कॅन करा' : 'Scan QR on ride end',
                    icon: Icons.qr_code_scanner,
                    method: PaymentMethod.onlineUpi,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 20),

            // 5. Primary Action: Confirm & Request Auto
            SizedBox(
              width: double.infinity,
              child: ElevatedButton(
                style: ElevatedButton.styleFrom(
                  backgroundColor: BrandConfig.accentYellow,
                  foregroundColor: BrandConfig.textPrimaryBlack,
                  elevation: 1,
                  padding: const EdgeInsets.symmetric(vertical: 14),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(14),
                  ),
                ),
                onPressed: _isSubmitting ? null : () => _confirmBooking(roundedFare),
                child: _isSubmitting
                    ? const SizedBox(
                        height: 22,
                        width: 22,
                        child: CircularProgressIndicator(
                          strokeWidth: 2.5,
                          color: BrandConfig.textPrimaryBlack,
                        ),
                      )
                    : Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          const Icon(Icons.send_rounded, size: 20, color: BrandConfig.textPrimaryBlack),
                          const SizedBox(width: 8),
                          Text(
                            strings.confirmBooking,
                            style: const TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.w900,
                              color: BrandConfig.textPrimaryBlack,
                            ),
                          ),
                        ],
                      ),
              ),
            ),
            const SizedBox(height: 16),
          ],
        ),
      ),
    );
  }

  Widget _buildFareLine(String label, String amount, {bool isHighlight = false}) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Expanded(
          child: Text(
            label,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              fontSize: 12,
              color: isHighlight ? AppColors.success : context.textSecondaryAdaptive,
              fontWeight: isHighlight ? FontWeight.bold : FontWeight.normal,
            ),
          ),
        ),
        const SizedBox(width: 8),
        Text(
          amount,
          style: TextStyle(
            fontSize: 12,
            fontWeight: FontWeight.bold,
            color: isHighlight ? AppColors.success : context.textPrimaryAdaptive,
          ),
        ),
      ],
    );
  }

  Widget _buildPaymentTile({
    required String label,
    required String sublabel,
    required IconData icon,
    required PaymentMethod method,
  }) {
    final isSelected = _selectedPayment == method;
    return InkWell(
      onTap: () => setState(() => _selectedPayment = method),
      borderRadius: BorderRadius.circular(14),
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 12),
        decoration: BoxDecoration(
          color: isSelected ? AppColors.primaryLight : context.surfaceAdaptive,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(
            color: isSelected ? BrandConfig.accentYellowDark : context.borderAdaptive,
            width: isSelected ? 1.8 : 1,
          ),
          boxShadow: [
            BoxShadow(
              color: Colors.black.withOpacity(0.02),
              blurRadius: 6,
              offset: const Offset(0, 2),
            ),
          ],
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(
                  icon,
                  size: 20,
                  color: isSelected ? BrandConfig.textPrimaryBlack : context.textSecondaryAdaptive,
                ),
                const Spacer(),
                if (isSelected)
                  const Icon(Icons.check_circle, size: 16, color: BrandConfig.textPrimaryBlack),
              ],
            ),
            const SizedBox(height: 8),
            Text(
              label,
              style: TextStyle(
                fontWeight: FontWeight.bold,
                fontSize: 13,
                color: isSelected ? BrandConfig.textPrimaryBlack : context.textPrimaryAdaptive,
              ),
            ),
            const SizedBox(height: 2),
            Text(
              sublabel,
              style: TextStyle(
                fontSize: 10,
                color: isSelected ? BrandConfig.textPrimaryBlack.withValues(alpha: 0.7) : context.textMutedAdaptive,
              ),
            ),
          ],
        ),
      ),
    );
  }

  void _showDriverBottomSheet(BuildContext context, DriverModel driver) {
    showModalBottomSheet(
      context: context,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (context) {
        return Container(
          padding: const EdgeInsets.all(20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  CircleAvatar(
                    backgroundColor: BrandConfig.accentYellow,
                    radius: 22,
                    child: const Icon(Icons.person, color: BrandConfig.textPrimaryBlack),
                  ),
                  const SizedBox(width: 12),
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(driver.name, style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
                      Text(driver.autoNumber, style: const TextStyle(color: AppColors.textSecondary, fontSize: 13)),
                    ],
                  ),
                  const Spacer(),
                  Row(
                    children: [
                      const Icon(Icons.star, color: Colors.amber, size: 18),
                      const SizedBox(width: 4),
                      Text('${driver.rating}', style: const TextStyle(fontWeight: FontWeight.bold)),
                    ],
                  ),
                ],
              ),
              const SizedBox(height: 12),
              if (driver.h3Index != null)
                Text(
                  'H3 Hex Cell: ${driver.h3Index}',
                  style: const TextStyle(fontSize: 11, color: AppColors.textMuted),
                ),
            ],
          ),
        );
      },
    );
  }
}
