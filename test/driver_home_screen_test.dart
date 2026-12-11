import 'package:dharride/core/brand/brand_config.dart';
import 'package:dharride/core/theme/app_colors.dart';
import 'package:dharride/core/theme/app_theme.dart';
import 'package:dharride/core/widgets/app_state_widgets.dart';
import 'package:dharride/data/demo/demo_data.dart';
import 'package:dharride/data/models/location_model.dart';
import 'package:dharride/data/models/ride_model.dart';
import 'package:dharride/data/repositories/ride_repository.dart';
import 'package:dharride/data/session/session_manager.dart';
import 'package:dharride/features/driver/driver_home_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

class _ConfigurableRideNotifier extends RideRepositoryNotifier {
  final List<RideModel> initialList;

  _ConfigurableRideNotifier(this.initialList);

  @override
  RideRepositoryState build() {
    return RideRepositoryState(rides: initialList);
  }
}

void main() {
  testWidgets(
      'DriverHomeScreen production mode hides MockRideStage, removes Rahul Deshmukh, and shows empty state',
      (WidgetTester tester) async {
    final container = ProviderContainer();
    addTearDown(container.dispose);
    container.read(currentDriverProvider.notifier).setDriver(DemoData.demoDriver);

    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          darkTheme: AppTheme.darkTheme,
          themeMode: ThemeMode.light,
          home: const DriverHomeScreen(enableDevSimulation: false),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Mock Ride Simulation'), findsNothing);
    expect(find.textContaining('Rahul Deshmukh'), findsNothing);
    expect(find.textContaining('98220 99881'), findsNothing);
    expect(find.byType(AppEmptyState), findsOneWidget);
    expect(find.text('No Ride Requests Right Now'), findsOneWidget);

    // Toggling offline updates empty state to Offline cleanly
    await tester.tap(find.byType(Switch));
    await tester.pumpAndSettle();
    expect(find.text('OFFLINE'), findsNWidgets(2));
  });

  testWidgets(
      'DriverHomeScreen hides dev simulation when real searching ride exists or rides list is empty',
      (WidgetTester tester) async {
    // 1. Empty ride list even with enableDevSimulation=true does not invent mock passenger
    final emptyContainer = ProviderContainer(
      overrides: [
        rideRepositoryProvider.overrideWith(() => _ConfigurableRideNotifier(const [])),
      ],
    );
    addTearDown(emptyContainer.dispose);
    emptyContainer.read(currentDriverProvider.notifier).setDriver(DemoData.demoDriver);

    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: emptyContainer,
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          darkTheme: AppTheme.darkTheme,
          themeMode: ThemeMode.dark,
          home: const DriverHomeScreen(enableDevSimulation: true),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Mock Ride Simulation'), findsNothing);
    expect(find.textContaining('Rahul Deshmukh'), findsNothing);
    expect(find.byType(AppEmptyState), findsOneWidget);

    // 2. Real searching ride hides Mock Ride Simulation and shows real ride details
    final activeContainer = ProviderContainer();
    addTearDown(activeContainer.dispose);
    activeContainer.read(currentDriverProvider.notifier).setDriver(DemoData.demoDriver);
    activeContainer.read(rideRepositoryProvider.notifier).createRideRequest(
          customer: DemoData.demoCustomer,
          pickup: const LocationPointModel(
            address: 'Bus Stand Road, Dharashiv',
            placeName: 'Dharashiv Central Bus Stand',
          ),
          destination: const LocationPointModel(
            address: 'Railway Station Road',
            placeName: 'Dharashiv Railway Station',
          ),
          suggestedFare: 40.0,
        );

    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: activeContainer,
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          darkTheme: AppTheme.darkTheme,
          themeMode: ThemeMode.dark,
          home: const DriverHomeScreen(enableDevSimulation: true),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Mock Ride Simulation'), findsNothing);
    expect(find.textContaining('Rahul Deshmukh'), findsNothing);
    expect(find.text('New Ride Request Available!'), findsOneWidget);
    expect(find.text('Suggested Fare: ₹40'), findsOneWidget);
  });

  testWidgets(
      'DriverHomeScreen searching ride card & rating card maintain readable contrast in Light and Dark Mode',
      (WidgetTester tester) async {
    Future<void> verifyMode(ThemeMode mode) async {
      final container = ProviderContainer();
      addTearDown(container.dispose);
      container.read(currentDriverProvider.notifier).setDriver(DemoData.demoDriver);
      container.read(rideRepositoryProvider.notifier).createRideRequest(
            customer: DemoData.demoCustomer,
            pickup: const LocationPointModel(
              address: 'Shivaji Chowk',
              placeName: 'Shivaji Statue Chowk',
            ),
            destination: const LocationPointModel(
              address: 'Civil Hospital',
              placeName: 'Government Civil Hospital',
            ),
            suggestedFare: 35.0,
          );

      await tester.pumpWidget(
        UncontrolledProviderScope(
          container: container,
          child: MaterialApp(
            theme: AppTheme.lightTheme,
            darkTheme: AppTheme.darkTheme,
            themeMode: mode,
            home: const DriverHomeScreen(enableDevSimulation: false),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final isDark = mode == ThemeMode.dark;
      final expectedPrimary =
          isDark ? AppColors.darkTextPrimary : AppColors.textPrimary;
      final expectedMuted =
          isDark ? AppColors.darkTextMuted : AppColors.textMuted;

      final fareText = tester.widget<Text>(find.text('Suggested Fare: ₹35'));
      expect(fareText.style?.color, equals(expectedPrimary));

      final newBadgeText = tester.widget<Text>(find.text('New'));
      expect(newBadgeText.style?.color, equals(BrandConfig.textPrimaryBlack));

      final ratingSubtitle = tester.widget<Text>(
        find.textContaining('total rides in Dharashiv'),
      );
      expect(ratingSubtitle.style?.color, equals(expectedMuted));
    }

    await verifyMode(ThemeMode.light);
    await verifyMode(ThemeMode.dark);
  });
}

