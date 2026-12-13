import 'package:flutter/foundation.dart';

import '../../data/models/enums.dart';
import '../../data/models/ride_model.dart';
import '../config/realtime_config.dart';

/// Exception thrown when an incoming or outgoing real-time payload fails
/// schema validation or participant authorization checks.
class RealtimeEventValidationException implements Exception {
  final String eventName;
  final String message;

  const RealtimeEventValidationException({
    required this.eventName,
    required this.message,
  });

  @override
  String toString() =>
      'RealtimeEventValidationException($eventName): $message';
}

/// Base type for all validated inbound real-time events received from the backend.
@immutable
sealed class RealtimeInboundEvent {
  final DateTime receivedAt;

  const RealtimeInboundEvent({required this.receivedAt});
}

// =============================================================================
// DRIVER EVENTS
// =============================================================================

/// Validated driver coordinate update payload (used for outbound GPS publishes
/// and inbound driver location sync).
@immutable
class DriverLocationUpdateEvent extends RealtimeInboundEvent {
  final String driverId;
  final double latitude;
  final double longitude;
  final String? h3Index;
  final double? heading;
  final double? speedMps;
  final double? accuracyMeters;
  final String? rideId;
  final DateTime timestamp;

  const DriverLocationUpdateEvent({
    required this.driverId,
    required this.latitude,
    required this.longitude,
    this.h3Index,
    this.heading,
    this.speedMps,
    this.accuracyMeters,
    this.rideId,
    required this.timestamp,
    required super.receivedAt,
  });

  Map<String, dynamic> toPayload() => <String, dynamic>{
        'driverId': driverId,
        'latitude': latitude,
        'longitude': longitude,
        if (h3Index != null && h3Index!.isNotEmpty) 'h3Index': h3Index,
        if (heading != null) 'heading': heading,
        if (speedMps != null) 'speedMps': speedMps,
        if (accuracyMeters != null) 'accuracyMeters': accuracyMeters,
        if (rideId != null && rideId!.isNotEmpty) 'rideId': rideId,
        'timestamp': timestamp.toUtc().toIso8601String(),
      };
}

/// Outbound driver online/offline status payload.
@immutable
class DriverAvailabilityPayload {
  final String driverId;
  final DriverAvailability availability;
  final String? h3Index;
  final DateTime timestamp;

  const DriverAvailabilityPayload({
    required this.driverId,
    required this.availability,
    this.h3Index,
    required this.timestamp,
  });

  Map<String, dynamic> toPayload() => <String, dynamic>{
        'driverId': driverId,
        'availability': availability.name,
        if (h3Index != null && h3Index!.isNotEmpty) 'h3Index': h3Index,
        'timestamp': timestamp.toUtc().toIso8601String(),
      };
}

/// Ride dispatch rules finalized for DharRide (backend authoritative).
abstract final class RideDispatchRules {
  static const int batchSize = 4;
  static const Duration driverResponseWindow = Duration(seconds: 15);
}

/// Inbound ride request broadcast to an online batch of up to 4 drivers with a
/// 15-second response window.
@immutable
class IncomingRideRequestEvent extends RealtimeInboundEvent {
  final RideModel ride;
  final int batchNumber;
  final int batchSize;
  final int responseWindowSeconds;
  final DateTime? expiresAt;
  final double? distanceToPickupKm;

  const IncomingRideRequestEvent({
    required this.ride,
    this.batchNumber = 1,
    this.batchSize = RideDispatchRules.batchSize,
    this.responseWindowSeconds = 15,
    this.expiresAt,
    this.distanceToPickupKm,
    required super.receivedAt,
  });
}

/// Inbound notification to a driver that an offered ride request expired or was
/// claimed atomically by another driver.
@immutable
class RideRequestExpiredEvent extends RealtimeInboundEvent {
  final String rideId;
  final int? batchNumber;
  final String? reason;
  final DateTime expiredAt;

