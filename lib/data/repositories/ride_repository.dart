import 'dart:math' as math;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/config/realtime_config.dart';
import '../../core/network/api_client.dart';
import '../../core/network/auth_token_refresher.dart';
import '../../core/realtime/realtime_events.dart';
import '../../core/realtime/realtime_service.dart';
import '../../core/services/ride_lifecycle_rules.dart';
import '../session/session_manager.dart';
import '../models/enums.dart';
import '../models/location_model.dart';
import '../models/ride_model.dart';
import '../models/ride_rating_model.dart';
import '../models/user_model.dart';
import '../models/driver_model.dart';
import '../demo/demo_data.dart';
import 'api_repository_support.dart';

class RideRepositoryState {
  final List<RideModel> rides;
  final RideModel? activeRide;
  final List<RideRatingModel> ratings;
  final bool isLoading;
  final String? errorMessage;
  final bool isOffline;

  const RideRepositoryState({
    required this.rides,
    this.activeRide,
    this.ratings = const [],
    this.isLoading = false,
    this.errorMessage,
    this.isOffline = false,
  });

  RideRepositoryState copyWith({
    List<RideModel>? rides,
    RideModel? activeRide,
    bool clearActiveRide = false,
    List<RideRatingModel>? ratings,
    bool? isLoading,
    String? errorMessage,
    bool clearError = false,
    bool? isOffline,
  }) {
    return RideRepositoryState(
      rides: rides ?? this.rides,
      activeRide: clearActiveRide ? null : (activeRide ?? this.activeRide),
      ratings: ratings ?? this.ratings,
      isLoading: isLoading ?? this.isLoading,
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
      isOffline: isOffline ?? this.isOffline,
    );
  }
}

class RideRepositoryNotifier extends Notifier<RideRepositoryState> {
  int _rideSeq = 0;

  @override
  RideRepositoryState build() {
    final mode = ref.watch(repositoryDataSourceModeProvider);
    ref.listen<UserModel?>(currentUserProvider, (prev, next) {
      final loggedOut = prev != null && next == null;
      final switchedUser =
          prev != null && next != null && prev.id != next.id;
      if (loggedOut || switchedUser) {
        clearSessionRidesOnLogout(clearRideList: mode == RepositoryDataSourceMode.api);
      }
    });

    if (mode == RepositoryDataSourceMode.api) {
      return const RideRepositoryState(rides: [], activeRide: null);
    }
    return RideRepositoryState(rides: DemoData.initialRides, activeRide: null);
  }

  /// Clears active ride state cleanly on logout or account switching so another
  /// user cannot view a prior user's session ride.
  void clearSessionRidesOnLogout({bool clearRideList = false}) {
    state = state.copyWith(
      clearActiveRide: true,
      rides: clearRideList ? const [] : null,
      ratings: clearRideList ? const [] : null,
      clearError: true,
      isOffline: false,
    );
  }

  bool get _isMockMode =>
      ref.read(repositoryDataSourceModeProvider) == RepositoryDataSourceMode.mock;

  /// Returns only the rides booked by the specified customer.
  List<RideModel> getRidesForCustomer(String customerId) {
    if (customerId.isEmpty) return [];
    return state.rides.where((r) => r.customerId == customerId).toList();
  }

  /// Returns only the rides assigned to the specified driver.
  List<RideModel> getRidesForDriver(String driverId) {
    if (driverId.isEmpty) return [];
    return state.rides.where((r) => r.driverId == driverId).toList();
  }

  /// Sets the given [ride] as the active ride in state.
  void selectActiveRide(RideModel ride) {
    state = state.copyWith(activeRide: ride);
  }

  /// Returns active ride for customer if they own it, falling back to any
  /// ongoing ride in [state.rides] for that customer.
  RideModel? getActiveRideForCustomer(String customerId) {
    final active = state.activeRide;
    if (active != null && active.customerId == customerId) {
      return active;
    }
    if (customerId.isEmpty) return null;
    for (final r in state.rides) {
      if (r.customerId == customerId &&
          r.status != RideStatus.rideCompleted &&
          r.status != RideStatus.cancelled) {
        return r;
      }
    }
    return null;
  }

