import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../core/brand/brand_config.dart';
import '../../core/services/local_notification_service.dart';
import '../../core/services/ride_lifecycle_rules.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/cancel_ride_dialog.dart';
import '../../core/widgets/custom_buttons.dart';
import '../../core/widgets/responsive_container.dart';
import '../../core/widgets/status_badge.dart';
import '../../data/models/enums.dart';
import '../../data/models/notification_model.dart';
import '../../data/models/ride_model.dart';
import '../../data/repositories/ride_repository.dart';
import '../../data/session/session_manager.dart';

class ActiveRideDriverScreen extends ConsumerWidget {
  const ActiveRideDriverScreen({super.key});

  Future<void> _makePhoneCall(String phone) async {
    final uri = Uri.parse('tel:$phone');
    if (await canLaunchUrl(uri)) {
      await launchUrl(uri);
    }
  }

  Future<void> _openGoogleMaps(String address) async {
    final query = Uri.encodeComponent(address);
    final uri = Uri.parse('${BrandConfig.deepLinkMapsUrl}$query');
    if (await canLaunchUrl(uri)) {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    }
  }

  void _sendRideNotification(WidgetRef ref, NotificationType type, RideModel ride, bool isMr) {
    try {
      final notif = NotificationModel(
        id: 'notif_${type.name}_${ride.id}_${DateTime.now().millisecondsSinceEpoch}',
        type: type,
        titleEn: type.name,
        titleMr: type.name,
        bodyEn: '',
        bodyMr: '',
        rideId: ride.id,
        driverName: ride.driverName,
        driverPhone: ride.driverPhone,
        autoNumber: ride.autoNumber,
        fare: ride.finalFare ?? ride.suggestedFare,
        pickupAddress: ride.pickup.placeName,
        destinationAddress: ride.destination.placeName,
        distance: '0.5 km away',
        eta: 'ETA: 2 min',
      );
      ref.read(localNotificationServiceProvider).showNotificationForModel(
        notif,
        userRole: UserRole.customer,
        isMr: isMr,
      );
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final strings = ref.watch(stringsProvider);
    final driver = ref.watch(currentDriverProvider);
    final activeRide = ref.watch(rideRepositoryProvider).activeRide;
    final isDriverAssigned =
        driver != null && activeRide != null && activeRide.driverId == driver.id;

    if (activeRide == null || !isDriverAssigned) {
      return ResponsiveContainer(
        child: Center(
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              const Text('No active ride for driver'),
              const SizedBox(height: 12),
              PrimaryButton(text: 'Return to Dashboard', onClick: () => context.go('/driver/home')),
            ],
          ),
        ),
      );
    }

    final isStarted = activeRide.status == RideStatus.rideStarted;

    return ResponsiveContainer(
      appBar: AppBar(
        title: const Text('Active Customer Ride'),
        actions: [
          StatusBadge.fromRideStatus(activeRide.status),
          const SizedBox(width: 16),
        ],
      ),
      child: SingleChildScrollView(
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 16),
        child: Column(
          children: [
            // Driver Ride Lifecycle Stepper
            Container(
              padding: const EdgeInsets.all(12),
              margin: const EdgeInsets.only(bottom: 16),
              decoration: BoxDecoration(
                color: context.surfaceAdaptive,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: context.borderAdaptive),
                boxShadow: [
                  BoxShadow(color: Colors.black.withOpacity(0.03), blurRadius: 6, offset: const Offset(0, 2)),
                ],
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      const Icon(Icons.sync, size: 16, color: BrandConfig.accentYellowDark),
                      const SizedBox(width: 6),
                      Text(
                        strings.isMr
                            ? 'सद्यस्थिती: ${activeRide.status.label}'
                            : 'Live Status: ${activeRide.status.label}',
                        style: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.bold,
                          color: context.textPrimaryAdaptive,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      _buildStepItem(context, 0, strings.isMr ? 'नियुक्त' : 'Assigned', activeRide.status),
                      _buildStepLine(context, 0, activeRide.status),
                      _buildStepItem(context, 1, strings.isMr ? 'येत आहे' : 'Arriving', activeRide.status),
                      _buildStepLine(context, 1, activeRide.status),
                      _buildStepItem(context, 2, strings.isMr ? 'पोहोचला' : 'Arrived', activeRide.status),
                      _buildStepLine(context, 2, activeRide.status),
                      _buildStepItem(context, 3, strings.isMr ? 'सुरू' : 'Started', activeRide.status),
                      _buildStepLine(context, 3, activeRide.status),
                      _buildStepItem(context, 4, strings.isMr ? 'पूर्ण' : 'Complete', activeRide.status),
                    ],
                  ),
                ],
              ),
            ),

