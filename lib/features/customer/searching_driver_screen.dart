import 'dart:async';
import 'package:flutter/foundation.dart' show kDebugMode;
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/brand/brand_config.dart';
import '../../core/localization/app_strings.dart';
import '../../core/realtime/realtime_events.dart';
import '../../core/realtime/realtime_service.dart';
import '../../core/services/local_notification_service.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/app_state_widgets.dart';
import '../../core/widgets/auto_rickshaw_icon.dart';
import '../../core/widgets/cancel_ride_dialog.dart';
import '../../core/widgets/custom_buttons.dart';
import '../../core/widgets/responsive_container.dart';
import '../../data/models/enums.dart';
import '../../data/models/notification_model.dart';
import '../../data/models/ride_model.dart';
import '../../data/repositories/api_repository_support.dart';
import '../../data/repositories/ride_repository.dart';
import '../../data/session/session_manager.dart';

/// Visual lifecycle states while matching a customer's ride request with drivers.
enum DriverSearchPhase {
  searching,
  noDriversAvailable,
  timedOut,
  error,
  driverAccepted,
}

/// Optional async polling outcome for driver-matching backend integration or tests.
enum DriverSearchPollOutcome {
  searching,
  noDriversAvailable,
  error,
  offline,
}

class SearchingDriverScreen extends ConsumerStatefulWidget {
  final Duration searchTimeout;
  final Future<DriverSearchPollOutcome> Function(RideModel ride)?
      onCheckAvailability;

  /// Gates optional developer state-preview tools strictly behind [kDebugMode].
  final bool enableDevTools;

  const SearchingDriverScreen({
    super.key,
    this.searchTimeout = const Duration(seconds: 60),
    this.onCheckAvailability,
    this.enableDevTools = kDebugMode,
  });

  @override
  ConsumerState<SearchingDriverScreen> createState() =>
      _SearchingDriverScreenState();
}

class _SearchingDriverScreenState extends ConsumerState<SearchingDriverScreen> {
  Timer? _timeoutTimer;
  StreamSubscription<RealtimeInboundEvent>? _realtimeEventSub;
  StreamSubscription<RealtimeConnectionState>? _realtimeConnSub;
  DriverSearchPhase _phase = DriverSearchPhase.searching;
  bool _isOfflineError = false;
  String? _errorDetail;
  bool _notifiedAcceptance = false;

  @override
  void initState() {
    super.initState();
    _bindRealtimeListeners();
    final initialRide = ref.read(rideRepositoryProvider).activeRide;
    if (_isAcceptedRide(initialRide)) {
      _phase = DriverSearchPhase.driverAccepted;
    } else {
      _startSearchSession();
    }
  }

  void _bindRealtimeListeners() {
    final realtime = ref.read(realtimeServiceProvider);
    _realtimeEventSub = realtime.events.listen((event) {
      if (!mounted) return;
      final activeRide = ref.read(rideRepositoryProvider).activeRide;
      if (activeRide == null) return;

      if (event is DriverAcceptedRideEvent && event.rideId == activeRide.id) {
        ref
            .read(rideRepositoryProvider.notifier)
            .applyAuthoritativeDriverAcceptance(event);
      } else if (event is RideRequestStatusEvent &&
          event.rideId == activeRide.id) {
        if (event.status == RideStatus.cancelled) {
          _timeoutTimer?.cancel();
          setState(() {
            _phase = DriverSearchPhase.noDriversAvailable;
            _errorDetail = event.message;
          });
        }
      } else if (event is RideCancelledEvent && event.rideId == activeRide.id) {
        ref
            .read(rideRepositoryProvider.notifier)
            .applyAuthoritativeCancellation(event);
      } else if (event is RideStateSyncEvent && event.ride?.id == activeRide.id) {
        ref
            .read(rideRepositoryProvider.notifier)
            .applyAuthoritativeRideSync(event.ride);
      }
    });

    _realtimeConnSub = realtime.connectionStates.listen((connState) {
      if (!mounted) return;
      final mode = ref.read(repositoryDataSourceModeProvider);
      if (mode != RepositoryDataSourceMode.api ||
          widget.onCheckAvailability != null) {
        return;
      }
      if (connState.isUnavailable ||
          connState.status == RealtimeConnectionStatus.error) {
        _timeoutTimer?.cancel();
        setState(() {
          _phase = DriverSearchPhase.error;
          _isOfflineError = connState.errorType == RealtimeErrorType.networkFailure;
          _errorDetail = connState.errorMessage;
        });
      }
    });
  }