  /// Returns active ride for driver if assigned to them, falling back to any
  /// ongoing ride in [state.rides] for that driver.
  RideModel? getActiveRideForDriver(String driverId) {
    final active = state.activeRide;
    if (active != null && active.driverId == driverId) {
      return active;
    }
    if (driverId.isEmpty) return null;
    for (final r in state.rides) {
      if (r.driverId == driverId &&
          r.status != RideStatus.rideCompleted &&
          r.status != RideStatus.cancelled) {
        return r;
      }
    }
    return null;
  }

  /// Returns available searching ride requests for drivers in Dharashiv.
  List<RideModel> getIncomingRequestsForDriver() {
    final active = state.activeRide;
    if (active != null && active.status == RideStatus.searching) {
      return [active];
    }
    return state.rides.where((r) => r.status == RideStatus.searching).toList();
  }

  /// Computes earnings breakdown for the authenticated driver based on their actual completed trips.
  Map<String, dynamic> calculateDriverEarnings(String driverId) {
    final driverCompletedRides = state.rides.where(
      (r) => r.driverId == driverId && r.status == RideStatus.rideCompleted,
    ).toList();

    double totalEarnings = 0.0;
    double todayEarnings = 0.0;
    int todayRidesCount = 0;
    double cashEarnings = 0.0;
    double upiEarnings = 0.0;

    for (final r in driverCompletedRides) {
      final fare = r.finalFare ?? r.suggestedFare;
      totalEarnings += fare;
      if (r.createdAt.toLowerCase().contains('today') ||
          (r.completedAt != null && r.completedAt!.toLowerCase().contains('today'))) {
        todayEarnings += fare;
        todayRidesCount++;
      }
      if (r.paymentMethod == PaymentMethod.cash) {
        cashEarnings += fare;
      } else {
        upiEarnings += fare;
      }
    }

    // Include fallback baseline ONLY in mock/demo mode when no seed rides exist for drv_01
    if (_isMockMode && totalEarnings == 0.0 && driverId == 'drv_01') {
      totalEarnings = 50.0; // RIDE-9021 (20) + RIDE-9018 (30)
      todayEarnings = 20.0;
      todayRidesCount = 1;
    }

    return {
      'totalEarnings': totalEarnings,
      'todayEarnings': todayEarnings,
      'todayRidesCount': todayRidesCount,
      'totalRidesCount': driverCompletedRides.length,
      'cashEarnings': cashEarnings,
      'upiEarnings': upiEarnings,
      'commissionPaid': 0.0, // 0% platform fee
    };
  }

  RideModel createRideRequest({
    required UserModel customer,
    required LocationPointModel pickup,
    required LocationPointModel destination,
    double suggestedFare = 20.0,
    PaymentMethod paymentMethod = PaymentMethod.cash,
    int passengerCount = 1,
  }) {
    final existingActive = getActiveRideForCustomer(customer.id);
    if (existingActive != null &&
        existingActive.status != RideStatus.rideCompleted &&
        existingActive.status != RideStatus.cancelled) {
      state = state.copyWith(activeRide: existingActive);
      return existingActive;
    }

    _rideSeq++;
    final newId = 'RIDE-${(DateTime.now().millisecondsSinceEpoch + _rideSeq) % 10000}';
    final newRide = RideModel(
      id: newId,
      customerId: customer.id,
      customerName: customer.name,
      customerPhone: customer.phone,
      pickup: pickup,
      destination: destination,
      suggestedFare: suggestedFare,
      finalFare: suggestedFare,
      status: RideStatus.searching,
      paymentMethod: paymentMethod,
      paymentStatus: PaymentStatus.pending,
      passengerCount: passengerCount,
      createdAt: 'Just now',
    );

    state = state.copyWith(
      rides: [newRide, ...state.rides],
      activeRide: newRide,
    );
    return newRide;
  }