            // Customer Card
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: context.surfaceAdaptive,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: context.borderAdaptive),
              ),
              child: Column(
                children: [
                  Row(
                    children: [
                      const CircleAvatar(
                        radius: 24,
                        backgroundColor: BrandConfig.accentYellow,
                        child: Icon(Icons.person, color: BrandConfig.textPrimaryBlack),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              activeRide.customerName,
                              style: TextStyle(
                                fontWeight: FontWeight.bold,
                                fontSize: 16,
                                color: context.textPrimaryAdaptive,
                              ),
                            ),
                            Text(
                              activeRide.customerPhone,
                              style: TextStyle(color: context.textSecondaryAdaptive, fontSize: 13),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const Divider(height: 20),
                  Row(
                    children: [
                      Expanded(
                        child: SecondaryButton(
                          text: strings.callCustomer,
                          icon: Icons.phone,
                          onClick: () => _makePhoneCall(activeRide.customerPhone),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: SecondaryButton(
                          text: strings.viewLocation,
                          icon: Icons.navigation,
                          onClick: () => _openGoogleMaps(isStarted ? activeRide.destination.address : activeRide.pickup.address),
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
                    strings.isMr ? 'पिकअप ठिकाण:' : 'Pickup Location:',
                    style: TextStyle(fontSize: 11, color: context.textMutedAdaptive),
                  ),
                  Text(
                    activeRide.pickup.placeName,
                    style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14, color: context.textPrimaryAdaptive),
                  ),
                  const SizedBox(height: 12),
                  Text(
                    strings.isMr ? 'गंतव्य ठिकाण:' : 'Destination Drop:',
                    style: TextStyle(fontSize: 11, color: context.textMutedAdaptive),
                  ),
                  Text(
                    activeRide.destination.placeName,
                    style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14, color: context.textPrimaryAdaptive),
                  ),
                  const SizedBox(height: 12),
                  Text(
                    strings.isMr ? 'अंदाजित अंतर:' : 'Sample Trip Distance:',
                    style: TextStyle(fontSize: 11, color: context.textMutedAdaptive),
                  ),
                  Text(
                    '2.4 km',
                    style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14, color: context.textPrimaryAdaptive),
                  ),
                  Divider(height: 24, color: context.borderAdaptive),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Flexible(
                        child: Text(
                          strings.isMr ? 'घ्यायचे भाडे:' : 'Fare to Collect:',
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(fontWeight: FontWeight.w600, color: context.textPrimaryAdaptive),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Flexible(
                        child: Text(
                          '₹${activeRide.suggestedFare.toStringAsFixed(0)} (${activeRide.paymentMethod.label})',
                          overflow: TextOverflow.ellipsis,
                          textAlign: TextAlign.end,
                          style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16, color: AppColors.success),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 24),

            // Driver Status Control Buttons (Step-by-Step)
            if (activeRide.status == RideStatus.driverAccepted) ...[
              PrimaryButton(
                text: strings.isMr ? 'पिकअपकडे निघालो' : 'Heading to Pickup',
                icon: Icons.directions_car,
                onClick: () {
                  final ok = ref
                      .read(rideRepositoryProvider.notifier)
                      .updateRideStatus(
                        RideStatus.driverArriving,
                        driverId: driver.id,
                      );
                  if (!ok) return;
                  _sendRideNotification(ref, NotificationType.driverArriving, activeRide, strings.isMr);
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(
                      content: Text(
                        strings.isMr ? 'स्थिती अद्यतनित: पिकअपकडे येत आहे' : 'Status updated: Driver Arriving',
                      ),
                    ),
                  );
                },
              ),
              const SizedBox(height: 10),
              SecondaryButton(
                text: strings.isMr ? 'पिकअपवर पोहोचलो' : 'Arrived at Pickup',
                icon: Icons.pin_drop_rounded,
                onClick: () {
                  final ok = ref
                      .read(rideRepositoryProvider.notifier)
                      .updateRideStatus(
                        RideStatus.driverArrived,
                        driverId: driver.id,
                      );
                  if (!ok) return;
                  _sendRideNotification(ref, NotificationType.driverArrived, activeRide, strings.isMr);
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(
                      content: Text(
                        strings.isMr ? 'स्थिती अद्यतनित: पिकअपवर पोहोचलो' : 'Status updated: Driver Arrived at Pickup',
                      ),
                    ),
                  );
                },
              ),
            ] else if (activeRide.status == RideStatus.driverArriving) ...[
              PrimaryButton(
                text: strings.isMr ? 'पिकअपवर पोहोचलो' : 'Arrived at Pickup',
                icon: Icons.pin_drop_rounded,
                onClick: () {
                  final ok = ref
                      .read(rideRepositoryProvider.notifier)
                      .updateRideStatus(
                        RideStatus.driverArrived,
                        driverId: driver.id,
                      );
                  if (!ok) return;
                  _sendRideNotification(ref, NotificationType.driverArrived, activeRide, strings.isMr);
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(
                      content: Text(
                        strings.isMr ? 'स्थिती अद्यतनित: पिकअपवर पोहोचलो' : 'Status updated: Driver Arrived at Pickup',
                      ),
                    ),
                  );
                },
              ),
            ] else if (activeRide.status == RideStatus.driverArrived) ...[
              _DriverArrivalCodeVerificationSection(
                ride: activeRide,
                driverId: driver.id,
                onRideStarted: () => _sendRideNotification(
                  ref,
                  NotificationType.rideStarted,
                  activeRide,
                  strings.isMr,
                ),
              ),
            ] else if (activeRide.status == RideStatus.rideStarted) ...[
              PrimaryButton(
                text: strings.completeRide,
                icon: Icons.check_circle,
                onClick: () {
                  final ok = ref
                      .read(rideRepositoryProvider.notifier)
                      .completeActiveRide(driverId: driver.id);
                  if (!ok) return;
                  _sendRideNotification(ref, NotificationType.rideCompleted, activeRide, strings.isMr);
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(
                      content: Text(
                        strings.isMr ? 'प्रवास यशस्वीरित्या पूर्ण झाला!' : 'Ride completed successfully!',
                      ),
                    ),
                  );
                },
              ),
            ] else ...[
              PrimaryButton(
                text: strings.isMr ? 'डॅशबोर्डवर परत जा' : 'Return to Dashboard',
                icon: Icons.dashboard,
                onClick: () => context.go('/driver/home'),
              ),
            ],
            if (RideLifecycleRules.canCancelStatus(activeRide.status)) ...[
              const SizedBox(height: 12),
              SizedBox(
                width: double.infinity,
                child: OutlinedButton.icon(
                  style: OutlinedButton.styleFrom(
                    foregroundColor: AppColors.error,
                    side: const BorderSide(color: AppColors.error),
                    padding: const EdgeInsets.symmetric(vertical: 12),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                    ),
                  ),
                  onPressed: () async {
                    final selection = await showCancelRideDialog(
                      context: context,
                      ref: ref,
                      ride: activeRide,
                      fallbackRole: UserRole.driver,
                    );
                    if (selection != null && context.mounted) {
                      context.go('/driver/home');
                    }
                  },
                  icon: const Icon(Icons.cancel_outlined, size: 18),
                  label: Text(
                    strings.isMr ? 'राइड रद्द करा' : 'Cancel Ride',
                    style: const TextStyle(fontWeight: FontWeight.w700),
                  ),
                ),
              ),
            ],
            const SizedBox(height: 16),
          ],
        ),
      ),
    );
  }

  int _getDriverStepIndex(RideStatus status) {
    switch (status) {
      case RideStatus.searching:
        return -1;
      case RideStatus.driverAccepted:
        return 0;
      case RideStatus.driverArriving:
        return 1;
      case RideStatus.driverArrived:
        return 2;
      case RideStatus.rideStarted:
        return 3;
      case RideStatus.rideCompleted:
        return 4;
      case RideStatus.cancelled:
        return -1;
    }
  }

  Widget _buildStepItem(
      BuildContext context, int stepIndex, String title, RideStatus status) {
    final current = _getDriverStepIndex(status);
    final isPassed = current >= 0 && stepIndex < current;
    final isCurrent = current >= 0 && stepIndex == current;

    final circleBg = isPassed
        ? AppColors.success
        : (isCurrent ? BrandConfig.accentYellow : context.elevatedAdaptive);
    final circleBorder = isPassed
        ? AppColors.success
        : (isCurrent ? BrandConfig.textPrimaryBlack : context.borderAdaptive);

    return Column(
      children: [
        Container(
          width: 22,
          height: 22,
          decoration: BoxDecoration(
            color: circleBg,
            shape: BoxShape.circle,
            border: Border.all(color: circleBorder, width: isCurrent ? 2 : 1.5),
          ),
          child: Center(
            child: isPassed
                ? const Icon(Icons.check, size: 12, color: Colors.white)
                : (isCurrent
                    ? const Icon(Icons.radio_button_checked, size: 12, color: BrandConfig.textPrimaryBlack)
                    : Text(
                        '${stepIndex + 1}',
                        style: TextStyle(
                          fontSize: 10,
                          fontWeight: FontWeight.bold,
                          color: context.textMutedAdaptive,
                        ),
                      )),
          ),
        ),
        const SizedBox(height: 4),
        Text(
          title,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: TextStyle(
            fontSize: 9,
            fontWeight: isCurrent ? FontWeight.bold : FontWeight.normal,
            color: isCurrent
                ? (context.isDarkMode
                    ? BrandConfig.accentYellow
                    : BrandConfig.textPrimaryBlack)
                : (isPassed ? AppColors.success : context.textMutedAdaptive),
          ),
        ),
      ],
    );
  }

  Widget _buildStepLine(BuildContext context, int leftIndex, RideStatus status) {
    final current = _getDriverStepIndex(status);
    final isPassed = current >= 0 && leftIndex < current;

    return Expanded(
      child: Container(
        height: 2,
        margin: const EdgeInsets.only(bottom: 14),
        color: isPassed ? AppColors.success : context.borderAdaptive,
      ),
    );
  }
}