  const RideRequestExpiredEvent({
    required this.rideId,
    this.batchNumber,
    this.reason,
    required this.expiredAt,
    required super.receivedAt,
  });
}

// =============================================================================
// CUSTOMER EVENTS
// =============================================================================

/// Inbound search/dispatch progress update for the customer (e.g. next batch of 4).
@immutable
class RideRequestStatusEvent extends RealtimeInboundEvent {
  final String rideId;
  final RideStatus status;
  final int? batchNumber;
  final bool nextBatchDispatched;
  final String? message;
  final DateTime timestamp;

  const RideRequestStatusEvent({
    required this.rideId,
    required this.status,
    this.batchNumber,
    this.nextBatchDispatched = false,
    this.message,
    required this.timestamp,
    required super.receivedAt,
  });
}

/// Authoritative backend confirmation that the first driver atomically accepted
/// the customer's ride.
@immutable
class DriverAcceptedRideEvent extends RealtimeInboundEvent {
  final String rideId;
  final String driverId;
  final String driverName;
  final String driverPhone;
  final String autoNumber;
  final double driverRating;
  final String? driverUpiId;
  final DateTime acceptedAt;

  const DriverAcceptedRideEvent({
    required this.rideId,
    required this.driverId,
    required this.driverName,
    required this.driverPhone,
    required this.autoNumber,
    this.driverRating = 4.8,
    this.driverUpiId,
    required this.acceptedAt,
    required super.receivedAt,
  });
}

/// Inbound live/updated driver coordinates delivered to the assigned customer.
@immutable
class CustomerDriverLocationEvent extends RealtimeInboundEvent {
  final String rideId;
  final String driverId;
  final double latitude;
  final double longitude;
  final String? h3Index;
  final DateTime timestamp;

  const CustomerDriverLocationEvent({
    required this.rideId,
    required this.driverId,
    required this.latitude,
    required this.longitude,
    this.h3Index,
    required this.timestamp,
    required super.receivedAt,
  });
}

/// Inbound driver arriving / arrived at pickup status update.
@immutable
class DriverArrivalEvent extends RealtimeInboundEvent {
  final String rideId;
  final String driverId;
  final RideStatus status;
  final int? etaMinutes;
  final DateTime timestamp;

  const DriverArrivalEvent({
    required this.rideId,
    required this.driverId,
    required this.status,
    this.etaMinutes,
    required this.timestamp,
    required super.receivedAt,
  });
}

/// Inbound trip start confirmation from backend.
@immutable
class RideStartedEvent extends RealtimeInboundEvent {
  final String rideId;
  final String driverId;
  final DateTime startedAt;

  const RideStartedEvent({
    required this.rideId,
    required this.driverId,
    required this.startedAt,
    required super.receivedAt,
  });
}

/// Inbound trip completion confirmation from backend.
@immutable
class RideCompletedEvent extends RealtimeInboundEvent {
  final String rideId;
  final String driverId;
  final double? finalFare;
  final PaymentStatus? paymentStatus;
  final DateTime completedAt;

  const RideCompletedEvent({
    required this.rideId,
    required this.driverId,
    this.finalFare,
    this.paymentStatus,
    required this.completedAt,
    required super.receivedAt,
  });
}

// =============================================================================
// SHARED CANCELLATION & RECONNECT SYNC EVENTS
// =============================================================================

/// Authoritative ride cancellation event delivered to the other participant.
@immutable
class RideCancelledEvent extends RealtimeInboundEvent {
  final String rideId;
  final UserRole? cancelledByRole;
  final String? cancelledByUserId;
  final String? reasonCode;
  final String reason;
  final String? note;
  final DateTime cancelledAt;

  const RideCancelledEvent({
    required this.rideId,
    this.cancelledByRole,
    this.cancelledByUserId,
    this.reasonCode,
    required this.reason,
    this.note,
    required this.cancelledAt,
    required super.receivedAt,
  });
}