  /// Enforces atomic single-driver acceptance from `searching -> driverAccepted`
  /// for approved, non-suspended drivers only.
  bool driverAcceptRide(String rideId, DriverModel driver) {
    final target = getRideById(rideId);
    if (target == null) return false;
    if (driver.verificationStatus != DriverVerificationStatus.approved ||
        driver.isSuspended) {
      return false;
    }
    if (!RideLifecycleRules.isValidTransition(
          target.status,
          RideStatus.driverAccepted,
        ) ||
        (target.driverId != null && target.driverId!.isNotEmpty)) {
      return false;
    }

    final updated = target.copyWith(
      driverId: driver.id,
      driverName: driver.name,
      driverPhone: driver.phone,
      autoNumber: driver.autoNumber,
      driverRating: driver.rating,
      driverUpiId: driver.upiId,
      status: RideStatus.driverAccepted,
      acceptedAt: DateTime.now().toUtc().toIso8601String(),
    );
    _updateRide(updated);
    return true;
  }

  String _generateFourDigitCode() {
    final rng = math.Random.secure();
    return (1000 + rng.nextInt(9000)).toString();
  }

  /// Verifies the 2-minute pickup code before a ride may transition to `rideStarted`.
  ArrivalCodeVerificationStatus verifyArrivalCode(
    String rideId,
    String rawCode, {
    String? driverId,
    DateTime? now,
  }) {
    final target = getRideById(rideId);
    if (target == null || target.status != RideStatus.driverArrived) {
      return ArrivalCodeVerificationStatus.invalidState;
    }
    if (driverId != null &&
        target.driverId != null &&
        target.driverId != driverId) {
      return ArrivalCodeVerificationStatus.wrongDriver;
    }

    final expectedCode = target.arrivalVerificationCode?.trim() ?? '';
    if (expectedCode.isEmpty) {
      return ArrivalCodeVerificationStatus.missingCode;
    }

    final expiresAtStr = target.arrivalCodeExpiresAt;
    if (expiresAtStr != null && expiresAtStr.isNotEmpty) {
      final expiresAt = DateTime.tryParse(expiresAtStr)?.toUtc();
      final refNow = (now ?? DateTime.now()).toUtc();
      if (expiresAt != null && refNow.isAfter(expiresAt)) {
        return ArrivalCodeVerificationStatus.expired;
      }
    }

    if (rawCode.trim() != expectedCode) {
      return ArrivalCodeVerificationStatus.invalidCode;
    }

    _updateRide(target.copyWith(arrivalCodeVerified: true));
    return ArrivalCodeVerificationStatus.verified;
  }

  /// Regenerates a 2-minute pickup verification code in local mock mode only.
  bool refreshMockArrivalCode(String rideId, {DateTime? now}) {
    if (!_isMockMode) return false;
    final target = getRideById(rideId);
    if (target == null || target.status != RideStatus.driverArrived) {
      return false;
    }
    final refNow = (now ?? DateTime.now()).toUtc();
    _updateRide(
      target.copyWith(
        arrivalVerificationCode: _generateFourDigitCode(),
        arrivalCodeExpiresAt: refNow
            .add(RideLifecycleRules.arrivalVerificationWindow)
            .toIso8601String(),
        arrivalCodeVerified: false,
      ),
    );
    return true;
  }

  /// Advances ride status while enforcing the finalized lifecycle state graph,
  /// driver ownership, and 2-minute arrival code verification prior to start.
  bool updateRideStatus(RideStatus status, {String? driverId}) {
    final active = state.activeRide;
    if (active == null) return false;

    if (driverId != null &&
        active.driverId != null &&
        active.driverId != driverId) {
      return false; // Unauthorized: not the assigned driver
    }

    if (!RideLifecycleRules.isValidTransition(active.status, status)) {
      return false;
    }

    // 2-minute arrival verification code must be verified before starting the trip.
    if (status == RideStatus.rideStarted && !active.arrivalCodeVerified) {
      return false;
    }

    var nextCode = active.arrivalVerificationCode;
    var nextCodeExpiry = active.arrivalCodeExpiresAt;
    var nextVerified = active.arrivalCodeVerified;

    if (status == RideStatus.driverArrived &&
        _isMockMode &&
        (nextCode == null || nextCode.isEmpty)) {
      nextCode = _generateFourDigitCode();
      nextCodeExpiry = DateTime.now()
          .toUtc()
          .add(RideLifecycleRules.arrivalVerificationWindow)
          .toIso8601String();
      nextVerified = false;
    }

    final updated = active.copyWith(
      status: status,
      arrivalVerificationCode: nextCode,
      arrivalCodeExpiresAt: nextCodeExpiry,
      arrivalCodeVerified: nextVerified,
      completedAt: status == RideStatus.rideCompleted
          ? DateTime.now().toUtc().toIso8601String()
          : active.completedAt,
    );
    _updateRide(updated);
    return true;
  }

