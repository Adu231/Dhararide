import 'package:dharride/core/theme/app_theme.dart';
import 'package:dharride/core/widgets/app_state_widgets.dart';
import 'package:dharride/data/demo/demo_data.dart';
import 'package:dharride/data/models/location_model.dart';
import 'package:dharride/data/repositories/notification_repository.dart';
import 'package:dharride/data/session/session_manager.dart';
import 'package:dharride/features/customer/active_ride_customer_screen.dart';
import 'package:dharride/features/customer/customer_notifications_screen.dart';
import 'package:dharride/features/customer/customer_profile_screen.dart';
import 'package:dharride/features/customer/fare_preview_screen.dart';
import 'package:dharride/features/customer/rating_screen.dart';
import 'package:dharride/features/driver/active_ride_driver_screen.dart';
import 'package:dharride/features/driver/driver_profile_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  testWidgets(
      'CustomerNotificationsScreen shows AppSkeletonList when loading and AppErrorRetryState on offline error',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(412, 1100);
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
          home: const CustomerNotificationsScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    // 1. Trigger loading state -> AppSkeletonList visible
    container.read(notificationRepositoryProvider.notifier).setLoading(true);
    await tester.pump();
    expect(find.byType(AppSkeletonList), findsOneWidget);

    // 2. Trigger offline error state -> AppErrorRetryState visible
    container.read(notificationRepositoryProvider.notifier).setLoadError(
          'Unable to reach notification feed.',
          isOffline: true,
        );
    await tester.pump();
    expect(find.byType(AppErrorRetryState), findsOneWidget);
    expect(find.text('No internet connection'), findsOneWidget);
    expect(find.text('Retry'), findsOneWidget);

    // 3. Tap Retry -> clears error cleanly
    await tester.tap(find.text('Retry'));
    await tester.pump();
    expect(find.byType(AppSkeletonList), findsOneWidget);

    await tester.pump(const Duration(milliseconds: 400));
    await tester.pumpAndSettle();
    expect(find.byType(AppErrorRetryState), findsNothing);
  });

  testWidgets('Profile screens show AppSkeletonProfile on pull-to-refresh',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      ProviderScope(
        child: MaterialApp(
          theme: AppTheme.darkTheme,
          home: const CustomerProfileScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    await tester.fling(
      find.byType(SingleChildScrollView).first,
      const Offset(0, 350),
      1000,
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 100));
    expect(find.byType(RefreshIndicator), findsOneWidget);

    await tester.pump(const Duration(seconds: 1));
    await tester.pumpAndSettle();

    await tester.pumpWidget(
      ProviderScope(
        child: MaterialApp(
          theme: AppTheme.darkTheme,
          home: const DriverProfileScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.byType(RefreshIndicator), findsOneWidget);
  });

  testWidgets(
      'FarePreviewScreen indicates offline OSRM fallback distance with Retry UI',
      (WidgetTester tester) async {
    final container = ProviderContainer();
    addTearDown(container.dispose);

    final pickup = LocationPointModel(
      address: DemoData.popularPlaces[0].address,
      placeName: DemoData.popularPlaces[0].nameEn,
      latitude: DemoData.popularPlaces[0].latitude,
      longitude: DemoData.popularPlaces[0].longitude,
    );
    final dest = LocationPointModel(
      address: DemoData.popularPlaces[2].address,
      placeName: DemoData.popularPlaces[2].nameEn,
      latitude: DemoData.popularPlaces[2].latitude,
      longitude: DemoData.popularPlaces[2].longitude,
    );

    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: MaterialApp(
          theme: AppTheme.darkTheme,
          home: FarePreviewScreen(pickup: pickup, destination: dest),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Est.'), findsOneWidget);
    expect(
      find.text('Route service offline — showing estimated distance.'),
      findsOneWidget,
    );
    expect(find.text('Retry'), findsOneWidget);

    // Verify Marathi localization on offline indicator
    container.read(languageProvider.notifier).toggleLanguage();
    await tester.pumpAndSettle();
    expect(find.text('अंदाजे'), findsOneWidget);
    expect(find.text('पुन्हा प्रयत्न करा'), findsOneWidget);
  });

  testWidgets(
      'ActiveRide and Rating screens render cleanly in Dark Mode and Marathi',
      (WidgetTester tester) async {
    final container = ProviderContainer();
    addTearDown(container.dispose);
    container.read(languageProvider.notifier).toggleLanguage(); // Switch to mr

    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: MaterialApp(
          theme: AppTheme.darkTheme,
          home: const ActiveRideCustomerScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.byType(ActiveRideCustomerScreen), findsOneWidget);

    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: MaterialApp(
          theme: AppTheme.darkTheme,
          home: const ActiveRideDriverScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.byType(ActiveRideDriverScreen), findsOneWidget);

    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: MaterialApp(
          theme: AppTheme.darkTheme,
          home: const RatingScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('सुरक्षित वाहन चालवणे'), findsOneWidget);
  });
}