/// Authoritative ride state snapshot returned after socket reconnection.
@immutable
class RideStateSyncEvent extends RealtimeInboundEvent {
  final RideModel? ride;
  final CustomerDriverLocationEvent? driverLocation;
  final DateTime syncedAt;

  const RideStateSyncEvent({
    this.ride,
    this.driverLocation,
    required this.syncedAt,
    required super.receivedAt,
  });
}

/// Strict parser and participant-authorization validator for real-time payloads.
class RealtimeEventParser {
  final RealtimeEventContract contract;

  const RealtimeEventParser(this.contract);

  /// Validates and converts an inbound socket event + JSON map into a typed event.
  ///
  /// Throws [RealtimeEventValidationException] on malformed schemas, invalid GPS
  /// coordinates, missing IDs, or unrecognized events.
  RealtimeInboundEvent parseEvent({
    required String eventName,
    required Map<String, dynamic> payload,
    String? authenticatedUserId,
    String? authenticatedDriverId,
    DateTime? now,
  }) {
    final cleanEvent = eventName.trim();
    final refNow = (now ?? DateTime.now()).toUtc();
    if (cleanEvent.isEmpty) {
      throw const RealtimeEventValidationException(
        eventName: '',
        message: 'Empty real-time event identifier.',
      );
    }

    if (cleanEvent == contract.driverIncomingRideRequestEvent) {
      return _parseIncomingRideRequest(cleanEvent, payload, refNow);
    }
    if (cleanEvent == contract.driverRideRequestExpiredEvent) {
      return _parseRideRequestExpired(cleanEvent, payload, refNow);
    }
    if (cleanEvent == contract.driverLocationUpdateInboundEvent) {
      final evt = _parseDriverLocationUpdate(cleanEvent, payload, refNow);
      if (authenticatedDriverId != null &&
          authenticatedDriverId.isNotEmpty &&
          evt.driverId != authenticatedDriverId) {
        throw RealtimeEventValidationException(
          eventName: cleanEvent,
          message: 'Unauthorized driver location event for another driver.',
        );
      }
      return evt;
    }
    if (cleanEvent == contract.customerRideRequestStatusEvent) {
      return _parseRideRequestStatus(
        cleanEvent,
        payload,
        refNow,
        authenticatedUserId: authenticatedUserId,
      );
    }
    if (cleanEvent == contract.customerDriverAcceptedEvent) {
      return _parseDriverAccepted(
        cleanEvent,
        payload,
        refNow,
        authenticatedUserId: authenticatedUserId,
      );
    }
    if (cleanEvent == contract.customerDriverLocationEvent) {
      return _parseCustomerDriverLocation(
        cleanEvent,
        payload,
        refNow,
        authenticatedUserId: authenticatedUserId,
      );
    }
    if (cleanEvent == contract.customerDriverArrivingEvent ||
        cleanEvent == contract.customerDriverArrivedEvent) {
      return _parseDriverArrival(
        cleanEvent,
        payload,
        refNow,
        defaultStatus: cleanEvent == contract.customerDriverArrivedEvent
            ? RideStatus.driverArrived
            : RideStatus.driverArriving,
        authenticatedUserId: authenticatedUserId,
      );
    }
    if (cleanEvent == contract.customerRideStartedEvent) {
      return _parseRideStarted(
        cleanEvent,
        payload,
        refNow,
        authenticatedUserId: authenticatedUserId,
      );
    }
    if (cleanEvent == contract.customerRideCompletedEvent) {
      return _parseRideCompleted(
        cleanEvent,
        payload,
        refNow,
        authenticatedUserId: authenticatedUserId,
      );
    }
    if (cleanEvent == contract.rideCancelledEvent) {
      return _parseRideCancelled(
        cleanEvent,
        payload,
        refNow,
        authenticatedUserId: authenticatedUserId,
      );
    }
    if (cleanEvent == contract.rideStateSyncInboundEvent) {
      return _parseRideStateSync(
        cleanEvent,
        payload,
        refNow,
        authenticatedUserId: authenticatedUserId,
        authenticatedDriverId: authenticatedDriverId,
      );
    }

    throw RealtimeEventValidationException(
      eventName: cleanEvent,
      message: 'Unrecognized or unconfigured real-time event.',
    );
  }