  /// Client-side payment intent update.
  ///
  /// Customer/Driver clients may mark payment as `markedPaid` only after ride
  /// assignment/completion, and CANNOT independently confirm payment (`confirmed`);
  /// payment confirmation must come from [applyAuthoritativePaymentConfirmation].
  bool updatePayment(
    PaymentMethod method,
    PaymentStatus status,
    double? finalFare, {
    String? transactionId,
  }) {
    final active = state.activeRide;
    if (active == null) return false;
    if (active.status == RideStatus.searching ||
        active.status == RideStatus.cancelled) {
      return false;
    }
    if (active.paymentStatus == PaymentStatus.confirmed) {
      return false; // Prevent duplicate mutation once backend-confirmed
    }

    final safeClientStatus = status == PaymentStatus.confirmed
        ? PaymentStatus.markedPaid
        : status;

    final updated = active.copyWith(
      paymentMethod: method,
      paymentStatus: safeClientStatus,
      finalFare: finalFare ?? active.finalFare,
      transactionId: transactionId ?? active.transactionId,
    );
    _updateRide(updated);
    return true;
  }

  /// Applies backend-authoritative payment confirmation (`confirmed`, etc.).
  bool applyAuthoritativePaymentConfirmation({
    required String rideId,
    required PaymentMethod method,
    required PaymentStatus status,
    double? finalFare,
    String? transactionId,
  }) {
    final target = getRideById(rideId);
    if (target == null || target.status == RideStatus.cancelled) return false;
    if (target.paymentStatus == PaymentStatus.confirmed &&
        status == PaymentStatus.confirmed) {
      return false; // Idempotent guard against duplicate confirmation
    }

    _updateRide(
      target.copyWith(
        paymentMethod: method,
        paymentStatus: status,
        finalFare: finalFare ?? target.finalFare,
        transactionId: transactionId ?? target.transactionId,
      ),
    );
    return true;
  }

  bool completeActiveRide({String? driverId}) {
    return updateRideStatus(RideStatus.rideCompleted, driverId: driverId);
  }

  bool cancelActiveRide(
    String reason, {
    String? userId,
    UserRole? role,
    String? userName,
    String? userPhone,
    String? reasonCode,
    String? note,
  }) {
    final active = state.activeRide;
    if (active == null) return false;

    // Enforce pre-start cancellation rules and block terminal/started rides.
    if (!RideLifecycleRules.canCancelStatus(active.status)) {
      return false;
    }

    // Cancellation reason is mandatory.
    final trimmedReason = reason.trim();
    if (trimmedReason.isEmpty) return false;

    // Role & ownership verification.
    if (role == UserRole.customer &&
        userId != null &&
        active.customerId != userId) {
      return false; // Unauthorized: cannot cancel another customer's ride
    }
    if (role == UserRole.driver &&
        userId != null &&
        active.driverId != null &&
        active.driverId != userId) {
      return false; // Unauthorized: cannot cancel another driver's ride
    }

    final trimmedNote = note?.trim();
    final effectiveNote =
        (trimmedNote == null || trimmedNote.isEmpty) ? null : trimmedNote;
    final displayReason = effectiveNote != null
        ? '$trimmedReason ($effectiveNote)'
        : trimmedReason;

    final updated = active.copyWith(
      status: RideStatus.cancelled,
      previousStatusBeforeCancel: active.status,
      cancelReason: displayReason,
      cancellationReasonCode: reasonCode,
      cancellationReason: trimmedReason,
      cancellationNote: effectiveNote,
      cancelledByUserId: userId,
      cancelledByRole: role,
      cancelledByName: userName,
      cancelledByPhone: userPhone,
      cancelledAt: DateTime.now().toIso8601String(),
    );
    _updateRide(updated);
    return true;
  }

