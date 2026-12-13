import 'package:flutter/foundation.dart';

import '../../data/models/enums.dart';
import '../../data/models/ride_model.dart';

/// Outcome of validating a 2-minute pickup verification code prior to ride start.
enum ArrivalCodeVerificationStatus {
  verified,
  invalidCode,
  expired,
  wrongDriver,
  invalidState,
  missingCode,
}

/// Assessment of repeated or post-arrival cancellations for Admin monitoring.
@immutable
class SuspiciousCancellationAssessment {
  final String userId;
  final UserRole role;
  final int totalCancellations;
  final int postArrivalCancellations;
  final bool shouldAlertAdmin;
  final String reasonSummary;

  const SuspiciousCancellationAssessment({
    required this.userId,
    required this.role,
    required this.totalCancellations,
    required this.postArrivalCancellations,
    required this.shouldAlertAdmin,
    required this.reasonSummary,
  });
}

/// Finalized DharRide ride lifecycle state machine and business rules.
///
/// NOTE: Frontend validation protects UI integrity and local state transitions,
/// while concurrency, idempotency keys, atomic lock acquisition, payment
/// confirmation, and multi-device enforcement MUST be guaranteed server-side.
abstract final class RideLifecycleRules {
  /// Active ride history window (30 days).
  static const int activeHistoryRetentionDays = 30;

  /// Total archived ride history window (90 days total).
  static const int archivedHistoryRetentionDays = 90;

  /// Required verification window before a ride can transition to `rideStarted`.
  static const Duration arrivalVerificationWindow = Duration(minutes: 2);

  /// Dispatch batch rules enforced authoritatively by the backend.
  static const int dispatchBatchSize = 4;
  static const Duration driverResponseWindow = Duration(seconds: 15);

  /// Threshold for flagging repeated suspicious cancellations for Admin alerts.
  static const int suspiciousCancellationThreshold = 3;

  /// Allowed forward/terminal transitions per [RideStatus].
  static const Map<RideStatus, Set<RideStatus>> allowedTransitions = {
    RideStatus.searching: {
      RideStatus.driverAccepted,
      RideStatus.cancelled,
    },
    RideStatus.driverAccepted: {
      RideStatus.driverArriving,
      RideStatus.driverArrived,
      RideStatus.cancelled,
    },
    RideStatus.driverArriving: {
      RideStatus.driverArrived,
      RideStatus.cancelled,
    },
    RideStatus.driverArrived: {
      RideStatus.rideStarted,
      RideStatus.cancelled,
    },
    RideStatus.rideStarted: {
      RideStatus.rideCompleted,
    },
    RideStatus.rideCompleted: <RideStatus>{},
    RideStatus.cancelled: <RideStatus>{},
  };

  /// Returns `true` for terminal states (`rideCompleted`, `cancelled`).
  static bool isTerminalStatus(RideStatus status) =>
      status == RideStatus.rideCompleted || status == RideStatus.cancelled;

  /// Validates whether transitioning [from] -> [to] obeys the lifecycle graph.
  static bool isValidTransition(RideStatus from, RideStatus to) {
    if (from == to) return false;
    final allowed = allowedTransitions[from];
    return allowed != null && allowed.contains(to);
  }

  /// True for pre-start statuses where cancellation is permitted with a reason.
  static bool canCancelStatus(RideStatus status) =>
      isValidTransition(status, RideStatus.cancelled);

  /// Validates whether a timestamp falls within the active 30-day history window.
  static bool isWithinActiveHistoryWindow(
    DateTime rideCreatedAt, {
    DateTime? now,
  }) {
    final refNow = (now ?? DateTime.now()).toUtc();
    final age = refNow.difference(rideCreatedAt.toUtc());
    return !age.isNegative &&
        age <= const Duration(days: activeHistoryRetentionDays);
  }

  /// Validates whether a timestamp falls in the 31–90 day archive window.
  static bool isWithinArchivedHistoryWindow(
    DateTime rideCreatedAt, {
    DateTime? now,
  }) {
    final refNow = (now ?? DateTime.now()).toUtc();
    final age = refNow.difference(rideCreatedAt.toUtc());
    return age > const Duration(days: activeHistoryRetentionDays) &&
        age <= const Duration(days: archivedHistoryRetentionDays);
  }

  /// Evaluates suspicious cancellation patterns (e.g. >=3 cancellations or >=2
  /// post-arrival cancellations) for Admin alert generation.
  static SuspiciousCancellationAssessment assessCancellations({
    required List<RideModel> rides,
    required String userId,
    required UserRole role,
  }) {
    final cleanId = userId.trim();
    if (cleanId.isEmpty) {
      return SuspiciousCancellationAssessment(
        userId: cleanId,
        role: role,
        totalCancellations: 0,
        postArrivalCancellations: 0,
        shouldAlertAdmin: false,
        reasonSummary: 'No user ID provided.',
      );
    }

    var totalCancels = 0;
    var postArrivalCancels = 0;

    for (final ride in rides) {
      if (ride.status != RideStatus.cancelled) continue;
      if (ride.cancelledByUserId != cleanId) continue;
      totalCancels++;
      if (ride.previousStatusBeforeCancel == RideStatus.driverArrived) {
        postArrivalCancels++;
      }
    }

    final alert = totalCancels >= suspiciousCancellationThreshold ||
        postArrivalCancels >= 2;

    return SuspiciousCancellationAssessment(
      userId: cleanId,
      role: role,
      totalCancellations: totalCancels,
      postArrivalCancellations: postArrivalCancels,
      shouldAlertAdmin: alert,
      reasonSummary: alert
          ? 'Suspicious cancellation pattern detected ($totalCancels total, $postArrivalCancels post-arrival).'
          : 'Cancellation frequency within normal threshold.',
    );
  }
}