  static bool isValidCoordinate(double? lat, double? lng) {
    if (lat == null || lng == null) return false;
    if (lat.isNaN || lng.isNaN || lat.isInfinite || lng.isInfinite) {
      return false;
    }
    if (lat == 0.0 && lng == 0.0) return false;
    return lat >= -90.0 && lat <= 90.0 && lng >= -180.0 && lng <= 180.0;
  }

  IncomingRideRequestEvent _parseIncomingRideRequest(
    String eventName,
    Map<String, dynamic> payload,
    DateTime now,
  ) {
    final rideMap = _extractMap(payload['ride']) ?? payload;
    final rideId = _requireString(eventName, rideMap, 'id', altKey: 'rideId');
    final customerId = _requireString(eventName, rideMap, 'customerId');

    final parsedRide = RideModel.fromJson(<String, dynamic>{
      ...rideMap,
      'id': rideId,
      'customerId': customerId,
    });

    if (!isValidCoordinate(
      parsedRide.pickup.latitude,
      parsedRide.pickup.longitude,
    )) {
      throw RealtimeEventValidationException(
        eventName: eventName,
        message: 'Incoming ride request has invalid pickup coordinates.',
      );
    }

    final batchNumber = (payload['batchNumber'] as num?)?.toInt() ?? 1;
    final batchSize =
        (payload['batchSize'] as num?)?.toInt() ?? RideDispatchRules.batchSize;
    final windowSec =
        (payload['responseWindowSeconds'] as num?)?.toInt() ?? 15;
    if (batchNumber < 1 || batchSize < 1 || windowSec < 1) {
      throw RealtimeEventValidationException(
        eventName: eventName,
        message: 'Invalid dispatch batch metadata.',
      );
    }

    return IncomingRideRequestEvent(
      ride: parsedRide,
      batchNumber: batchNumber,
      batchSize: batchSize,
      responseWindowSeconds: windowSec,
      expiresAt: _parseNullableUtc(payload['expiresAt']),
      distanceToPickupKm: (payload['distanceToPickupKm'] as num?)?.toDouble(),
      receivedAt: now,
    );
  }

  RideRequestExpiredEvent _parseRideRequestExpired(
    String eventName,
    Map<String, dynamic> payload,
    DateTime now,
  ) {
    final rideId = _requireString(eventName, payload, 'rideId');
    return RideRequestExpiredEvent(
      rideId: rideId,
      batchNumber: (payload['batchNumber'] as num?)?.toInt(),
      reason: _cleanNullableString(payload['reason']),
      expiredAt: _parseUtc(payload['expiredAt'], fallback: now),
      receivedAt: now,
    );
  }

  DriverLocationUpdateEvent _parseDriverLocationUpdate(
    String eventName,
    Map<String, dynamic> payload,
    DateTime now,
  ) {
    final driverId = _requireString(eventName, payload, 'driverId');
    final coords = _requireCoordinates(eventName, payload);
    return DriverLocationUpdateEvent(
      driverId: driverId,
      latitude: coords.$1,
      longitude: coords.$2,
      h3Index: _cleanNullableString(payload['h3Index']),
      heading: (payload['heading'] as num?)?.toDouble(),
      speedMps: (payload['speedMps'] as num?)?.toDouble(),
      accuracyMeters: (payload['accuracyMeters'] as num?)?.toDouble(),
      rideId: _cleanNullableString(payload['rideId']),
      timestamp: _parseUtc(payload['timestamp'], fallback: now),
      receivedAt: now,
    );
  }