  RideModel? getRideById(String rideId) {
    if (state.activeRide?.id == rideId) return state.activeRide;
    for (final r in state.rides) {
      if (r.id == rideId) return r;
    }
    return null;
  }

  RideRatingModel? getRatingForRide(String rideId) {
    for (final rating in state.ratings) {
      if (rating.rideId == rideId) return rating;
    }
    return null;
  }

  void markRatingPromptDismissed(String rideId) {
    final target = getRideById(rideId);
    if (target == null || target.ratingPromptDismissed) return;
    final updated = target.copyWith(ratingPromptDismissed: true);
    final updatedList =
        state.rides.map((r) => r.id == rideId ? updated : r).toList();
    state = state.copyWith(
      rides: updatedList,
      activeRide: state.activeRide?.id == rideId ? updated : state.activeRide,
    );
  }

  RideRatingModel? submitRating(
    String rideId,
    int stars,
    String? comment, {
    String? customerId,
  }) {
    if (stars < 1 || stars > 5) return null;

    final target = getRideById(rideId);
    if (target == null) return null;

    // Only completed rides can be rated.
    if (target.status != RideStatus.rideCompleted) return null;

    // Prevent duplicate rating submissions or silent overwrites.
    if (target.ratingGiven != null) return null;

    // Only the ride's own customer can rate it.
    if (customerId != null && target.customerId != customerId) return null;

    final trimmedComment = comment?.trim();
    final effectiveComment =
        (trimmedComment == null || trimmedComment.isEmpty)
            ? null
            : trimmedComment;

    final nowIso = DateTime.now().toIso8601String();
    final ratingId =
        'RAT-$rideId-${DateTime.now().millisecondsSinceEpoch % 10000}';

    final ratingRecord = RideRatingModel(
      ratingId: ratingId,
      rideId: rideId,
      customerId: target.customerId,
      driverId: target.driverId ?? '',
      ratingValue: stars,
      reviewText: effectiveComment,
      ratingCreatedAt: nowIso,
    );

    final updatedList = state.rides.map((r) {
      if (r.id == rideId) {
        return r.copyWith(
          ratingId: ratingId,
          ratingGiven: stars,
          ratingComment: effectiveComment,
          ratingCreatedAt: nowIso,
          ratingPromptDismissed: true,
        );
      }
      return r;
    }).toList();

    state = state.copyWith(
      rides: updatedList,
      ratings: [ratingRecord, ...state.ratings],
      clearActiveRide: state.activeRide?.id == rideId,
    );
    return ratingRecord;
  }

  void clearActiveRide() {
    state = state.copyWith(clearActiveRide: true);
  }

  void setLoading(bool loading) {
    state = state.copyWith(
      isLoading: loading,
      clearError: loading,
      isOffline: loading ? false : state.isOffline,
    );
  }

  void setLoadError(String message, {bool isOffline = false}) {
    state = state.copyWith(
      isLoading: false,
      errorMessage: message,
      isOffline: isOffline,
    );
  }

  void clearError() {
    state = state.copyWith(clearError: true, isOffline: false);
  }

  /// Refreshes ride history & earnings. Uses local mock state in mock mode, or
  /// delegates to [fetchRidesRemote] in API mode (failing explicitly when unconfigured).
  Future<void> fetchRides() async {
    if (_isMockMode) {
      state = state.copyWith(isLoading: true, clearError: true, isOffline: false);
      state = state.copyWith(isLoading: false, clearError: true, isOffline: false);
      return;
    }
    try {
      await fetchRidesRemote();
    } catch (_) {
      // Mapped error & offline flags are already recorded in state by fetchRidesRemote.
    }
  }

