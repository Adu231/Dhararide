import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../data/models/driver_model.dart';
import '../../data/repositories/driver_repository.dart';
import '../config/realtime_config.dart';
import '../realtime/realtime_events.dart';
import '../realtime/realtime_service.dart';

/// Represents the status and coordinates of an assigned driver for customer-side consumption.
class DriverLocationResult {
  final bool isAssigned;
  final bool hasCoordinates;
  final double? latitude;
  final double? longitude;
  final DateTime? lastUpdated;
  final bool isStale;
  final String? message;

  const DriverLocationResult({
    required this.isAssigned,
    required this.hasCoordinates,
    this.latitude,
    this.longitude,
    this.lastUpdated,
    this.isStale = false,
    this.message,
  });

  bool get isValid => isAssigned && hasCoordinates && latitude != null && longitude != null;
}

/// Customer-side service responsible for:
/// 1. Safely querying the assigned driver's location from the repository.
/// 2. Validating coordinate bounds without fabricating data.
/// 3. Constructing official, keyless Google Maps URLs for driver navigation, pickup navigation, and drop navigation.
/// 4. Opening URLs via external application (Google Maps) or browser fallback.
class CustomerDriverLocationService {
  final Ref _ref;

  CustomerDriverLocationService(this._ref);

  /// Retrieves the latest known location of the driver assigned to an active booking.
  DriverLocationResult getAssignedDriverLocation(String? driverId) {
    if (driverId == null || driverId.isEmpty) {
      return const DriverLocationResult(
        isAssigned: false,
        hasCoordinates: false,
        message: 'No driver is currently assigned to this booking.',
      );
    }

    final allDrivers = _ref.read(driverRepositoryProvider);
    final driver = allDrivers.cast<DriverModel?>().firstWhere(
          (d) => d?.id == driverId,
          orElse: () => null,
        );

    if (driver == null) {
      return const DriverLocationResult(
        isAssigned: true,
        hasCoordinates: false,
        message: 'Assigned driver record not found in system.',
      );
    }

    final lat = driver.currentLatitude;
    final lng = driver.currentLongitude;

    // Validate coordinates are present and within valid latitude/longitude ranges
    if (lat == null || lng == null || (lat == 0.0 && lng == 0.0) || lat < -90.0 || lat > 90.0 || lng < -180.0 || lng > 180.0) {
      return const DriverLocationResult(
        isAssigned: true,
        hasCoordinates: false,
        message: 'Driver location is not available yet. Waiting for driver GPS update.',
      );
    }

    // Check staleness (if last update was more than 15 minutes ago)
    bool isStale = false;
    if (driver.lastLocationUpdate != null) {
      final diff = DateTime.now().difference(driver.lastLocationUpdate!);
      if (diff.inMinutes > 15) {
        isStale = true;
      }
    }

    return DriverLocationResult(
      isAssigned: true,
      hasCoordinates: true,
      latitude: lat,
      longitude: lng,
      lastUpdated: driver.lastLocationUpdate,
      isStale: isStale,
      message: isStale ? 'Driver coordinates may be delayed.' : null,
    );
  }

  /// Builds a keyless Google Maps directions URL with driving travel mode.
  /// Example: https://www.google.com/maps/dir/?api=1&destination=18.1870,76.0415&travelmode=driving
  String buildGoogleMapsDirectionsUrl({required double latitude, required double longitude}) {
    return 'https://www.google.com/maps/dir/?api=1&destination=$latitude,$longitude&travelmode=driving';
  }

  /// Launches a Google Maps URL, falling back to browser if the Google Maps app is not installed.
  Future<bool> launchNavigationUrl(String urlString) async {
    final uri = Uri.parse(urlString);
    try {
      // First try launching directly in external application (e.g. Google Maps app)
      final launched = await launchUrl(
        uri,
        mode: LaunchMode.externalApplication,
      );
      if (launched) return true;

      // Fallback: try platform default / browser
      return await launchUrl(
        uri,
        mode: LaunchMode.platformDefault,
      );
    } catch (_) {
      // Final fallback
      try {
        return await launchUrl(
          uri,
          mode: LaunchMode.inAppBrowserView,
        );
      } catch (_) {
        return false;
      }
    }
  }

