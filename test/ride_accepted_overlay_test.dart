import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:dharride/core/services/local_notification_service.dart';
import 'package:dharride/core/widgets/ride_accepted_overlay.dart';
import 'package:dharride/data/models/enums.dart';
import 'package:dharride/data/models/notification_model.dart';

void main() {
  group('RideAcceptedOverlay & Channel Isolation', () {
    test('uses dedicated versioned Ride Accepted channel separate from general channels', () {
      expect(
        LocalNotificationService.rideAcceptedChannelId,
        'dharride_ride_accepted_silent_v2',
      );
      expect(
        LocalNotificationService.rideAcceptedChannelId,
        isNot(LocalNotificationService.rideChannelId),
      );
      expect(
        LocalNotificationService.rideAcceptedChannelId,
        isNot(LocalNotificationService.alertsChannelId),
      );
    });

    test('markRideAcceptedOverlayShown prevents duplicate triggers on rebuilds', () {
      final service = LocalNotificationService();
      const uniqueRideId = 'RIDE-OVERLAY-GUARD-1';
      expect(service.markRideAcceptedOverlayShown(uniqueRideId), isTrue);
      expect(service.markRideAcceptedOverlayShown(uniqueRideId), isFalse);
    });

    testWidgets('renders ~70% screen Ride Accepted overlay with driver, ride info, and actions', (tester) async {
      tester.view.physicalSize = const Size(1080, 2400);
      tester.view.devicePixelRatio = 3.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      const notif = NotificationModel(
        id: 'notif_acc_test',
        type: NotificationType.rideAccepted,
        titleEn: 'Ride Accepted!',
        titleMr: 'राइड स्वीकारली!',
        bodyEn: 'Ramesh Shinde accepted your ride.',
        bodyMr: 'रमेश शिंदे यांनी तुमची राइड स्वीकारली.',
        rideId: 'RIDE-777',
        driverName: 'Ramesh Shinde',
        driverPhone: '9422054321',
        autoNumber: 'MH-25-AZ-4589',
        pickupAddress: 'Dharashiv Bus Stand',
        destinationAddress: 'Civil Hospital',
        fare: 60.0,
      );

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: RideAcceptedOverlay(
              notification: notif,
              isMr: false,
              onViewRide: () {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Ride Accepted!'), findsOneWidget);
      expect(find.text('Ramesh Shinde'), findsOneWidget);
      expect(find.text('MH-25-AZ-4589'), findsOneWidget);
      expect(find.text('Dharashiv Bus Stand'), findsOneWidget);
      expect(find.text('Civil Hospital'), findsOneWidget);
      expect(find.text('₹60'), findsOneWidget);
      expect(find.text('Call Driver'), findsOneWidget);
      expect(find.text('View Ride'), findsOneWidget);

      // Verify overlay occupies ~70% of the 800dp viewport height (~528-592dp)
      final cardFinder = find.descendant(
        of: find.byType(RideAcceptedOverlay),
        matching: find.byType(Material),
      );
      final materialBox = tester.getSize(cardFinder.first);
      expect(materialBox.height, greaterThanOrEqualTo(520.0));
      expect(materialBox.height, lessThanOrEqualTo(600.0));
    });
  });
}