  /// Fetches authenticated rides via the centralized [ApiClient] once the backend
  /// endpoint contract is configured; fails explicitly with [ApiErrorType.backendNotConfigured]
  /// rather than returning mock rides.
  Future<List<RideModel>> fetchRidesRemote({
    String? endpointPath,
    ApiCancelToken? cancelToken,
    bool isMarathi = false,
  }) async {
    state = state.copyWith(isLoading: true, clearError: true, isOffline: false);
    final apiClient = ref.read(apiClientProvider);
    try {
      final fetched = await executeApiContractCall<List<RideModel>>(
        apiClient: apiClient,
        endpointPath: endpointPath,
        call: (path) async {
          final response = await apiClient.get<List<RideModel>>(
            path,
            authPolicy: ApiAuthPolicy.authenticated,
            cancelToken: cancelToken,
            decoder: (json) => decodeJsonModelList(json, RideModel.fromJson),
          );
          return response.data ?? const [];
        },
      );
      state = state.copyWith(
        rides: fetched,
        isLoading: false,
        clearError: true,
        isOffline: false,
      );
      return fetched;
    } catch (error) {
      final mapped = mapApiErrorToRepositoryState(error, isMarathi: isMarathi);
      state = state.copyWith(
        isLoading: false,
        errorMessage: mapped.message,
        isOffline: mapped.isOffline,
      );
      rethrow;
    }
  }

  void _updateRide(RideModel updated) {
    final existingIndex = state.rides.indexWhere((r) => r.id == updated.id);
    final updatedList = existingIndex >= 0
        ? state.rides.map((r) => r.id == updated.id ? updated : r).toList()
        : [updated, ...state.rides];
    state = state.copyWith(
      rides: updatedList,
      activeRide: (state.activeRide == null || state.activeRide?.id == updated.id)
          ? updated
          : state.activeRide,
    );
  }

  /// Applies an authoritative backend-confirmed [DriverAcceptedRideEvent].
  ///
  /// Enforces atomic first-acceptance semantics: ignores stale acceptance events
  /// if the ride is already assigned to another driver or in a terminal state.
  bool applyAuthoritativeDriverAcceptance(DriverAcceptedRideEvent event) {
    final target = getRideById(event.rideId);
    if (target == null) return false;
    if (!RideLifecycleRules.isValidTransition(
          target.status,
          RideStatus.driverAccepted,
        ) ||
        (target.driverId != null &&
            target.driverId!.isNotEmpty &&
            target.driverId != event.driverId)) {
      return false;
    }

    final updated = target.copyWith(
      driverId: event.driverId,
      driverName: event.driverName,
      driverPhone: event.driverPhone,
      autoNumber: event.autoNumber,
      driverRating: event.driverRating,
      driverUpiId: event.driverUpiId ?? target.driverUpiId,
      status: RideStatus.driverAccepted,
      acceptedAt: event.acceptedAt.toUtc().toIso8601String(),
    );
    _updateRide(updated);
    return true;
  }

  /// Applies a backend-confirmed ride status event (`driverArriving`,
  /// `driverArrived`, `rideStarted`, `rideCompleted`) after verifying driver ID.
  bool applyAuthoritativeLifecycleEvent({
    required String rideId,
    required String driverId,
    required RideStatus nextStatus,
    double? finalFare,
    PaymentStatus? paymentStatus,
    DateTime? eventTimestamp,
  }) {
    final target = getRideById(rideId);
    if (target == null) return false;
    if (!RideLifecycleRules.isValidTransition(target.status, nextStatus)) {
      return false;
    }
    if (target.driverId != null && target.driverId != driverId) {
      return false;
    }

    final updated = target.copyWith(
      status: nextStatus,
      finalFare: finalFare ?? target.finalFare,
      paymentStatus: paymentStatus ?? target.paymentStatus,
      completedAt: nextStatus == RideStatus.rideCompleted
          ? (eventTimestamp ?? DateTime.now().toUtc()).toUtc().toIso8601String()
          : target.completedAt,
    );
    _updateRide(updated);
    return true;
  }

  /// Applies a backend-authoritative cancellation event without double-cancelling.
  bool applyAuthoritativeCancellation(RideCancelledEvent event) {
    final target = getRideById(event.rideId);
    if (target == null) return false;
    if (!RideLifecycleRules.canCancelStatus(target.status)) {
      return false;
    }

    final updated = target.copyWith(
      status: RideStatus.cancelled,
      previousStatusBeforeCancel: target.status,
      cancelReason: event.note != null && event.note!.isNotEmpty
          ? '${event.reason} (${event.note})'
          : event.reason,
      cancellationReasonCode: event.reasonCode,
      cancellationReason: event.reason,
      cancellationNote: event.note,
      cancelledByUserId: event.cancelledByUserId,
      cancelledByRole: event.cancelledByRole,
      cancelledAt: event.cancelledAt.toUtc().toIso8601String(),
    );
    _updateRide(updated);
    return true;
  }

