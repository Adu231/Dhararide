import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:dharride/core/theme/app_theme.dart';
import 'package:dharride/core/widgets/app_state_widgets.dart';
import 'package:dharride/data/models/enums.dart';
import 'package:dharride/data/repositories/notification_repository.dart';
import 'package:dharride/data/session/session_manager.dart';
import 'package:dharride/features/customer/customer_notifications_screen.dart';
import 'package:dharride/features/notifications/notification_settings_screen.dart';
import 'package:dharride/features/notifications/widgets/notification_card.dart';

void main() {
  testWidgets('NotificationsScreen renders templates and interacts properly', (WidgetTester tester) async {
    tester.view.physicalSize = const Size(400, 1600);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(() => tester.view.resetPhysicalSize());

    await tester.pumpWidget(
      ProviderScope(
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          home: const CustomerNotificationsScreen(),
        ),
      ),
    );

    await tester.pumpAndSettle();

    // Verify Title and Tabs
    expect(find.text('Notifications'), findsOneWidget);
    expect(find.text('All'), findsOneWidget);
    expect(find.text('Rides'), findsOneWidget);
    expect(find.text('Alerts'), findsOneWidget);

    // Verify Notification Cards are rendered
    expect(find.byType(NotificationCard), findsWidgets);

    // Verify UI Templates
    expect(find.text('New Ride Request'), findsWidgets);
    expect(find.text('Driver Arrived!'), findsWidgets);

    // Filter to Alerts
    await tester.tap(find.text('Alerts'));
    await tester.pumpAndSettle();

    expect(find.text('0% Commission Active in Dharashiv'), findsOneWidget);

    // Filter back to Rides
    await tester.tap(find.text('Rides'));
    await tester.pumpAndSettle();

    expect(find.text('New Ride Request'), findsWidgets);
    expect(find.text('0% Commission Active in Dharashiv'), findsNothing);

    // Test Mark all as read button
    final markAllButton = find.byIcon(Icons.done_all_rounded);
    if (markAllButton.evaluate().isNotEmpty) {
      await tester.tap(markAllButton);
      await tester.pumpAndSettle();
    }
  });

  testWidgets('NotificationSettingsScreen renders all switches and controls', (WidgetTester tester) async {
    tester.view.physicalSize = const Size(400, 900);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(() => tester.view.resetPhysicalSize());

    await tester.pumpWidget(
      ProviderScope(
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          home: const NotificationSettingsScreen(),
        ),
      ),
    );

    await tester.pumpAndSettle();

    // Verify Settings Screen title
    expect(find.text('Notification Settings'), findsOneWidget);

    // Verify Switch Tiles
    expect(find.text('Ride Updates'), findsOneWidget);
    expect(find.text('Booking Alerts'), findsOneWidget);
    expect(find.text('Notification Sounds'), findsOneWidget);
    expect(find.text('Vibration Alerts'), findsOneWidget);
    expect(find.text('System & Service Announcements'), findsOneWidget);

    // Verify Switches are present
    expect(find.byType(Switch), findsNWidgets(5));

    // Toggle a switch
    await tester.tap(find.byType(Switch).first);
    await tester.pumpAndSettle();

    // Verify Simulation button
    final simButton = find.text('Simulate Test Alert');
    await tester.scrollUntilVisible(simButton, 200);
    await tester.pumpAndSettle();
    expect(simButton, findsOneWidget);
    await tester.tap(simButton);
    await tester.pumpAndSettle();
    expect(find.text('Test notification generated!'), findsOneWidget);
  });

  testWidgets(
      'CustomerNotificationsScreen hides all test controls in production mode while preserving notifications and filters',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(412, 1000);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(() {
      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
    });

    final container = ProviderContainer();
    addTearDown(container.dispose);

    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: MaterialApp(
          theme: AppTheme.darkTheme,
          home: const CustomerNotificationsScreen(enableDevTestTools: false),
        ),
      ),
    );
    await tester.pumpAndSettle();

    // Test notifications bar is completely hidden in production mode
    expect(find.text('Local Notification Preview'), findsNothing);
    expect(find.byType(NotificationCard), findsWidgets);

    // Top-right popup menu preserves Mark all as read / Clear All, hides test items
    await tester.tap(find.byIcon(Icons.more_vert_rounded));
    await tester.pumpAndSettle();
    expect(find.text('Mark all as read'), findsOneWidget);
    expect(find.text('Clear all'), findsOneWidget);
    expect(find.text('Test All Types'), findsNothing);
    expect(find.text('Reset Demo Notifications'), findsNothing);
    await tester.tapAt(const Offset(10, 10));
    await tester.pumpAndSettle();

    // Notification card popup menu hides Trigger OS Notification when test controls are disabled
    final cardMenuFinder = find.descendant(
      of: find.byType(NotificationCard).first,
      matching: find.byType(PopupMenuButton<String>),
    );
    await tester.tap(cardMenuFinder);
    await tester.pumpAndSettle();
    expect(find.text('Trigger OS Notification'), findsNothing);
    expect(find.text('Dismiss'), findsOneWidget);
    await tester.tapAt(const Offset(10, 10));
    await tester.pumpAndSettle();

    // Empty state hides Test Notification and Reset Demo Notifications buttons
    container.read(notificationRepositoryProvider.notifier).clearAll();
    await tester.pumpAndSettle();
    expect(find.text('Test Notification'), findsNothing);
    expect(find.text('Reset Demo Notifications'), findsNothing);

    // Switch to Marathi + Light Mode and verify Marathi test bar remains hidden too
    container.read(languageProvider.notifier).setLanguage(AppLanguage.marathi);
    container.read(notificationRepositoryProvider.notifier).resetToMockData();
    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          home: const CustomerNotificationsScreen(enableDevTestTools: false),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('स्थानिक सूचना पूर्वावलोकन'), findsNothing);
    expect(find.byType(NotificationCard), findsWidgets);

    // Verify loading & error states remain intact
    container.read(notificationRepositoryProvider.notifier).setLoading(true);
    await tester.pump();
    expect(find.byType(AppSkeletonList), findsOneWidget);

    container.read(notificationRepositoryProvider.notifier).setLoadError(
          'Offline error',
          isOffline: true,
        );
    await tester.pump();
    expect(find.byType(AppErrorRetryState), findsOneWidget);
  });

  testWidgets(
      'CustomerNotificationsScreen shows test notifications bar and test controls in debug mode',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(412, 1000);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(() {
      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
    });

    final container = ProviderContainer();
    addTearDown(container.dispose);

    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          home: const CustomerNotificationsScreen(enableDevTestTools: true),
        ),
      ),
    );
    await tester.pumpAndSettle();

    // Debug test preview bar is visible
    expect(find.text('Local Notification Preview'), findsOneWidget);

    // Top-right popup menu contains test items in debug mode
    await tester.tap(find.byIcon(Icons.more_vert_rounded));
    await tester.pumpAndSettle();
    expect(find.text('Test All Types'), findsOneWidget);
    expect(find.text('Reset Demo Notifications'), findsOneWidget);
    await tester.tapAt(const Offset(10, 10));
    await tester.pumpAndSettle();

    // Empty state exposes test & reset buttons in debug mode
    container.read(notificationRepositoryProvider.notifier).clearAll();
    await tester.pumpAndSettle();
    expect(find.text('Test Notification'), findsOneWidget);
    expect(find.text('Reset Demo Notifications'), findsOneWidget);
  });
}