  RideRequestStatusEvent _parseRideRequestStatus(
    String eventName,
    Map<String, dynamic> payload,
    DateTime now, {
    String? authenticatedUserId,
  }) {
    _verifyCustomerScopeIfPresent(
      eventName,
      payload,
      authenticatedUserId: authenticatedUserId,
    );
    final rideId = _requireString(eventName, payload, 'rideId');
    final rawStatus = _requireString(eventName, payload, 'status');
    final status = _parseStrictRideStatus(eventName, rawStatus);
    return RideRequestStatusEvent(
      rideId: rideId,
      status: status,
      batchNumber: (payload['batchNumber'] as num?)?.toInt(),
      nextBatchDispatched: payload['nextBatchDispatched'] as bool? ?? false,
      message: _cleanNullableString(payload['message']),
      timestamp: _parseUtc(payload['timestamp'], fallback: now),
      receivedAt: now,
    );
  }

  DriverAcceptedRideEvent _parseDriverAccepted(
    String eventName,
    Map<String, dynamic> payload,
    DateTime now, {
    String? authenticatedUserId,
  }) {
    _verifyCustomerScopeIfPresent(
      eventName,
      payload,
      authenticatedUserId: authenticatedUserId,
    );
    final rideId = _requireString(eventName, payload, 'rideId');
    final driverId = _requireString(eventName, payload, 'driverId');
    final driverName = _requireString(eventName, payload, 'driverName');
    final driverPhone = _requireString(eventName, payload, 'driverPhone');
    final autoNumber = _requireString(eventName, payload, 'autoNumber');
    final rating = (payload['driverRating'] as num?)?.toDouble() ?? 4.8;
    if (rating.isNaN || rating < 0 || rating > 5) {
      throw RealtimeEventValidationException(
        eventName: eventName,
        message: 'Invalid driver rating range.',
      );
    }

    return DriverAcceptedRideEvent(
      rideId: rideId,
      driverId: driverId,
      driverName: driverName,
      driverPhone: driverPhone,
      autoNumber: autoNumber,
      driverRating: rating,
      driverUpiId: _cleanNullableString(payload['driverUpiId']),
      acceptedAt: _parseUtc(payload['acceptedAt'], fallback: now),
      receivedAt: now,
    );
  }

  CustomerDriverLocationEvent _parseCustomerDriverLocation(
    String eventName,
    Map<String, dynamic> payload,
    DateTime now, {
    String? authenticatedUserId,
  }) {
    _verifyCustomerScopeIfPresent(
      eventName,
      payload,
      authenticatedUserId: authenticatedUserId,
    );
    final rideId = _requireString(eventName, payload, 'rideId');
    final driverId = _requireString(eventName, payload, 'driverId');
    final coords = _requireCoordinates(eventName, payload);

    return CustomerDriverLocationEvent(
      rideId: rideId,
      driverId: driverId,
      latitude: coords.$1,
      longitude: coords.$2,
      h3Index: _cleanNullableString(payload['h3Index']),
      timestamp: _parseUtc(payload['timestamp'], fallback: now),
      receivedAt: now,
    );
  }

  DriverArrivalEvent _parseDriverArrival(
    String eventName,
    Map<String, dynamic> payload,
    DateTime now, {
    required RideStatus defaultStatus,
    String? authenticatedUserId,
  }) {
    _verifyCustomerScopeIfPresent(
      eventName,
      payload,
      authenticatedUserId: authenticatedUserId,
    );
    final rideId = _requireString(eventName, payload, 'rideId');
    final driverId = _requireString(eventName, payload, 'driverId');
    final rawStatus = _cleanNullableString(payload['status']);
    final status = rawStatus != null
        ? _parseStrictRideStatus(eventName, rawStatus)
        : defaultStatus;
    if (status != RideStatus.driverArriving &&
        status != RideStatus.driverArrived) {
      throw RealtimeEventValidationException(
        eventName: eventName,
        message: 'Invalid arrival status "$rawStatus".',
      );
    }

    return DriverArrivalEvent(
      rideId: rideId,
      driverId: driverId,
      status: status,
      etaMinutes: (payload['etaMinutes'] as num?)?.toInt(),
      timestamp: _parseUtc(payload['timestamp'], fallback: now),
      receivedAt: now,
    );
  }

