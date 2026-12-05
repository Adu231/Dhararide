import 'package:flutter_test/flutter_test.dart';

import 'package:dharride/core/services/push_notification_bridge.dart';
import 'package:dharride/data/models/enums.dart';
import 'package:dharride/data/models/notification_model.dart';

void main() {
  group('NotificationModel Push Compatibility', () {
    test('parses Admin push payload and resolves Ride Booking Reminder route', () {
      final model = NotificationModel.fromPushPayload({
        'id': 'PN-101',
        'title': 'Morning Commute Reminder',
        'message': 'Book your auto early for smooth travel.',
        'notificationType': 'ride_booking_reminder',
        'targetAudience': 'customers',
        'createdAt': '2026-12-05T10:00:00.000Z',
        'isRead': false,
      });

      expect(model.id, 'PN-101');
      expect(model.targetRole, NotificationTargetRole.customers);
      expect(model.pushKind, PushNotificationKind.rideBookingReminder);
      expect(model.isRead, isFalse);
      expect(model.resolveNavigationRoute(UserRole.customer), '/customer/home');
      expect(model.isTargetedForUser(role: UserRole.customer), isTrue);
      expect(model.isTargetedForUser(role: UserRole.driver), isFalse);
    });

    test('honors explicit deepLink over default route resolution', () {
      final model = NotificationModel.fromPushPayload({
        'id': 'PN-102',
        'title': 'Special Route Notice',
        'message': 'Check your ride details.',
        'notificationType': 'general_announcement',
        'targetAudience': 'all_users',
        'deepLink': '/ride-detail',
      });

      expect(model.resolveNavigationRoute(UserRole.customer), '/ride-detail');
      expect(model.resolveNavigationRoute(UserRole.driver), '/ride-detail');
    });

    test('PushNotificationIntegrationBridge filters specific_user payloads accurately', () {
      const bridge = PushNotificationIntegrationBridge();
      final payload = {
        'id': 'PN-103',
        'title': 'Driver KYC Reminder',
        'message': 'Please upload your updated badge.',
        'notificationType': 'important_notice',
        'targetAudience': 'specific_user',
        'targetUserId': 'DRV-55',
      };

      expect(
        bridge.parseForUser(
          payload: payload,
          currentRole: UserRole.driver,
          currentUserId: 'DRV-99',
        ),
        isNull,
      );

      final accepted = bridge.parseForUser(
        payload: payload,
        currentRole: UserRole.driver,
        currentUserId: 'DRV-55',
      );
      expect(accepted, isNotNull);
      expect(accepted!.titleEn, 'Driver KYC Reminder');
    });
  });
}

