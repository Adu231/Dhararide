import 'package:dharride/core/theme/app_theme.dart';
import 'package:dharride/core/widgets/app_state_widgets.dart';
import 'package:dharride/data/demo/demo_data.dart';
import 'package:dharride/data/models/complaint_model.dart';
import 'package:dharride/data/models/enums.dart';
import 'package:dharride/data/repositories/complaint_repository.dart';
import 'package:dharride/data/session/session_manager.dart';
import 'package:dharride/features/common/legal_policies_screen.dart';
import 'package:dharride/features/driver/driver_documents_screen.dart';
import 'package:dharride/features/support/complaint_history_screen.dart';
import 'package:dharride/features/support/faq_screen.dart';
import 'package:dharride/features/support/help_support_screen.dart';
import 'package:dharride/features/support/submit_complaint_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  testWidgets('HelpSupportScreen renders support options cleanly',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      ProviderScope(
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          home: const HelpSupportScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Help & Support'), findsOneWidget);
    expect(find.text('Frequently Asked Questions (FAQ)'), findsOneWidget);
    expect(find.text('Submit Complaint'), findsOneWidget);
    expect(find.text('Report an Issue'), findsOneWidget);
    expect(find.text('Complaint History & Status'), findsOneWidget);
    expect(find.text('Privacy Policy & Terms'), findsOneWidget);
  });

  testWidgets('FaqScreen searches and shows empty state when no match',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      ProviderScope(
        child: MaterialApp(
          theme: AppTheme.darkTheme,
          home: const FaqScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Frequently Asked Questions'), findsOneWidget);
    expect(
      find.text('Does DharRide charge any platform commission?'),
      findsOneWidget,
    );

    await tester.enterText(find.byType(TextField), 'zzzznonexistent');
    await tester.pumpAndSettle();

    expect(find.text('No matching questions'), findsOneWidget);
  });

  testWidgets('ComplaintHistoryScreen renders demo complaint & status',
      (WidgetTester tester) async {
    final container = ProviderContainer();
    addTearDown(container.dispose);
    container.read(currentUserProvider.notifier).login(DemoData.demoCustomer, persist: false);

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

    expect(find.text('Complaint History'), findsOneWidget);
    expect(find.text('Driver Delay'), findsOneWidget);
    expect(find.text('Resolved'), findsOneWidget);
  });

  test('ComplaintRepositoryNotifier stores submitted complaints locally', () {
    final container = ProviderContainer();
    addTearDown(container.dispose);

    final repo = container.read(complaintRepositoryProvider.notifier);
    final created = repo.submitComplaint(
      userId: 'usr_cust_01',
      userName: 'Aditya Patil',
      userRole: UserRole.customer,
      rideId: 'RIDE-9018',
      category: 'Fare & Billing',
      description: 'Sample complaint description for testing.',
    );

    expect(created.id.startsWith('CMP-'), isTrue);
    expect(created.status, equals(ComplaintStatus.open));
    expect(
      repo.getComplaintsForUser('usr_cust_01').any((c) => c.id == created.id),
      isTrue,
    );
  });

  testWidgets('SubmitComplaintScreen disables button until category and description provided',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      ProviderScope(
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          home: const SubmitComplaintScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Select Category *'), findsOneWidget);
    final btn = tester.widget<ElevatedButton>(find.byType(ElevatedButton));
    expect(btn.onPressed, isNull);
  });

  testWidgets('LegalPoliciesScreen & DriverDocumentsScreen render cleanly',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      ProviderScope(
        child: MaterialApp(
          theme: AppTheme.darkTheme,
          home: const LegalPoliciesScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Privacy Policy'), findsOneWidget);
    expect(find.text('Terms & Conditions'), findsOneWidget);

    final driverContainer = ProviderContainer();
    addTearDown(driverContainer.dispose);
    driverContainer.read(currentDriverProvider.notifier).setDriver(DemoData.demoDriver);

    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: driverContainer,
        child: MaterialApp(
          theme: AppTheme.darkTheme,
          home: const DriverDocumentsScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('KYC Status'), findsOneWidget);
    expect(find.text('KYC Status: APPROVED'), findsOneWidget);
    expect(find.text('Aadhaar Card – Front Side'), findsNothing);
  });

  testWidgets('Shared UI state widgets render in Dark Mode',
      (WidgetTester tester) async {
    var retried = false;
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.darkTheme,
        home: Scaffold(
          body: SingleChildScrollView(
            child: Column(
              children: [
                const AppSkeletonList(itemCount: 2),
                const AppSkeletonProfile(),
                AppErrorRetryState(
                  isOffline: true,
                  title: 'No Internet',
                  message: 'Please reconnect',
                  retryLabel: 'Retry',
                  onRetry: () => retried = true,
                ),
                const FindingDriversRadar(
                  size: 120,
                  centerChild: Icon(Icons.electric_rickshaw),
                ),
              ],
            ),
          ),
        ),
      ),
    );
    await tester.pump();
    await tester.ensureVisible(find.text('Retry'));
    await tester.tap(find.text('Retry'));
    expect(retried, isTrue);
  });

  test('ComplaintModel round-trips JSON with canonical statuses and legacy inProgress alias', () {
    const complaint = ComplaintModel(
      id: 'CMP-500',
      userId: 'usr_cust_01',
      userName: 'Aditya Patil',
      userRole: UserRole.customer,
      rideId: 'RIDE-9021',
      category: 'Fare & Billing',
      description: 'Sample billing check.',
      status: ComplaintStatus.inReview,
      adminNotes: 'Checking receipt',
      createdAt: '2026-12-01',
    );

    final json = complaint.toJson();
    expect(json['status'], 'inReview');
    expect((json['createdAt'] as String).endsWith('Z'), isTrue);

    final parsed = ComplaintModel.fromJson(json);
    expect(parsed.status, ComplaintStatus.inReview);
    expect(parsed.adminNotes, 'Checking receipt');

    final legacyParsed = ComplaintModel.fromJson({
      ...json,
      'status': 'inProgress',
    });
    expect(legacyParsed.status, ComplaintStatus.inReview);

    final closedParsed = ComplaintModel.fromJson({
      ...json,
      'status': 'closed',
    });
    expect(closedParsed.status, ComplaintStatus.closed);
  });
}

