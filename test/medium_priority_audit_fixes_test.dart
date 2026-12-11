import 'package:dharride/core/brand/brand_config.dart';
import 'package:dharride/core/theme/app_colors.dart';
import 'package:dharride/core/theme/app_theme.dart';
import 'package:dharride/core/widgets/app_state_widgets.dart';
import 'package:dharride/data/demo/demo_data.dart';
import 'package:dharride/data/models/enums.dart';
import 'package:dharride/data/models/location_model.dart';
import 'package:dharride/data/models/ride_model.dart';
import 'package:dharride/data/repositories/ride_repository.dart';
import 'package:dharride/data/session/session_manager.dart';
import 'package:dharride/features/common/ride_detail_screen.dart';
import 'package:dharride/features/customer/customer_rides_screen.dart';
import 'package:dharride/features/driver/driver_rides_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

class _TrackingRideRepositoryNotifier extends RideRepositoryNotifier {
  final List<RideModel>? initialRides;
  int fetchCalls = 0;

  _TrackingRideRepositoryNotifier({this.initialRides});

  @override
  RideRepositoryState build() {
    return RideRepositoryState(rides: initialRides ?? DemoData.initialRides);
  }

  @override
  Future<void> fetchRides() async {
    fetchCalls++;
    await super.fetchRides();
  }
}