  @override
  void dispose() {
    _timeoutTimer?.cancel();
    _realtimeEventSub?.cancel();
    _realtimeConnSub?.cancel();
    super.dispose();
  }

  bool _isAcceptedRide(RideModel? ride) {
    if (ride == null) return false;
    final hasDriver =
        (ride.driverId != null && ride.driverId!.isNotEmpty) ||
            (ride.driverName != null && ride.driverName!.isNotEmpty);
    return hasDriver &&
        (ride.status == RideStatus.driverAccepted ||
            ride.status == RideStatus.driverArriving ||
            ride.status == RideStatus.driverArrived ||
            ride.status == RideStatus.rideStarted);
  }

  void _startSearchSession() {
    _timeoutTimer?.cancel();
    _phase = DriverSearchPhase.searching;
    _isOfflineError = false;
    _errorDetail = null;

    _timeoutTimer = Timer(widget.searchTimeout, () {
      if (!mounted) return;
      final activeRide = ref.read(rideRepositoryProvider).activeRide;
      if (_isAcceptedRide(activeRide)) return;
      setState(() {
        _phase = DriverSearchPhase.timedOut;
      });
    });

    if (widget.onCheckAvailability != null) {
      Future.microtask(_runAvailabilityCheck);
    } else {
      final mode = ref.read(repositoryDataSourceModeProvider);
      if (mode == RepositoryDataSourceMode.api) {
        final realtimeState = ref.read(realtimeServiceProvider).currentState;
        if (realtimeState.isUnavailable) {
          _timeoutTimer?.cancel();
          _phase = DriverSearchPhase.error;
          _isOfflineError = false;
          _errorDetail = realtimeState.errorMessage;
        }
      }
    }
  }

  Future<void> _runAvailabilityCheck() async {
    final check = widget.onCheckAvailability;
    final activeRide = ref.read(rideRepositoryProvider).activeRide;
    if (check == null || activeRide == null || _isAcceptedRide(activeRide)) {
      return;
    }

    try {
      final outcome = await check(activeRide);
      if (!mounted) return;
      final latestRide = ref.read(rideRepositoryProvider).activeRide;
      if (_isAcceptedRide(latestRide)) return;

      switch (outcome) {
        case DriverSearchPollOutcome.searching:
          break;
        case DriverSearchPollOutcome.noDriversAvailable:
          _timeoutTimer?.cancel();
          setState(() {
            _phase = DriverSearchPhase.noDriversAvailable;
            _isOfflineError = false;
          });
          break;
        case DriverSearchPollOutcome.error:
          _timeoutTimer?.cancel();
          setState(() {
            _phase = DriverSearchPhase.error;
            _isOfflineError = false;
          });
          break;
        case DriverSearchPollOutcome.offline:
          _timeoutTimer?.cancel();
          setState(() {
            _phase = DriverSearchPhase.error;
            _isOfflineError = true;
          });
          break;
      }
    } catch (e) {
      if (!mounted) return;
      _timeoutTimer?.cancel();
      setState(() {
        _phase = DriverSearchPhase.error;
        _isOfflineError = false;
        _errorDetail = e.toString();
      });
    }
  }

  /// Retries searching using the exact existing activeRide without creating a duplicate request.
  void _retrySearch() {
    final activeRide = ref.read(rideRepositoryProvider).activeRide;
    if (_isAcceptedRide(activeRide)) {
      setState(() {
        _phase = DriverSearchPhase.driverAccepted;
      });
      return;
    }
    setState(() {
      _startSearchSession();
    });
  }

  void _onRealDriverAcceptance(RideModel ride) {
    _timeoutTimer?.cancel();
    if (mounted) {
      setState(() {
        _phase = DriverSearchPhase.driverAccepted;
        _isOfflineError = false;
        _errorDetail = null;
      });
    }

    if (_notifiedAcceptance) return;
    _notifiedAcceptance = true;

    try {
      final notifService = ref.read(localNotificationServiceProvider);
      final isMr = ref.read(stringsProvider).isMr;
      final driverName = ride.driverName ?? (isMr ? 'ऑटो चालक' : 'Auto Driver');
      final notif = NotificationModel(
        id: 'notif_acc_${ride.id}',
        type: NotificationType.rideAccepted,
        titleEn: 'Ride Accepted!',
        titleMr: 'राइड स्वीकारली!',
        bodyEn: '$driverName accepted your ride.',
        bodyMr: '$driverName यांनी तुमची राइड स्वीकारली.',
        rideId: ride.id,
        driverName: driverName,
        driverPhone: ride.driverPhone,
        autoNumber: ride.autoNumber,
        pickupAddress: ride.pickup.placeName,
        destinationAddress: ride.destination.placeName,
        fare: ride.finalFare ?? ride.suggestedFare,
        statusBadgeEn: 'Accepted',
        statusBadgeMr: 'स्वीकारले',
      );
      notifService.showNotificationForModel(
        notif,
        userRole: UserRole.customer,
        isMr: isMr,
        playSound: false,
      );
    } catch (_) {}
  }