  /// Opens Google Maps pointing to the assigned driver's location.
  Future<bool> openDriverLocationInGoogleMaps(String? driverId) async {
    final location = getAssignedDriverLocation(driverId);
    if (!location.isValid) return false;
    final url = buildGoogleMapsDirectionsUrl(
      latitude: location.latitude!,
      longitude: location.longitude!,
    );
    return await launchNavigationUrl(url);
  }

  /// Opens Google Maps pointing to a destination or pickup location.
  Future<bool> openLocationInGoogleMaps({required double latitude, required double longitude}) async {
    final url = buildGoogleMapsDirectionsUrl(latitude: latitude, longitude: longitude);
    return await launchNavigationUrl(url);
  }
}

final customerDriverLocationServiceProvider = Provider<CustomerDriverLocationService>((ref) {
  return CustomerDriverLocationService(ref);
});

/// Reactive customer-side live driver tracking state backed by [RealtimeService].
@immutable
class DriverLiveTrackingState {
  final String? rideId;
  final String? driverId;
  final double? latitude;
  final double? longitude;
  final String? h3Index;
  final DateTime? lastUpdatedAt;
  final bool isStale;
  final RealtimeConnectionStatus connectionStatus;
  final String? statusMessage;

  const DriverLiveTrackingState({
    this.rideId,
    this.driverId,
    this.latitude,
    this.longitude,
    this.h3Index,
    this.lastUpdatedAt,
    this.isStale = false,
    this.connectionStatus = RealtimeConnectionStatus.disconnected,
    this.statusMessage,
  });

  bool get hasLocation =>
      RealtimeEventParser.isValidCoordinate(latitude, longitude);
  bool get isLocationUnavailable => !hasLocation;
  bool get isConnectionLost =>
      connectionStatus == RealtimeConnectionStatus.reconnecting ||
      connectionStatus == RealtimeConnectionStatus.error ||
      connectionStatus == RealtimeConnectionStatus.disconnected;

  DriverLiveTrackingState copyWith({
    String? rideId,
    bool clearRideId = false,
    String? driverId,
    bool clearDriverId = false,
    double? latitude,
    double? longitude,
    String? h3Index,
    bool clearLocation = false,
    DateTime? lastUpdatedAt,
    bool? isStale,
    RealtimeConnectionStatus? connectionStatus,
    String? statusMessage,
    bool clearStatusMessage = false,
  }) {
    return DriverLiveTrackingState(
      rideId: clearRideId ? null : (rideId ?? this.rideId),
      driverId: clearDriverId ? null : (driverId ?? this.driverId),
      latitude: clearLocation ? null : (latitude ?? this.latitude),
      longitude: clearLocation ? null : (longitude ?? this.longitude),
      h3Index: clearLocation ? null : (h3Index ?? this.h3Index),
      lastUpdatedAt:
          clearLocation ? null : (lastUpdatedAt ?? this.lastUpdatedAt),
      isStale: isStale ?? this.isStale,
      connectionStatus: connectionStatus ?? this.connectionStatus,
      statusMessage: clearStatusMessage
          ? null
          : (statusMessage ?? this.statusMessage),
    );
  }
}

/// Coordinates customer-side real-time driver coordinate ingestion, staleness
/// checks, connection-loss flagging, and post-reconnect ride state sync.
class CustomerLiveTrackingNotifier extends Notifier<DriverLiveTrackingState> {
  StreamSubscription<RealtimeConnectionState>? _connSub;
  StreamSubscription<RealtimeInboundEvent>? _eventSub;

