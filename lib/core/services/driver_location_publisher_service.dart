import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';
import 'package:latlong2/latlong.dart';

import '../../data/models/enums.dart';
import '../../data/repositories/api_repository_support.dart';
import '../../data/repositories/driver_repository.dart';
import '../config/realtime_config.dart';
import '../realtime/realtime_events.dart';
import '../realtime/realtime_service.dart';

/// Lifecycle states for foreground driver GPS tracking and real-time publishing.
enum DriverLocationTrackingStatus {
  idle,
  requestingPermission,
  permissionDenied,
  permissionPermanentlyDenied,
  gpsDisabled,
  active,
  stopped,
  error,
}

/// Platform-agnostic coordinate fix for deterministic unit testing and Geolocator wrapping.
@immutable
class DriverPositionFix {
  final double latitude;
  final double longitude;
  final double? heading;
  final double? speedMps;
  final double? accuracyMeters;
  final DateTime timestamp;

  const DriverPositionFix({
    required this.latitude,
    required this.longitude,
    this.heading,
    this.speedMps,
    this.accuracyMeters,
    required this.timestamp,
  });
}

/// Platform adapter abstracting `geolocator` hardware & permission checks.
abstract class DriverLocationPlatformAdapter {
  Future<bool> isLocationServiceEnabled();
  Future<LocationPermission> checkPermission();
  Future<LocationPermission> requestPermission();
  Future<DriverPositionFix?> getCurrentPosition();
  Future<DriverPositionFix?> getLastKnownPosition();
  Stream<DriverPositionFix> getPositionStream({
    required Duration interval,
    int distanceFilterMeters = 5,
  });
  Future<bool> openLocationSettings();
  Future<bool> openAppSettings();
}

/// Production [DriverLocationPlatformAdapter] backed by `package:geolocator`.
class GeolocatorDriverLocationAdapter implements DriverLocationPlatformAdapter {
  const GeolocatorDriverLocationAdapter();

  @override
  Future<bool> isLocationServiceEnabled() =>
      Geolocator.isLocationServiceEnabled();

  @override
  Future<LocationPermission> checkPermission() => Geolocator.checkPermission();

  @override
  Future<LocationPermission> requestPermission() =>
      Geolocator.requestPermission();

  @override
  Future<DriverPositionFix?> getCurrentPosition() async {
    try {
      final pos = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          timeLimit: Duration(seconds: 12),
        ),
      );
      return _toFix(pos);
    } on TimeoutException {
      return getLastKnownPosition();
    }
  }

  @override
  Future<DriverPositionFix?> getLastKnownPosition() async {
    final pos = await Geolocator.getLastKnownPosition();
    return pos == null ? null : _toFix(pos);
  }

  @override
  Stream<DriverPositionFix> getPositionStream({
    required Duration interval,
    int distanceFilterMeters = 5,
  }) {
    return Geolocator.getPositionStream(
      locationSettings: LocationSettings(
        accuracy: LocationAccuracy.high,
        distanceFilter: distanceFilterMeters,
      ),
    ).map(_toFix);
  }

  @override
  Future<bool> openLocationSettings() => Geolocator.openLocationSettings();

  @override
  Future<bool> openAppSettings() => Geolocator.openAppSettings();

  static DriverPositionFix _toFix(Position pos) => DriverPositionFix(
        latitude: pos.latitude,
        longitude: pos.longitude,
        heading: pos.heading,
        speedMps: pos.speed,
        accuracyMeters: pos.accuracy,
        timestamp: pos.timestamp.toUtc(),
      );
}

@immutable
class DriverLocationPublisherState {
  final DriverLocationTrackingStatus status;
  final String? driverId;
  final String? activeRideId;
  final double? latitude;
  final double? longitude;
  final String? h3Index;
  final DateTime? lastPublishedAt;
  final int publishCount;
  final bool pendingRealtimeDelivery;
  final String? errorMessage;

  const DriverLocationPublisherState({
    this.status = DriverLocationTrackingStatus.idle,
    this.driverId,
    this.activeRideId,
    this.latitude,
    this.longitude,
    this.h3Index,
    this.lastPublishedAt,
    this.publishCount = 0,
    this.pendingRealtimeDelivery = false,
    this.errorMessage,
  });

