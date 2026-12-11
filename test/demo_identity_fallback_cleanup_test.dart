import 'package:dharride/core/theme/app_theme.dart';
import 'package:dharride/core/widgets/custom_buttons.dart';
import 'package:dharride/data/demo/demo_data.dart';
import 'package:dharride/data/models/enums.dart';
import 'package:dharride/data/models/location_model.dart';
import 'package:dharride/data/models/ride_model.dart';
import 'package:dharride/data/repositories/complaint_repository.dart';
import 'package:dharride/data/repositories/ride_repository.dart';
import 'package:dharride/data/session/session_manager.dart';
import 'package:dharride/features/customer/active_ride_customer_screen.dart';
import 'package:dharride/features/customer/customer_home_screen.dart';
import 'package:dharride/features/customer/customer_profile_screen.dart';
import 'package:dharride/features/customer/customer_rides_screen.dart';
import 'package:dharride/features/customer/payment_screen.dart';
import 'package:dharride/features/driver/driver_documents_screen.dart';
import 'package:dharride/features/driver/driver_home_screen.dart';
import 'package:dharride/features/driver/driver_profile_screen.dart';
import 'package:dharride/features/driver/driver_rides_screen.dart';
import 'package:dharride/features/support/complaint_history_screen.dart';
import 'package:dharride/features/support/submit_complaint_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  testWidgets(
      'ActiveRideCustomerScreen shows empty state when session missing and avoids Ramesh Shinde fallback',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(440, 1000);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(() {
      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
    });

    final container = ProviderContainer();
    addTearDown(container.dispose);

    // Seed an active ride belonging to DemoData.demoCustomer while NO user is logged in
    container.read(rideRepositoryProvider.notifier).createRideRequest(
          customer: DemoData.demoCustomer,
          pickup: const LocationPointModel(address: 'Bus Stand', placeName: 'Bus Stand'),
          destination: const LocationPointModel(address: 'Hospital', placeName: 'Hospital'),
        );

    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          home: const ActiveRideCustomerScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('No active ride found'), findsOneWidget);
    expect(find.textContaining('Ramesh Shinde'), findsNothing);
    expect(find.textContaining('MH-25-AZ-4589'), findsNothing);

    // Now log in as customer and verify a ride missing driver metadata does NOT fabricate Ramesh Shinde
    container.read(currentUserProvider.notifier).login(DemoData.demoCustomer, persist: false);
    const rideMissingDriverMeta = RideModel(
      id: 'RIDE-8801',
      customerId: 'usr_cust_01',
      customerName: 'Aditya Patil',
      customerPhone: '9822012345',
      driverId: 'drv_unknown_99',
      pickup: LocationPointModel(address: 'Bus Stand', placeName: 'Bus Stand'),
      destination: LocationPointModel(address: 'Hospital', placeName: 'Hospital'),
      status: RideStatus.driverAccepted,
    );
    container.read(rideRepositoryProvider.notifier).selectActiveRide(rideMissingDriverMeta);

    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          home: const ActiveRideCustomerScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Assigned Driver'), findsOneWidget);
    expect(find.text('Vehicle number unavailable'), findsOneWidget);
    expect(find.textContaining('Ramesh Shinde'), findsNothing);
    expect(find.textContaining('MH-25-AZ-4589'), findsNothing);
  });

  testWidgets(
      'CustomerHomeScreen never shows DemoData.demoCustomer active ride when session is unauthenticated',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(412, 915);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(() {
      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
    });

    final container = ProviderContainer();
    addTearDown(container.dispose);

    container.read(rideRepositoryProvider.notifier).createRideRequest(
          customer: DemoData.demoCustomer,
          pickup: const LocationPointModel(address: 'Bus Stand', placeName: 'Bus Stand'),
          destination: const LocationPointModel(address: 'Hospital', placeName: 'Hospital'),
        );

    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          home: const CustomerHomeScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.textContaining('Active Ride in Progress'), findsNothing);
  });

  testWidgets(
      'DriverHomeScreen and DriverDocumentsScreen show empty state instead of DemoData.demoDriver when unauthenticated',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      ProviderScope(
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          home: const DriverHomeScreen(enableDevSimulation: false),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Driver Profile Unavailable'), findsOneWidget);
    expect(find.textContaining('Ramesh Shinde'), findsNothing);
    expect(find.textContaining('MH-25-AZ-4589'), findsNothing);

    await tester.pumpWidget(
      ProviderScope(
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          home: const DriverDocumentsScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('KYC Status Unavailable'), findsOneWidget);
    expect(find.text('KYC Status: APPROVED'), findsNothing);
    expect(find.textContaining('Ramesh Shinde'), findsNothing);
    expect(find.textContaining('MH-25-AZ-4589'), findsNothing);
  });

  testWidgets(
      'PaymentScreen never shows ramesh.shinde@ybl when active ride or driver UPI ID is missing',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(412, 915);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(() {
      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
    });

    final container = ProviderContainer();
    addTearDown(container.dispose);

    // 1. No active ride
    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          home: const PaymentScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('No Active Ride Payment'), findsOneWidget);
    expect(find.textContaining('ramesh.shinde@ybl'), findsNothing);

    // 2. Active ride without driverUpiId
    container.read(currentUserProvider.notifier).login(DemoData.demoCustomer, persist: false);
    const rideWithoutUpi = RideModel(
      id: 'RIDE-NO-UPI',
      customerId: 'usr_cust_01',
      customerName: 'Aditya Patil',
      customerPhone: '9822012345',
      driverId: 'drv_03',
      driverName: 'Santosh Gaikwad',
      pickup: LocationPointModel(address: 'Bus Stand', placeName: 'Bus Stand'),
      destination: LocationPointModel(address: 'Hospital', placeName: 'Hospital'),
      suggestedFare: 45,
      finalFare: 45,
      status: RideStatus.rideCompleted,
    );
    container.read(rideRepositoryProvider.notifier).selectActiveRide(rideWithoutUpi);

    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          home: const PaymentScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('₹45'), findsOneWidget);
    expect(find.text('Driver UPI ID unavailable. Pay cash directly.'), findsOneWidget);
    expect(find.textContaining('ramesh.shinde@ybl'), findsNothing);
  });

  testWidgets(
      'ComplaintHistoryScreen and SubmitComplaintScreen never expose or submit under DemoData.demoCustomer when unauthenticated',
      (WidgetTester tester) async {
    final container = ProviderContainer();
    addTearDown(container.dispose);

    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          home: const ComplaintHistoryScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('No Complaints Submitted'), findsOneWidget);
    expect(find.text('Driver Delay'), findsNothing);

    final initialCount = container.read(complaintRepositoryProvider).length;

    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          home: const SubmitComplaintScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    await tester.tap(find.text('Fare & Billing'));
    await tester.pumpAndSettle();

    await tester.enterText(
      find.byType(TextField),
      'Trying to submit complaint without active session.',
    );
    await tester.pumpAndSettle();

    await tester.ensureVisible(find.byType(PrimaryButton));
    await tester.tap(find.byType(PrimaryButton));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 450));
    await tester.pumpAndSettle();

    expect(find.text('Please sign in to submit a complaint.'), findsOneWidget);
    expect(container.read(complaintRepositoryProvider).length, initialCount);
  });

  testWidgets(
      'Profile and Rides screens show empty/auth states without DemoData identities when unauthenticated',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(412, 915);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(() {
      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
    });

    final checks = <(Widget, String)>[
      (const CustomerProfileScreen(), 'Profile Unavailable'),
      (const CustomerRidesScreen(), 'No Ride History Yet'),
      (const DriverProfileScreen(), 'Driver Profile Unavailable'),
      (const DriverRidesScreen(), 'No Driver Trips Found'),
    ];

    for (final (screen, expectedEmptyText) in checks) {
      await tester.pumpWidget(
        ProviderScope(
          child: MaterialApp(
            theme: AppTheme.darkTheme,
            home: screen,
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text(expectedEmptyText), findsOneWidget);
      expect(find.textContaining('Aditya Patil'), findsNothing);
      expect(find.textContaining('9822012345'), findsNothing);
      expect(find.textContaining('Ramesh Shinde'), findsNothing);
      expect(find.textContaining('MH-25-AZ-4589'), findsNothing);
    }
  });
}