  /// Applies an authoritative ride snapshot received after real-time reconnect.
  bool applyAuthoritativeRideSync(RideModel? syncedRide) {
    if (syncedRide == null) return false;
    final existing = getRideById(syncedRide.id);
    if (existing != null &&
        (existing.status == RideStatus.rideCompleted ||
            existing.status == RideStatus.cancelled) &&
        syncedRide.status != existing.status) {
      // Never let a stale sync regress a terminal local ride state.
      return false;
    }
    _updateRide(syncedRide);
    return true;
  }

  /// Sends a driver ride acceptance request via [RealtimeService.emitWithAck] and
  /// waits for atomic backend confirmation before updating ride state.
  ///
  /// In [RepositoryDataSourceMode.api] without configured contracts, fails
  /// explicitly rather than assuming acceptance locally.
  Future<bool> requestDriverAcceptRideRemote(
    String rideId,
    DriverModel driver,
  ) async {
    final realtime = ref.read(realtimeServiceProvider);
    final contract = ref.read(realtimeEventContractProvider);
    final ack = await realtime.emitWithAck(
      contract.driverAcceptRideCommandEvent,
      {
        'rideId': rideId,
        'driverId': driver.id,
        'requestedAt': DateTime.now().toUtc().toIso8601String(),
      },
    );

    final accepted = ack['accepted'] == true || ack['confirmed'] == true;
    if (!accepted) {
      return false;
    }

    final target = getRideById(rideId);
    if (target == null) return false;
    if (!RideLifecycleRules.isValidTransition(
      target.status,
      RideStatus.driverAccepted,
    )) {
      return false;
    }
    final updated = target.copyWith(
      driverId: driver.id,
      driverName: driver.name,
      driverPhone: driver.phone,
      autoNumber: driver.autoNumber,
      driverRating: driver.rating,
      driverUpiId: driver.upiId,
      status: RideStatus.driverAccepted,
      acceptedAt: DateTime.now().toUtc().toIso8601String(),
    );
    _updateRide(updated);
    return true;
  }

  /// Active ride history within the 30-day retention window.
  List<RideModel> getActiveHistoryRides({String? userId, UserRole? role, DateTime? now}) {
    return _filterByHistoryWindow(
      userId: userId,
      role: role,
      now: now,
      activeWindow: true,
    );
  }

  /// Archived ride history within days 31–90 total retention.
  List<RideModel> getArchivedHistoryRides({String? userId, UserRole? role, DateTime? now}) {
    return _filterByHistoryWindow(
      userId: userId,
      role: role,
      now: now,
      activeWindow: false,
    );
  }

  List<RideModel> _filterByHistoryWindow({
    String? userId,
    UserRole? role,
    DateTime? now,
    required bool activeWindow,
  }) {
    final refNow = (now ?? DateTime.now()).toUtc();
    return state.rides.where((r) {
      if (userId != null && userId.isNotEmpty) {
        final owns = role == UserRole.driver
            ? r.driverId == userId
            : r.customerId == userId;
        if (!owns) return false;
      }
      final parsedCreated = DateTime.tryParse(r.createdAt);
      if (parsedCreated == null) {
        // Relative seed/session strings ("Just now", "Today", "Yesterday") belong in active 30-day history.
        return activeWindow;
      }
      return activeWindow
          ? RideLifecycleRules.isWithinActiveHistoryWindow(parsedCreated, now: refNow)
          : RideLifecycleRules.isWithinArchivedHistoryWindow(parsedCreated, now: refNow);
    }).toList();
  }

  /// Evaluates repeated/post-arrival cancellations by [userId] for Admin alert generation.
  SuspiciousCancellationAssessment assessSuspiciousCancellations({
    required String userId,
    required UserRole role,
  }) {
    return RideLifecycleRules.assessCancellations(
      rides: state.rides,
      userId: userId,
      role: role,
    );
  }
}

final rideRepositoryProvider = NotifierProvider<RideRepositoryNotifier, RideRepositoryState>(RideRepositoryNotifier.new);
