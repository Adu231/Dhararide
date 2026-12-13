import '../../data/models/enums.dart';
import '../../data/models/notification_model.dart';
import 'fcm_push_service.dart';

/// Integration status for future Firebase Cloud Messaging (FCM) & Backend API.
enum PushIntegrationStatus {
  pendingBackendAndFcm,
  connected,
}

/// Integration-ready bridge connecting legacy callers and future Firebase Cloud
/// Messaging (FCM) + DharRide backend synchronization via [FcmPushService].
///
/// Never invents endpoints, never trusts raw payloads as auth, and never fakes
/// push delivery when backend or Firebase SDK configuration is unavailable.
class PushNotificationIntegrationBridge {
  final FcmPushService? fcmService;

  const PushNotificationIntegrationBridge({this.fcmService});

  PushIntegrationStatus get status {
    final state = fcmService?.currentState;
    if (state != null &&
        state.status == FcmServiceStatus.ready &&
        state.tokenSyncStatus == FcmTokenSyncStatus.registered) {
      return PushIntegrationStatus.connected;
    }
    return PushIntegrationStatus.pendingBackendAndFcm;
  }

  /// Registers the device's FCM token against [userId] and [role] when
  /// [fcmService] and backend configuration are active.
  Future<bool> registerDeviceToken({
    required String fcmToken,
    required String userId,
    required UserRole role,
  }) async {
    if (fcmService == null) return false;
    return fcmService!.registerDeviceToken(
      token: fcmToken,
      userId: userId,
      role: role,
    );
  }

  /// Validates and converts an incoming push payload into [NotificationModel] and
  /// checks role/user eligibility before local display or storage.
  NotificationModel? parseForUser({
    required Map<String, dynamic> payload,
    required UserRole currentRole,
    String? currentUserId,
  }) {
    final validation = FcmPayloadValidator.validate(
      FcmRemoteMessage(
        messageId: (payload['id'] as String?) ?? (payload['messageId'] as String?),
        title: (payload['title'] as String?) ?? (payload['titleEn'] as String?),
        body: (payload['message'] as String?) ?? (payload['bodyEn'] as String?),
        data: payload,
      ),
      activeRole: currentRole,
    );
    if (!validation.isValid || validation.notification == null) {
      return null;
    }
    final model = validation.notification!;
    if (!model.isTargetedForUser(role: currentRole, userId: currentUserId)) {
      return null;
    }
    return model;
  }

  /// Future hook: synchronize read/unread status with backend when contract ships.
  Future<void> syncReadStatus({
    required String notificationId,
    required bool isRead,
  }) async {
    // Pending finalized backend read-status endpoint contract.
  }
}