  RideStartedEvent _parseRideStarted(
    String eventName,
    Map<String, dynamic> payload,
    DateTime now, {
    String? authenticatedUserId,
  }) {
    _verifyCustomerScopeIfPresent(
      eventName,
      payload,
      authenticatedUserId: authenticatedUserId,
    );
    final rideId = _requireString(eventName, payload, 'rideId');
    final driverId = _requireString(eventName, payload, 'driverId');
    return RideStartedEvent(
      rideId: rideId,
      driverId: driverId,
      startedAt: _parseUtc(payload['startedAt'], fallback: now),
      receivedAt: now,
    );
  }

  RideCompletedEvent _parseRideCompleted(
    String eventName,
    Map<String, dynamic> payload,
    DateTime now, {
    String? authenticatedUserId,
  }) {
    _verifyCustomerScopeIfPresent(
      eventName,
      payload,
      authenticatedUserId: authenticatedUserId,
    );
    final rideId = _requireString(eventName, payload, 'rideId');
    final driverId = _requireString(eventName, payload, 'driverId');
    final rawFare = (payload['finalFare'] as num?)?.toDouble();
    if (rawFare != null && (rawFare.isNaN || rawFare < 0)) {
      throw RealtimeEventValidationException(
        eventName: eventName,
        message: 'Final fare cannot be negative or NaN.',
      );
    }
    final rawPayStatus = _cleanNullableString(payload['paymentStatus']);
    return RideCompletedEvent(
      rideId: rideId,
      driverId: driverId,
      finalFare: rawFare,
      paymentStatus:
          rawPayStatus != null ? PaymentStatus.fromJson(rawPayStatus) : null,
      completedAt: _parseUtc(payload['completedAt'], fallback: now),
      receivedAt: now,
    );
  }

  RideCancelledEvent _parseRideCancelled(
    String eventName,
    Map<String, dynamic> payload,
    DateTime now, {
    String? authenticatedUserId,
  }) {
    _verifyCustomerScopeIfPresent(
      eventName,
      payload,
      authenticatedUserId: authenticatedUserId,
    );
    final rideId = _requireString(eventName, payload, 'rideId');
    final reason = _cleanNullableString(payload['reason']) ??
        _cleanNullableString(payload['cancellationReason']) ??
        'Ride cancelled';
    final rawRole = _cleanNullableString(payload['cancelledByRole']);
    return RideCancelledEvent(
      rideId: rideId,
      cancelledByRole: rawRole != null ? UserRole.fromJson(rawRole) : null,
      cancelledByUserId: _cleanNullableString(payload['cancelledByUserId']),
      reasonCode: _cleanNullableString(payload['reasonCode']) ??
          _cleanNullableString(payload['cancellationReasonCode']),
      reason: reason,
      note: _cleanNullableString(payload['note']) ??
          _cleanNullableString(payload['cancellationNote']),
      cancelledAt: _parseUtc(payload['cancelledAt'], fallback: now),
      receivedAt: now,
    );
  }

  RideStateSyncEvent _parseRideStateSync(
    String eventName,
    Map<String, dynamic> payload,
    DateTime now, {
    String? authenticatedUserId,
    String? authenticatedDriverId,
  }) {
    final rideMap = _extractMap(payload['ride']);
    RideModel? parsedRide;
    if (rideMap != null) {
      final rideId = _requireString(eventName, rideMap, 'id', altKey: 'rideId');
      final customerId = _requireString(eventName, rideMap, 'customerId');
      parsedRide = RideModel.fromJson(<String, dynamic>{
        ...rideMap,
        'id': rideId,
        'customerId': customerId,
      });

      final matchesCustomer = authenticatedUserId == null ||
          authenticatedUserId.isEmpty ||
          parsedRide.customerId == authenticatedUserId;
      final matchesDriver = authenticatedDriverId == null ||
          authenticatedDriverId.isEmpty ||
          parsedRide.driverId == authenticatedDriverId;
      if (!matchesCustomer && !matchesDriver) {
        throw RealtimeEventValidationException(
          eventName: eventName,
          message: 'Unauthorized ride sync snapshot for another user.',
        );
      }
    }

    CustomerDriverLocationEvent? locEvent;
    final locMap = _extractMap(payload['driverLocation']);
    if (locMap != null) {
      locEvent = _parseCustomerDriverLocation(
        eventName,
        locMap,
        now,
        authenticatedUserId: authenticatedUserId,
      );
    }

    return RideStateSyncEvent(
      ride: parsedRide,
      driverLocation: locEvent,
      syncedAt: _parseUtc(payload['syncedAt'], fallback: now),
      receivedAt: now,
    );
  }

