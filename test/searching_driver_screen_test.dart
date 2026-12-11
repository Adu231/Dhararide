import 'package:dharride/core/theme/app_colors.dart';
import 'package:dharride/core/theme/app_theme.dart';
import 'package:dharride/core/widgets/app_state_widgets.dart';
import 'package:dharride/data/demo/demo_data.dart';
import 'package:dharride/data/models/enums.dart';
import 'package:dharride/data/repositories/ride_repository.dart';
import 'package:dharride/data/session/session_manager.dart';
import 'package:dharride/features/customer/searching_driver_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  testWidgets(
      'SearchingDriverScreen never auto-accepts after 3.5s and hides dev helpers in production mode',
      (WidgetTester tester) async {
    final container = ProviderContainer();
    addTearDown(container.dispose);

    final ride = container.read(rideRepositoryProvider.notifier).createRideRequest(
          customer: DemoData.demoCustomer,
          pickup: DemoData.popularPlaces[0].toLocationPoint(),
          destination: DemoData.popularPlaces[1].toLocationPoint(),
          suggestedFare: 30,
        );

    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          darkTheme: AppTheme.darkTheme,
          themeMode: ThemeMode.light,
          home: const SearchingDriverScreen(
            enableDevTools: false,
            searchTimeout: Duration(seconds: 60),
          ),
        ),
      ),
    );
    await tester.pump();

    // Advance well past the old 3.5s auto-accept duration
    await tester.pump(const Duration(seconds: 5));

    final currentRide = container.read(rideRepositoryProvider).activeRide;
    expect(currentRide?.id, equals(ride.id));
    expect(currentRide?.status, equals(RideStatus.searching));
    expect(currentRide?.driverId, isNull);
    expect(find.text('Searching for nearby auto-rickshaws...'), findsOneWidget);
    expect(find.text('Driver Accepted Your Ride!'), findsNothing);
    expect(find.text('Dev: No Drivers'), findsNothing);
    expect(find.text('Dev: Timeout'), findsNothing);
    expect(find.text('Dev: Error'), findsNothing);
  });

  testWidgets(
      'SearchingDriverScreen handles timeout and retries with the same ride ID without creating duplicates',
      (WidgetTester tester) async {
    final container = ProviderContainer();
    addTearDown(container.dispose);

    final initialRide =
        container.read(rideRepositoryProvider.notifier).createRideRequest(
              customer: DemoData.demoCustomer,
              pickup: DemoData.popularPlaces[0].toLocationPoint(),
              destination: DemoData.popularPlaces[2].toLocationPoint(),
              suggestedFare: 25,
            );
    final initialRideCount = container.read(rideRepositoryProvider).rides.length;

    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          home: const SearchingDriverScreen(
            enableDevTools: false,
            searchTimeout: Duration(seconds: 2),
          ),
        ),
      ),
    );
    await tester.pump();

    // Trigger timeout
    await tester.pump(const Duration(seconds: 2));
    expect(find.text('Driver Search Timed Out'), findsOneWidget);
    expect(find.text('Retry Search'), findsOneWidget);

    // Retry reuses existing ride request
    await tester.tap(find.text('Retry Search'));
    await tester.pump();

    expect(find.text('Searching for nearby auto-rickshaws...'), findsOneWidget);
    expect(
      container.read(rideRepositoryProvider).rides.length,
      equals(initialRideCount),
    );
    expect(
      container.read(rideRepositoryProvider).activeRide?.id,
      equals(initialRide.id),
    );
  });

  testWidgets(
      'SearchingDriverScreen handles noDriversAvailable and offline error states with Retry and updates on genuine acceptance',
      (WidgetTester tester) async {
    final container = ProviderContainer();
    addTearDown(container.dispose);

    final ride = container.read(rideRepositoryProvider.notifier).createRideRequest(
          customer: DemoData.demoCustomer,
          pickup: DemoData.popularPlaces[0].toLocationPoint(),
          destination: DemoData.popularPlaces[1].toLocationPoint(),
          suggestedFare: 35,
        );
    final initialRideCount = container.read(rideRepositoryProvider).rides.length;

    var pollCalls = 0;
    var nextOutcome = DriverSearchPollOutcome.noDriversAvailable;

    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          darkTheme: AppTheme.darkTheme,
          themeMode: ThemeMode.dark,
          home: SearchingDriverScreen(
            enableDevTools: false,
            onCheckAvailability: (_) async {
              pollCalls++;
              return nextOutcome;
            },
          ),
        ),
      ),
    );
    await tester.pump();

    // 1. No drivers available state
    expect(find.text('No Drivers Available Nearby'), findsOneWidget);
    expect(find.byType(AppEmptyState), findsOneWidget);

    // Retry transitions to offline error state
    nextOutcome = DriverSearchPollOutcome.offline;
    await tester.tap(find.text('Retry Search'));
    await tester.pump();

    expect(pollCalls, equals(2));
    expect(find.byType(AppErrorRetryState), findsOneWidget);
    expect(find.text('No Internet Connection'), findsOneWidget);

    // Retry again -> back to searching cleanly without duplicate rides
    nextOutcome = DriverSearchPollOutcome.searching;
    await tester.tap(find.text('Retry Search'));
    await tester.pump();

    expect(pollCalls, equals(3));
    expect(find.text('Searching for nearby auto-rickshaws...'), findsOneWidget);
    expect(
      container.read(rideRepositoryProvider).rides.length,
      equals(initialRideCount),
    );

    // 2. Genuine driver acceptance transitions UI cleanly
    container
        .read(rideRepositoryProvider.notifier)
        .driverAcceptRide(ride.id, DemoData.demoDriver);
    await tester.pump();

    expect(find.text('Driver Accepted Your Ride!'), findsOneWidget);
    expect(find.text(DemoData.demoDriver.name), findsOneWidget);
    expect(find.text(DemoData.demoDriver.autoNumber), findsOneWidget);
    expect(find.text('View Live Ride'), findsOneWidget);

    final acceptedTitle =
        tester.widget<Text>(find.text('Driver Accepted Your Ride!'));
    expect(acceptedTitle.style?.color, equals(AppColors.darkTextPrimary));

    // Verify Marathi localization renders cleanly too
    container.read(languageProvider.notifier).setLanguage(AppLanguage.marathi);
    await tester.pump();
    expect(find.text('चालकाने राइड स्वीकारली!'), findsOneWidget);
    expect(find.text('थेट प्रवास पहा'), findsOneWidget);
  });
}