class _DriverArrivalCodeVerificationSection extends ConsumerStatefulWidget {
  final RideModel ride;
  final String driverId;
  final VoidCallback onRideStarted;

  const _DriverArrivalCodeVerificationSection({
    required this.ride,
    required this.driverId,
    required this.onRideStarted,
  });

  @override
  ConsumerState<_DriverArrivalCodeVerificationSection> createState() =>
      _DriverArrivalCodeVerificationSectionState();
}

class _DriverArrivalCodeVerificationSectionState
    extends ConsumerState<_DriverArrivalCodeVerificationSection> {
  final _codeController = TextEditingController();
  String? _errorText;

  @override
  void dispose() {
    _codeController.dispose();
    super.dispose();
  }

  void _verifyAndStart(bool isMr) {
    final repo = ref.read(rideRepositoryProvider.notifier);
    if (!widget.ride.arrivalCodeVerified) {
      final result = repo.verifyArrivalCode(
        widget.ride.id,
        _codeController.text,
        driverId: widget.driverId,
      );
      if (result != ArrivalCodeVerificationStatus.verified) {
        setState(() {
          switch (result) {
            case ArrivalCodeVerificationStatus.expired:
              _errorText = isMr
                  ? 'पडताळणी कोडची २ मिनिटांची मुदत संपली आहे.'
                  : 'Verification code has expired (2-minute limit).';
            case ArrivalCodeVerificationStatus.missingCode:
              _errorText = isMr
                  ? 'पिकअप पडताळणी कोड अद्याप उपलब्ध नाही.'
                  : 'Pickup verification code unavailable.';
            case ArrivalCodeVerificationStatus.wrongDriver:
              _errorText = isMr
                  ? 'हा प्रवास तुमच्या चालक आयडीला नेमलेला नाही.'
                  : 'Unauthorized driver for this ride.';
            case ArrivalCodeVerificationStatus.invalidState:
            case ArrivalCodeVerificationStatus.invalidCode:
            case ArrivalCodeVerificationStatus.verified:
              _errorText = isMr
                  ? 'अवैध ४-अंकी पडताळणी कोड. ग्राहकाकडे तपासा.'
                  : 'Invalid 4-digit verification code. Confirm with customer.';
          }
        });
        return;
      }
    }

    final started = repo.updateRideStatus(
      RideStatus.rideStarted,
      driverId: widget.driverId,
    );
    if (!started) return;

    setState(() => _errorText = null);
    widget.onRideStarted();
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(
          isMr ? 'स्थिती अद्यतनित: प्रवास सुरू झाला' : 'Status updated: Ride Started',
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final strings = ref.watch(stringsProvider);
    final isMr = strings.isMr;

    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: context.surfaceAdaptive,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: context.borderAdaptive),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (!widget.ride.arrivalCodeVerified) ...[
            Text(
              isMr
                  ? 'प्रवास सुरू करण्यासाठी २-मिनिटांचा कोड टाका'
                  : 'Enter 2-Minute Pickup Verification Code',
              style: TextStyle(
                fontWeight: FontWeight.bold,
                fontSize: 13,
                color: context.textPrimaryAdaptive,
              ),
            ),
            const SizedBox(height: 8),
            TextField(
              controller: _codeController,
              keyboardType: TextInputType.number,
              maxLength: 4,
              inputFormatters: [FilteringTextInputFormatter.digitsOnly],
              style: TextStyle(
                fontSize: 18,
                fontWeight: FontWeight.bold,
                letterSpacing: 4,
                color: context.textPrimaryAdaptive,
              ),
              decoration: InputDecoration(
                counterText: '',
                hintText: '••••',
                errorText: _errorText,
                filled: true,
                fillColor: context.elevatedAdaptive,
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(10),
                  borderSide: BorderSide(color: context.borderAdaptive),
                ),
              ),
            ),
            const SizedBox(height: 12),
          ],
          PrimaryButton(
            text: strings.startRide,
            icon: Icons.play_arrow,
            onClick: () => _verifyAndStart(isMr),
          ),
        ],
      ),
    );
  }
}
