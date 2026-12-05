import '../../data/models/enums.dart';
import '../../data/models/notification_model.dart';

/// Integration status for future Firebase Cloud Messaging (FCM) & Backend API.
enum PushIntegrationStatus {
  pendingBackendAndFcm,
  connected,
}

/// Integration-ready bridge for future Firebase Cloud Messaging (FCM) and
/// DharRide backend notification synchronization.
///
/// Currently a frontend-only contract with no Firebase SDK or network calls.
class PushNotificationIntegrationBridge {
  const PushNotificationIntegrationBridge();

  PushIntegrationStatus get status => PushIntegrationStatus.pendingBackendAndFcm;

  /// Future hook: register the device's FCM token against [userId] and [role]
  /// (`POST /api/notifications/device-token`).
  Future<void> registerDeviceToken({
    required String fcmToken,
    required String userId,
    required UserRole role,
  }) async {
    // Pending backend + FCM integration.
  }

  /// Converts an incoming push payload into [NotificationModel] and verifies
  /// role eligibility before displaying via [LocalNotificationService].
  NotificationModel? parseForUser({
    required Map<String, dynamic> payload,
    required UserRole currentRole,
    String? currentUserId,
  }) {
    final model = NotificationModel.fromPushPayload(payload);
    if (!model.isTargetedForUser(role: currentRole, userId: currentUserId)) {
      return null;
    }
    return model;
  }

  /// Future hook: synchronize read/unread status with backend
  /// (`PATCH /api/notifications/:id/read`).
  Future<void> syncReadStatus({
    required String notificationId,
    required bool isRead,
  }) async {
    // Pending backend integration.
  }
}