  Future<void> _confirmCancel() async {
    final activeRide = ref.read(rideRepositoryProvider).activeRide;
    final selection = await showCancelRideDialog(
      context: context,
      ref: ref,
      ride: activeRide,
      fallbackRole: UserRole.customer,
    );
    if (selection != null && mounted) {
      _timeoutTimer?.cancel();
      GoRouter.maybeOf(context)?.go('/customer/home');
    }
  }

  void _navigateToLiveRide() {
    final router = GoRouter.maybeOf(context);
    if (router != null) {
      router.pushReplacement('/customer/active-ride');
    }
  }

  @override
  Widget build(BuildContext context) {
    ref.listen<RideRepositoryState>(rideRepositoryProvider, (prev, next) {
      final nextRide = next.activeRide;
      if (_isAcceptedRide(nextRide) && _phase != DriverSearchPhase.driverAccepted) {
        _onRealDriverAcceptance(nextRide!);
      }
    });

    final strings = ref.watch(stringsProvider);
    final isMr = strings.isMr;
    final isDark = context.isDarkMode;
    final activeRide = ref.watch(rideRepositoryProvider).activeRide;
    final effectivePhase = _isAcceptedRide(activeRide)
        ? DriverSearchPhase.driverAccepted
        : _phase;

    return ResponsiveContainer(
      child: SafeArea(
        child: LayoutBuilder(
          builder: (context, constraints) => SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 16),
            child: ConstrainedBox(
              constraints: BoxConstraints(
                minHeight: (constraints.maxHeight - 32).clamp(0.0, double.infinity),
              ),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  // Top Bar
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 4,
                        ),
                        decoration: BoxDecoration(
                          color: isDark
                              ? context.amberSurfaceAdaptive
                              : AppColors.primaryLight,
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: context.amberAccentAdaptive),
                        ),
                        child: Text(
                          activeRide?.id ?? 'RIDE',
                          style: TextStyle(
                            fontWeight: FontWeight.bold,
                            fontSize: 12,
                            color: isDark
                                ? BrandConfig.accentYellow
                                : BrandConfig.textPrimaryBlack,
                          ),
                        ),
                      ),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 4,
                        ),
                        decoration: BoxDecoration(
                          color: context.surfaceAdaptive,
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: context.borderAdaptive),
                        ),
                        child: Row(
                          children: [
                            Icon(
                              Icons.check_circle_outline,
                              size: 14,
                              color: context.successAdaptive,
                            ),
                            const SizedBox(width: 4),
                            Text(
                              isMr ? '०% कमिशन' : '0% Commission',
                              style: TextStyle(
                                fontSize: 11,
                                fontWeight: FontWeight.bold,
                                color: context.successAdaptive,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 20),

                  // Central Search State Content
                  _buildPhaseBody(
                    context: context,
                    strings: strings,
                    isMr: isMr,
                    isDark: isDark,
                    phase: effectivePhase,
                    activeRide: activeRide,
                  ),

                  const SizedBox(height: 20),

                  // Bottom Actions
                  Column(
                    children: [
                      if (widget.enableDevTools &&
                          kDebugMode &&
                          effectivePhase == DriverSearchPhase.searching)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 10),
                          child: Wrap(
                            spacing: 8,
                            runSpacing: 6,
                            alignment: WrapAlignment.center,
                            children: [
                              _buildDevStateChip(
                                context,
                                label: 'Dev: No Drivers',
                                onTap: () {
                                  _timeoutTimer?.cancel();
                                  setState(() => _phase =
                                      DriverSearchPhase.noDriversAvailable);
                                },
                              ),
                              _buildDevStateChip(
                                context,
                                label: 'Dev: Timeout',
                                onTap: () {
                                  _timeoutTimer?.cancel();
                                  setState(
                                      () => _phase = DriverSearchPhase.timedOut);
                                },
                              ),
                              _buildDevStateChip(
                                context,
                                label: 'Dev: Error',
                                onTap: () {
                                  _timeoutTimer?.cancel();
                                  setState(() {
                                    _phase = DriverSearchPhase.error;
                                    _isOfflineError = true;
                                  });
                                },
                              ),
                            ],
                          ),
                        ),
                      if (effectivePhase == DriverSearchPhase.driverAccepted) ...[
                        PrimaryButton(
                          text: strings.viewLiveRide,
                          icon: Icons.navigation_rounded,
                          onClick: _navigateToLiveRide,
                        ),
                        const SizedBox(height: 10),
                      ] else ...[
                        SizedBox(
                          width: double.infinity,
                          child: OutlinedButton(
                            style: OutlinedButton.styleFrom(
                              padding: const EdgeInsets.symmetric(vertical: 14),
                              side: const BorderSide(
                                color: AppColors.error,
                                width: 1.2,
                              ),
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(14),
                              ),
                            ),
                            onPressed: _confirmCancel,
                            child: Text(
                              strings.cancelRequest,
                              style: const TextStyle(
                                color: AppColors.error,
                                fontWeight: FontWeight.bold,
                                fontSize: 15,
                              ),
                            ),
                          ),
                        ),
                        const SizedBox(height: 10),
                      ],
                    ],
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildPhaseBody({
    required BuildContext context,
    required AppStrings strings,
    required bool isMr,
    required bool isDark,
    required DriverSearchPhase phase,
    required RideModel? activeRide,
  }) {
    switch (phase) {
      case DriverSearchPhase.searching:
        return Column(
          children: [
            FindingDriversRadar(
              size: 220,
              centerChild: Container(
                width: 100,
                height: 100,
                decoration: BoxDecoration(
                  color: BrandConfig.accentYellow,
                  shape: BoxShape.circle,
                  border: Border.all(
                    color: BrandConfig.textPrimaryBlack,
                    width: 2,
                  ),
                  boxShadow: [
                    BoxShadow(
                      color: Colors.black.withValues(alpha: 0.12),
                      blurRadius: 12,
                      offset: const Offset(0, 4),
                    ),
                  ],
                ),
                child: const Center(child: AutoRickshawIcon(size: 56)),
              ),
            ),
            const SizedBox(height: 24),
            Text(
              strings.searchingNearby,
              textAlign: TextAlign.center,
              style: TextStyle(
                fontSize: 19,
                fontWeight: FontWeight.w900,
                color: context.textPrimaryAdaptive,
              ),
            ),
            const SizedBox(height: 6),
            Text(
              strings.connectingDriver,
              textAlign: TextAlign.center,
              style: TextStyle(
                fontSize: 13,
                color: context.textSecondaryAdaptive,
              ),
            ),
            const SizedBox(height: 20),
            if (activeRide != null) _buildRouteSummaryCard(context, strings, activeRide),
          ],
        );

      case DriverSearchPhase.noDriversAvailable:
        return Column(
          children: [
            AppEmptyState(
              icon: Icons.electric_rickshaw_outlined,
              title: strings.noDriversTitle,
              subtitle: strings.noDriversSubtitle,
              actionLabel: strings.retrySearch,
              onAction: _retrySearch,
            ),
            if (activeRide != null) ...[
              const SizedBox(height: 8),
              _buildRouteSummaryCard(context, strings, activeRide),
            ],
          ],
        );

      case DriverSearchPhase.timedOut:
        return Column(
          children: [
            AppEmptyState(
              icon: Icons.timer_off_outlined,
              title: strings.searchTimeoutTitle,
              subtitle: strings.searchTimeoutSubtitle,
              actionLabel: strings.retrySearch,
              onAction: _retrySearch,
            ),
            if (activeRide != null) ...[
              const SizedBox(height: 8),
              _buildRouteSummaryCard(context, strings, activeRide),
            ],
          ],
        );

      case DriverSearchPhase.error:
        return Column(
          children: [
            AppErrorRetryState(
              isOffline: _isOfflineError,
              title: _isOfflineError
                  ? strings.searchOfflineTitle
                  : strings.searchFailureTitle,
              message: _errorDetail ??
                  (_isOfflineError
                      ? strings.searchOfflineMessage
                      : strings.searchFailureMessage),
              retryLabel: strings.retrySearch,
              onRetry: _retrySearch,
            ),
            if (activeRide != null) ...[
              const SizedBox(height: 8),
              _buildRouteSummaryCard(context, strings, activeRide),
            ],
          ],
        );

      case DriverSearchPhase.driverAccepted:
        final driverName =
            activeRide?.driverName ?? (isMr ? 'ऑटो चालक' : 'Auto Driver');
        final autoNo = activeRide?.autoNumber ?? '';
        return Column(
          children: [
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(20),
              decoration: BoxDecoration(
                color: isDark
                    ? context.amberSurfaceAdaptive
                    : const Color(0xFFFFF8E1),
                borderRadius: BorderRadius.circular(18),
                border: Border.all(
                  color: BrandConfig.accentYellow,
                  width: 1.5,
                ),
              ),
              child: Column(
                children: [
                  Container(
                    width: 64,
                    height: 64,
                    decoration: BoxDecoration(
                      color: context.successAdaptive.withValues(alpha: 0.16),
                      shape: BoxShape.circle,
                    ),
                    child: Icon(
                      Icons.check_circle_rounded,
                      size: 38,
                      color: context.successAdaptive,
                    ),
                  ),
                  const SizedBox(height: 12),
                  Text(
                    strings.driverAcceptedHeading,
                    textAlign: TextAlign.center,
                    style: TextStyle(
                      fontSize: 18,
                      fontWeight: FontWeight.w900,
                      color: context.textPrimaryAdaptive,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    strings.driverAcceptedSubtitle,
                    textAlign: TextAlign.center,
                    style: TextStyle(
                      fontSize: 12.5,
                      color: context.textSecondaryAdaptive,
                    ),
                  ),
                  const SizedBox(height: 14),
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.all(12),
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
                          child: Icon(
                            Icons.person,
                            color: BrandConfig.textPrimaryBlack,
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                driverName,
                                style: TextStyle(
                                  fontWeight: FontWeight.w800,
                                  fontSize: 14.5,
                                  color: context.textPrimaryAdaptive,
                                ),
                              ),
                              if (autoNo.isNotEmpty)
                                Text(
                                  autoNo,
                                  style: TextStyle(
                                    fontSize: 12,
                                    fontWeight: FontWeight.w600,
                                    color: context.textSecondaryAdaptive,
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
            const SizedBox(height: 16),
            if (activeRide != null) _buildRouteSummaryCard(context, strings, activeRide),
          ],
        );
    }
  }

  Widget _buildRouteSummaryCard(
    BuildContext context,
    AppStrings strings,
    RideModel activeRide,
  ) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: context.surfaceAdaptive,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: context.borderAdaptive),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withValues(alpha: context.isDarkMode ? 0.14 : 0.03),
            blurRadius: 8,
            offset: const Offset(0, 2),
          ),
        ],
      ),
      child: Column(
        children: [
          Row(
            children: [
              Icon(Icons.my_location, color: context.successAdaptive, size: 16),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  activeRide.pickup.placeName,
                  style: TextStyle(
                    fontWeight: FontWeight.bold,
                    fontSize: 13,
                    color: context.textPrimaryAdaptive,
                  ),
                  overflow: TextOverflow.ellipsis,
                ),
              ),
            ],
          ),
          const SizedBox(height: 6),
          Row(
            children: [
              const Icon(Icons.location_on, color: AppColors.error, size: 16),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  activeRide.destination.placeName,
                  style: TextStyle(
                    fontWeight: FontWeight.bold,
                    fontSize: 13,
                    color: context.textPrimaryAdaptive,
                  ),
                  overflow: TextOverflow.ellipsis,
                ),
              ),
            ],
          ),
          Divider(height: 16, color: context.borderAdaptive),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                strings.estimatedFare,
                style: TextStyle(
                  fontSize: 12,
                  color: context.textSecondaryAdaptive,
                ),
              ),
              Text(
                '₹${activeRide.suggestedFare.toStringAsFixed(0)}',
                style: TextStyle(
                  fontWeight: FontWeight.w900,
                  fontSize: 16,
                  color: context.textPrimaryAdaptive,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildDevStateChip(
    BuildContext context, {
    required String label,
    required VoidCallback onTap,
  }) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(8),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
        decoration: BoxDecoration(
          color: context.elevatedAdaptive,
          borderRadius: BorderRadius.circular(8),
          border: Border.all(color: context.borderAdaptive),
        ),
        child: Text(
          label,
          style: TextStyle(
            fontSize: 11,
            fontWeight: FontWeight.w600,
            color: context.textSecondaryAdaptive,
          ),
        ),
      ),
    );
  }
}