  bool get isTracking => status == DriverLocationTrackingStatus.active;
  bool get hasPermissionIssue =>
      status == DriverLocationTrackingStatus.permissionDenied ||
      status == DriverLocationTrackingStatus.permissionPermanentlyDenied ||
      status == DriverLocationTrackingStatus.gpsDisabled;

  DriverLocationPublisherState copyWith({
    DriverLocationTrackingStatus? status,
    String? driverId,
    String? activeRideId,
    bool clearActiveRideId = false,
    double? latitude,
    double? longitude,
    String? h3Index,
    DateTime? lastPublishedAt,
    int? publishCount,
    bool? pendingRealtimeDelivery,
    String? errorMessage,
    bool clearError = false,
  }) {
    return DriverLocationPublisherState(
      status: status ?? this.status,
      driverId: driverId ?? this.driverId,
      activeRideId:
          clearActiveRideId ? null : (activeRideId ?? this.activeRideId),
      latitude: latitude ?? this.latitude,
      longitude: longitude ?? this.longitude,
      h3Index: h3Index ?? this.h3Index,
      lastPublishedAt: lastPublishedAt ?? this.lastPublishedAt,
      publishCount: publishCount ?? this.publishCount,
      pendingRealtimeDelivery:
          pendingRealtimeDelivery ?? this.pendingRealtimeDelivery,
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
    );
  }
}