  @override
  DriverLiveTrackingState build() {
    final realtime = ref.watch(realtimeServiceProvider);
    _connSub?.cancel();
    _eventSub?.cancel();

    _connSub = realtime.connectionStates.listen(_onConnectionStateChanged);
    _eventSub = realtime.events.listen(_onInboundEvent);

    ref.onDispose(() {
      _connSub?.cancel();
      _eventSub?.cancel();
    });

    return DriverLiveTrackingState(
      connectionStatus: realtime.currentState.status,
    );
  }

  /// Binds tracking scope to an assigned active ride without fabricating coordinates.
  void bindToRide({
    required String rideId,
    required String? driverId,
  }) {
    final sameRide = state.rideId == rideId && state.driverId == driverId;
    if (sameRide) return;

    state = DriverLiveTrackingState(
      rideId: rideId,
      driverId: driverId,
      connectionStatus: ref.read(realtimeServiceProvider).currentState.status,
    );
  }

  /// Clears active live tracking state when a ride ends or is cancelled.
  void clearTracking() {
    state = DriverLiveTrackingState(
      connectionStatus: ref.read(realtimeServiceProvider).currentState.status,
    );
  }

  /// Evaluates staleness of the last known driver GPS update using configured threshold.
  void evaluateStaleness({DateTime? now}) {
    final lastAt = state.lastUpdatedAt;
    if (lastAt == null) return;

    final threshold =
        ref.read(realtimeConfigProvider).customerTrackingStaleThreshold;
    final age = (now ?? DateTime.now().toUtc()).difference(lastAt.toUtc());
    final stale = age > threshold;
    if (stale != state.isStale) {
      state = state.copyWith(
        isStale: stale,
        statusMessage: stale ? 'Driver location updates may be delayed.' : null,
        clearStatusMessage: !stale,
      );
    }
  }

  /// Applies an explicit incoming [CustomerDriverLocationEvent] (after validation).
  void applyDriverLocationEvent(
    CustomerDriverLocationEvent event, {
    DateTime? now,
  }) {
    if (state.rideId != null && state.rideId != event.rideId) return;
    if (state.driverId != null && state.driverId != event.driverId) return;
    if (!RealtimeEventParser.isValidCoordinate(
      event.latitude,
      event.longitude,
    )) {
      return;
    }

    final threshold =
        ref.read(realtimeConfigProvider).customerTrackingStaleThreshold;
    final refNow = (now ?? DateTime.now()).toUtc();
    final isStale = refNow.difference(event.timestamp.toUtc()) > threshold;

    ref.read(driverRepositoryProvider.notifier).updateDriverLocation(
          event.driverId,
          event.latitude,
          event.longitude,
        );

    state = state.copyWith(
      rideId: event.rideId,
      driverId: event.driverId,
      latitude: event.latitude,
      longitude: event.longitude,
      h3Index: event.h3Index,
      lastUpdatedAt: event.timestamp.toUtc(),
      isStale: isStale,
      statusMessage: isStale ? 'Driver location updates may be delayed.' : null,
      clearStatusMessage: !isStale,
    );
  }

  void _onConnectionStateChanged(RealtimeConnectionState connState) {
    final prevStatus = state.connectionStatus;
    state = state.copyWith(connectionStatus: connState.status);

    // Sync ride & driver state automatically upon recovery from a disconnect.
    final recovered = connState.isConnected &&
        (prevStatus == RealtimeConnectionStatus.reconnecting ||
            prevStatus == RealtimeConnectionStatus.error ||
            prevStatus == RealtimeConnectionStatus.disconnected);
    if (recovered && state.rideId != null) {
      ref.read(realtimeServiceProvider).requestRideStateSync(rideId: state.rideId);
    }
  }

  void _onInboundEvent(RealtimeInboundEvent event) {
    if (event is CustomerDriverLocationEvent) {
      applyDriverLocationEvent(event);
    } else if (event is RideStateSyncEvent && event.driverLocation != null) {
      applyDriverLocationEvent(event.driverLocation!);
    }
  }
}

final customerLiveTrackingProvider =
    NotifierProvider<CustomerLiveTrackingNotifier, DriverLiveTrackingState>(
  CustomerLiveTrackingNotifier.new,
);