  void _verifyCustomerScopeIfPresent(
    String eventName,
    Map<String, dynamic> payload, {
    String? authenticatedUserId,
  }) {
    final targetCustomerId = _cleanNullableString(payload['customerId']);
    if (targetCustomerId != null &&
        authenticatedUserId != null &&
        authenticatedUserId.isNotEmpty &&
        targetCustomerId != authenticatedUserId) {
      throw RealtimeEventValidationException(
        eventName: eventName,
        message: 'Rejected event targeted at a different customer.',
      );
    }
  }

  (double, double) _requireCoordinates(
    String eventName,
    Map<String, dynamic> payload,
  ) {
    final rawLat = payload['latitude'] ?? payload['lat'];
    final rawLng = payload['longitude'] ?? payload['lng'] ?? payload['lon'];
    if (rawLat is! num || rawLng is! num) {
      throw RealtimeEventValidationException(
        eventName: eventName,
        message: 'Missing or non-numeric GPS coordinates.',
      );
    }
    final lat = rawLat.toDouble();
    final lng = rawLng.toDouble();
    if (!isValidCoordinate(lat, lng)) {
      throw RealtimeEventValidationException(
        eventName: eventName,
        message: 'GPS coordinates are out of bounds.',
      );
    }
    return (lat, lng);
  }

  String _requireString(
    String eventName,
    Map<String, dynamic> payload,
    String key, {
    String? altKey,
  }) {
    final val = payload[key] ?? (altKey != null ? payload[altKey] : null);
    if (val is! String || val.trim().isEmpty) {
      throw RealtimeEventValidationException(
        eventName: eventName,
        message: 'Missing required string field "$key".',
      );
    }
    return val.trim();
  }

  RideStatus _parseStrictRideStatus(String eventName, String raw) {
    final clean = raw.trim();
    for (final value in RideStatus.values) {
      if (value.name == clean) return value;
    }
    throw RealtimeEventValidationException(
      eventName: eventName,
      message: 'Unknown RideStatus "$raw".',
    );
  }

  String? _cleanNullableString(dynamic value) {
    if (value is! String) return null;
    final clean = value.trim();
    return clean.isEmpty ? null : clean;
  }

  Map<String, dynamic>? _extractMap(dynamic value) {
    if (value is Map<String, dynamic>) return value;
    if (value is Map) return Map<String, dynamic>.from(value);
    return null;
  }

  DateTime _parseUtc(dynamic raw, {required DateTime fallback}) {
    if (raw == null) return fallback.toUtc();
    if (raw is! String) {
      throw const RealtimeEventValidationException(
        eventName: 'timestamp',
        message: 'Timestamp must be an ISO-8601 string.',
      );
    }
    final parsed = DateTime.tryParse(raw.trim());
    if (parsed == null) {
      throw const RealtimeEventValidationException(
        eventName: 'timestamp',
        message: 'Malformed ISO-8601 timestamp.',
      );
    }
    return parsed.toUtc();
  }

  DateTime? _parseNullableUtc(dynamic raw) {
    if (raw == null) return null;
    if (raw is! String || raw.trim().isEmpty) return null;
    return DateTime.tryParse(raw.trim())?.toUtc();
  }
}