/// Manages foreground driver GPS acquisition, 30s throttled updates, H3 cell
/// computation, duplicate-coordinate suppression, and real-time emission.
class DriverLocationPublisherNotifier
    extends Notifier<DriverLocationPublisherState> {
  static const double minDuplicateDisplacementMeters = 5.0;
  static const Distance _geodesic = Distance();

  StreamSubscription<DriverPositionFix>? _positionSub;
  Timer? _intervalTimer;
  DriverPositionFix? _latestQueuedFix;

  @override
  DriverLocationPublisherState build() {
    ref.onDispose(_cleanupResources);
    return const DriverLocationPublisherState();
  }

  DriverLocationPlatformAdapter get _adapter =>
      ref.read(driverLocationPlatformAdapterProvider);

  /// Starts foreground location updates at the configured interval (30s default)
  /// for an online [driverId]. Returns `true` when tracking became active.
  Future<bool> startTracking({
    required String driverId,
    String? activeRideId,
  }) async {
    if (driverId.trim().isEmpty) return false;
    await stopTracking();

    state = state.copyWith(
      status: DriverLocationTrackingStatus.requestingPermission,
      driverId: driverId,
      activeRideId: activeRideId,
      clearActiveRideId: activeRideId == null,
      clearError: true,
    );

    try {
      final gpsEnabled = await _adapter.isLocationServiceEnabled();
      if (!gpsEnabled) {
        state = state.copyWith(
          status: DriverLocationTrackingStatus.gpsDisabled,
          errorMessage: 'GPS is disabled. Turn on device location to go online.',
        );
        return false;
      }

      var permission = await _adapter.checkPermission();
      if (permission == LocationPermission.denied) {
        permission = await _adapter.requestPermission();
        if (permission == LocationPermission.denied) {
          state = state.copyWith(
            status: DriverLocationTrackingStatus.permissionDenied,
            errorMessage: 'Location permission is required for nearby dispatch.',
          );
          return false;
        }
      }

      if (permission == LocationPermission.deniedForever) {
        state = state.copyWith(
          status: DriverLocationTrackingStatus.permissionPermanentlyDenied,
          errorMessage:
              'Location permission is permanently denied. Enable it in Settings.',
        );
        return false;
      }

      final config = ref.read(realtimeConfigProvider);
      final interval = config.driverLocationEmitInterval;

      state = state.copyWith(
        status: DriverLocationTrackingStatus.active,
        clearError: true,
      );

      final initialFix = await _adapter.getCurrentPosition();
      if (initialFix != null && state.isTracking) {
        handlePositionFix(initialFix, force: true);
      }

      _positionSub = _adapter
          .getPositionStream(interval: interval, distanceFilterMeters: 5)
          .listen(
        (fix) {
          _latestQueuedFix = fix;
          handlePositionFix(fix);
        },
        onError: (_) {
          state = state.copyWith(
            status: DriverLocationTrackingStatus.error,
            errorMessage: 'Unable to read foreground GPS stream.',
          );
        },
      );

      _intervalTimer = Timer.periodic(interval, (_) {
        final queued = _latestQueuedFix;
        if (queued != null && state.isTracking) {
          handlePositionFix(queued);
        }
      });

      return true;
    } catch (_) {
      state = state.copyWith(
        status: DriverLocationTrackingStatus.error,
        errorMessage: 'Location services unavailable on this device.',
      );
      return false;
    }
  }

  /// Updates the active ride ID tagged on outgoing GPS updates without restarting GPS.
  void setActiveRideId(String? rideId) {
    state = state.copyWith(
      activeRideId: rideId,
      clearActiveRideId: rideId == null || rideId.trim().isEmpty,
    );
  }

  /// Stops foreground GPS listeners and timers when the driver goes offline or
  /// ends their session.
  Future<void> stopTracking() async {
    await _cleanupResources();
    state = state.copyWith(
      status: DriverLocationTrackingStatus.stopped,
      clearActiveRideId: true,
      pendingRealtimeDelivery: false,
    );
  }

  /// Processes a foreground GPS fix: validates coordinates, deduplicates rapid/
  /// stationary emissions, recomputes H3 cell, updates local driver repo, and
  /// publishes via [RealtimeService] when connected & configured.
  void handlePositionFix(DriverPositionFix fix, {bool force = false}) {
    final driverId = state.driverId;
    if (!state.isTracking || driverId == null || driverId.isEmpty) return;

    final h3 = ref.read(h3ServiceProvider);
    if (!RealtimeEventParser.isValidCoordinate(fix.latitude, fix.longitude) ||
        !h3.isValidCoordinate(fix.latitude, fix.longitude)) {
      return;
    }

    final config = ref.read(realtimeConfigProvider);
    final interval = config.driverLocationEmitInterval;
    final nowUtc = DateTime.now().toUtc();

    if (!force &&
        state.latitude != null &&
        state.longitude != null &&
        state.lastPublishedAt != null) {
      final elapsed = nowUtc.difference(state.lastPublishedAt!);
      final movedMeters = _geodesic.as(
        LengthUnit.Meter,
        LatLng(state.latitude!, state.longitude!),
        LatLng(fix.latitude, fix.longitude),
      );
      if (movedMeters < minDuplicateDisplacementMeters || elapsed < interval) {
        // Suppress rapid/stationary duplicate updates within threshold.
        if (elapsed < interval || movedMeters < 1.0) {
          return;
        }
      }
    }

    final h3Cell = h3.geoToCell(fix.latitude, fix.longitude);
    ref.read(driverRepositoryProvider.notifier).updateDriverLocation(
          driverId,
          fix.latitude,
          fix.longitude,
        );

    final contract = ref.read(realtimeEventContractProvider);
    final realtime = ref.read(realtimeServiceProvider);
    final mode = ref.read(repositoryDataSourceModeProvider);
    var pendingDelivery = false;

    if (mode == RepositoryDataSourceMode.api) {
      if (realtime.currentState.isConnected &&
          contract.isEventConfigured(contract.driverLocationEmitEvent)) {
        final payload = DriverLocationUpdateEvent(
          driverId: driverId,
          latitude: fix.latitude,
          longitude: fix.longitude,
          h3Index: h3Cell,
          heading: fix.heading,
          speedMps: fix.speedMps,
          accuracyMeters: fix.accuracyMeters,
          rideId: state.activeRideId,
          timestamp: fix.timestamp.toUtc(),
          receivedAt: nowUtc,
        );
        try {
          realtime.emitEvent(
            contract.driverLocationEmitEvent,
            payload.toPayload(),
          );
        } on RealtimeException {
          pendingDelivery = true;
        }
      } else {
        pendingDelivery = true;
      }
    }

    state = state.copyWith(
      latitude: fix.latitude,
      longitude: fix.longitude,
      h3Index: h3Cell,
      lastPublishedAt: nowUtc,
      publishCount: state.publishCount + 1,
      pendingRealtimeDelivery: pendingDelivery,
      clearError: true,
    );
  }

  Future<void> _cleanupResources() async {
    _intervalTimer?.cancel();
    _intervalTimer = null;
    _latestQueuedFix = null;
    await _positionSub?.cancel();
    _positionSub = null;
  }
}

final driverLocationPlatformAdapterProvider =
    Provider<DriverLocationPlatformAdapter>((ref) {
  return const GeolocatorDriverLocationAdapter();
});

final driverLocationPublisherProvider = NotifierProvider<
    DriverLocationPublisherNotifier, DriverLocationPublisherState>(
  DriverLocationPublisherNotifier.new,
);