void main() {
  testWidgets(
      'CustomerRidesScreen shows AppErrorRetryState on failure and Retry calls fetchRides',
      (WidgetTester tester) async {
    final notifier = _TrackingRideRepositoryNotifier();
    final container = ProviderContainer(
      overrides: [
        rideRepositoryProvider.overrideWith(() => notifier),
      ],
    );
    addTearDown(container.dispose);
    container.read(currentUserProvider.notifier).login(DemoData.demoCustomer, persist: false);

    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          darkTheme: AppTheme.darkTheme,
          themeMode: ThemeMode.dark,
          home: const CustomerRidesScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    // Inject fetch failure
    container.read(rideRepositoryProvider.notifier).setLoadError(
          'Unable to fetch ride history right now.',
          isOffline: true,
        );
    await tester.pumpAndSettle();

    expect(find.byType(AppErrorRetryState), findsOneWidget);
    expect(find.text('No internet connection'), findsOneWidget);
    expect(find.text('Unable to fetch ride history right now.'), findsOneWidget);

    // Tap Retry and verify fetchRides() was triggered and rides restored
    await tester.tap(find.text('Retry'));
    await tester.pumpAndSettle();

    expect(notifier.fetchCalls, equals(1));
    expect(find.byType(AppErrorRetryState), findsNothing);
    expect(find.text('All (${DemoData.initialRides.where((r) => r.customerId == DemoData.demoCustomer.id).length})'), findsOneWidget);
  });

  testWidgets(
      'CustomerRidesScreen empty state & filter chips render readable Light & Dark Mode contrast',
      (WidgetTester tester) async {
    final emptyContainerDark = ProviderContainer(
      overrides: [
        rideRepositoryProvider.overrideWith(
          () => _TrackingRideRepositoryNotifier(initialRides: const []),
        ),
      ],
    );
    addTearDown(emptyContainerDark.dispose);

    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: emptyContainerDark,
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          darkTheme: AppTheme.darkTheme,
          themeMode: ThemeMode.dark,
          home: const CustomerRidesScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    final headingDark = tester.widget<Text>(find.text('No Ride History Yet'));
    final subtitleDark = tester.widget<Text>(
      find.text('Book an auto in Dharashiv to see your ride details here.'),
    );
    expect(headingDark.style?.color, equals(AppColors.darkTextPrimary));
    expect(subtitleDark.style?.color, equals(AppColors.darkTextSecondary));

    final emptyContainerLight = ProviderContainer(
      overrides: [
        rideRepositoryProvider.overrideWith(
          () => _TrackingRideRepositoryNotifier(initialRides: const []),
        ),
      ],
    );
    addTearDown(emptyContainerLight.dispose);

    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: emptyContainerLight,
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          darkTheme: AppTheme.darkTheme,
          themeMode: ThemeMode.light,
          home: const CustomerRidesScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    final headingLight = tester.widget<Text>(find.text('No Ride History Yet'));
    final subtitleLight = tester.widget<Text>(
      find.text('Book an auto in Dharashiv to see your ride details here.'),
    );
    expect(headingLight.style?.color, equals(AppColors.textPrimary));
    expect(subtitleLight.style?.color, equals(AppColors.textSecondary));
  });

  testWidgets(
      'DriverRidesScreen shows AppErrorRetryState on failure, Retry calls fetchRides, and cards adapt in Dark Mode',
      (WidgetTester tester) async {
    final notifier = _TrackingRideRepositoryNotifier();
    final container = ProviderContainer(
      overrides: [
        rideRepositoryProvider.overrideWith(() => notifier),
      ],
    );
    addTearDown(container.dispose);
    container.read(currentUserProvider.notifier).login(DemoData.demoCustomer, persist: false);

    container.read(currentDriverProvider.notifier).setDriver(DemoData.demoDriver);

    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          darkTheme: AppTheme.darkTheme,
          themeMode: ThemeMode.dark,
          home: const DriverRidesScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    // Earnings summary adapts to Dark Mode with high contrast
    final earningsTitle =
        tester.widget<Text>(find.text('Total Earnings (100% Direct)'));
    expect(earningsTitle.style?.color, equals(BrandConfig.accentYellow));

    final feeBarText = tester
        .widget<Text>(find.text('100% direct driver share (₹0 fee)').first);
    expect(feeBarText.style?.color, equals(const Color(0xFF81C784)));

    // Inject fetch failure
    container.read(rideRepositoryProvider.notifier).setLoadError(
          'Could not sync driver rides and earnings.',
          isOffline: false,
        );
    await tester.pumpAndSettle();

    expect(find.byType(AppErrorRetryState), findsOneWidget);
    expect(find.text('Failed to load rides & earnings'), findsOneWidget);

    // Tap Retry -> calls fetchRides() and restores earnings + rides list
    await tester.tap(find.text('Retry'));
    await tester.pumpAndSettle();

    expect(notifier.fetchCalls, equals(1));
    expect(find.byType(AppErrorRetryState), findsNothing);
    expect(find.text('Total Earnings (100% Direct)'), findsOneWidget);
  });

  testWidgets(
      'DriverRidesScreen empty state adapts colors cleanly in Dark Mode',
      (WidgetTester tester) async {
    final notifier = _TrackingRideRepositoryNotifier(initialRides: const []);
    final container = ProviderContainer(
      overrides: [
        rideRepositoryProvider.overrideWith(() => notifier),
      ],
    );
    addTearDown(container.dispose);
    container.read(currentUserProvider.notifier).login(DemoData.demoCustomer, persist: false);

    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          darkTheme: AppTheme.darkTheme,
          themeMode: ThemeMode.dark,
          home: const DriverRidesScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    final heading = tester.widget<Text>(find.text('No Driver Trips Found'));
    final subtitle = tester.widget<Text>(
      find.text('Go Online on the Dashboard to receive ride requests across Dharashiv.'),
    );
    expect(heading.style?.color, equals(AppColors.darkTextPrimary));
    expect(subtitle.style?.color, equals(AppColors.darkTextSecondary));
  });

  testWidgets(
      'RideDetailScreen pending rating amber container preserves Light #FFF8E1 and adapts cleanly in Dark Mode',
      (WidgetTester tester) async {
    const completedUnratedRide = RideModel(
      id: 'RIDE-TEST-99',
      customerId: 'usr_cust_01',
      customerName: 'Aditya Patil',
      customerPhone: '9822012345',
      driverId: 'drv_01',
      driverName: 'Ramesh Shinde',
      driverPhone: '9422054321',
      autoNumber: 'MH-25-AZ-4589',
      pickup: LocationPointModel(
        address: 'Dharashiv Bus Stand',
        placeName: 'Dharashiv Central Bus Stand',
      ),
      destination: LocationPointModel(
        address: 'Railway Station',
        placeName: 'Dharashiv Railway Station',
      ),
      suggestedFare: 30,
      finalFare: 30,
      status: RideStatus.rideCompleted,
      paymentMethod: PaymentMethod.cash,
      paymentStatus: PaymentStatus.confirmed,
      createdAt: 'Today, 10:00 AM',
    );

    final lightContainer = ProviderContainer(
      overrides: [
        rideRepositoryProvider.overrideWith(
          () => _TrackingRideRepositoryNotifier(
            initialRides: const [completedUnratedRide],
          ),
        ),
      ],
    );
    addTearDown(lightContainer.dispose);
    lightContainer.read(currentUserProvider.notifier).login(DemoData.demoCustomer);

    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: lightContainer,
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          darkTheme: AppTheme.darkTheme,
          themeMode: ThemeMode.light,
          home: const RideDetailScreen(ride: completedUnratedRide),
        ),
      ),
    );
    await tester.pumpAndSettle();

    final amberFinder = find.byWidgetPredicate((widget) {
      if (widget is Container && widget.decoration is BoxDecoration) {
        final box = widget.decoration as BoxDecoration;
        return box.color == const Color(0xFFFFF8E1);
      }
      return false;
    });
    expect(amberFinder, findsOneWidget);

    // Now verify Dark Mode renders rich dark amber container instead of glare #FFF8E1
    final darkContainer = ProviderContainer(
      overrides: [
        rideRepositoryProvider.overrideWith(
          () => _TrackingRideRepositoryNotifier(
            initialRides: const [completedUnratedRide],
          ),
        ),
      ],
    );
    addTearDown(darkContainer.dispose);
    darkContainer.read(currentUserProvider.notifier).login(DemoData.demoCustomer);

    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: darkContainer,
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          darkTheme: AppTheme.darkTheme,
          themeMode: ThemeMode.dark,
          home: const RideDetailScreen(ride: completedUnratedRide),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(amberFinder, findsNothing);
    final darkAmberFinder = find.byWidgetPredicate((widget) {
      if (widget is Container && widget.decoration is BoxDecoration) {
        final box = widget.decoration as BoxDecoration;
        return box.color == const Color(0xFF2B2410);
      }
      return false;
    });
    expect(darkAmberFinder, findsOneWidget);

    final darkHeading = tester.widget<Text>(find.text('How was your ride?'));
    expect(darkHeading.style?.color, equals(AppColors.darkTextPrimary));
  });
}

