import 'package:dharride/core/brand/brand_config.dart';
import 'package:dharride/core/theme/app_colors.dart';
import 'package:dharride/core/theme/app_theme.dart';
import 'package:dharride/core/widgets/app_state_widgets.dart';
import 'package:dharride/data/models/enums.dart';
import 'package:dharride/data/repositories/notification_repository.dart';
import 'package:dharride/data/session/session_manager.dart';
import 'package:dharride/features/auth/register_screen.dart';
import 'package:dharride/features/customer/customer_notifications_screen.dart';
import 'package:dharride/features/notifications/notification_settings_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  testWidgets(
      'RegisterScreen & OTP modal adapt surfaces and text cleanly in Dark Mode',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(412, 915);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(() {
      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
    });

    await tester.pumpWidget(
      ProviderScope(
        child: MaterialApp(
          theme: AppTheme.darkTheme,
          home: const RegisterScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    final scaffold = tester.widgetList<Scaffold>(find.byType(Scaffold)).last;
    expect(scaffold.backgroundColor, AppTheme.darkTheme.scaffoldBackgroundColor);

    final docsHeading = tester.widget<Text>(
      find.text('Required Verification Documents (6)'),
    );
    expect(docsHeading.style?.color, isNot(BrandConfig.textPrimaryBlack));

    final consentTitle = tester.widget<Text>(
      find.text('Document Submission & Verification Consent'),
    );
    expect(consentTitle.style?.color, isNot(BrandConfig.textPrimaryBlack));

    // Enter valid mobile number and open OTP bottom sheet in Dark Mode without backend hook
    await tester.enterText(
      find.widgetWithText(TextField, 'Mobile Number'),
      '9822012345',
    );
    await tester.ensureVisible(find.text('Verify'));
    await tester.tap(find.text('Verify'));
    await tester.pumpAndSettle();

    final otpTitle = tester.widget<Text>(find.text('Verify OTP'));
    expect(otpTitle.style?.color, AppColors.darkTextPrimary);
    expect(find.text('1234'), findsNothing);
    expect(find.text('Verification Service Unavailable'), findsOneWidget);
    expect(find.text('OTP sent to +91 9822012345'), findsNothing);

    await tester.tap(find.text('Close'));
    await tester.pumpAndSettle();
    expect(find.text('OTP Verified'), findsNothing);

    // With a verification callback wired in Dark Mode, OTP modal adapts text and verifies entered OTP
    await tester.pumpWidget(
      ProviderScope(
        child: MaterialApp(
          theme: AppTheme.darkTheme,
          home: RegisterScreen(
            onVerifyOtp: (phone, otp) async => otp == '4829'
                ? RegistrationOtpVerificationStatus.verified
                : RegistrationOtpVerificationStatus.incorrectOtp,
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    await tester.enterText(
      find.widgetWithText(TextField, 'Mobile Number'),
      '9822012345',
    );
    await tester.ensureVisible(find.text('Verify'));
    await tester.tap(find.text('Verify'));
    await tester.pumpAndSettle();

    expect(find.text('Enter 4-digit OTP sent to +91 9822012345'), findsOneWidget);
    final sheetOtpField = tester.widget<TextField>(find.byType(TextField).last);
    expect(sheetOtpField.controller?.text, isEmpty);

    await tester.enterText(find.byType(TextField).last, '4829');
    await tester.tap(find.text('Confirm OTP'));
    await tester.pumpAndSettle();
    expect(find.text('OTP Verified'), findsOneWidget);
  });

  testWidgets(
      'NotificationSettingsScreen banner text uses readable contrast in Dark Mode',
      (WidgetTester tester) async {
    final container = ProviderContainer();
    addTearDown(container.dispose);

    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: MaterialApp(
          theme: AppTheme.darkTheme,
          home: const NotificationSettingsScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    final hubTitle = tester.widget<Text>(find.text('Dharashiv Notification Hub'));
    expect(hubTitle.style?.color, AppColors.darkTextPrimary);
    expect(hubTitle.style?.color, isNot(BrandConfig.textPrimaryBlack));

    final hubDesc = tester.widget<Text>(
      find.text(
        'Customize alerts for ride progress, arrival, and local auto bookings.',
      ),
    );
    expect(hubDesc.style?.color, AppColors.darkTextSecondary);
    expect(hubDesc.style?.color, isNot(AppColors.textSecondary));

    // Verify Marathi mode renders cleanly in Dark Mode too
    container.read(languageProvider.notifier).setLanguage(AppLanguage.marathi);
    await tester.pumpAndSettle();
    expect(find.text('धाराशिव सूचना केंद्र'), findsOneWidget);
  });

  testWidgets(
      'CustomerNotificationsScreen scrolls safely without overflow on compact 360x520 viewports',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(360, 520);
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

    expect(find.byType(RefreshIndicator), findsOneWidget);
    expect(find.byType(CustomScrollView), findsOneWidget);

    final verticalScrollable = find.byWidgetPredicate(
      (w) => w is Scrollable && w.axisDirection == AxisDirection.down,
    );

    // Loading state renders AppSkeletonList without compact overflow
    container.read(notificationRepositoryProvider.notifier).setLoading(true);
    await tester.pump();
    await tester.scrollUntilVisible(
      find.byType(AppSkeletonList),
      250,
      scrollable: verticalScrollable,
    );
    expect(find.byType(AppSkeletonList), findsOneWidget);

    // Error/offline state renders AppErrorRetryState and Retry remains reachable
    container.read(notificationRepositoryProvider.notifier).setLoadError(
          'Offline on compact device.',
          isOffline: true,
        );
    await tester.pump();
    await tester.scrollUntilVisible(
      find.text('Retry'),
      250,
      scrollable: verticalScrollable,
    );
    expect(find.byType(AppErrorRetryState), findsOneWidget);

    await tester.tap(find.text('Retry'));
    await tester.pump();
    expect(find.byType(AppSkeletonList), findsOneWidget);

    await tester.pump(const Duration(milliseconds: 400));
    await tester.pumpAndSettle();
    expect(find.byType(AppErrorRetryState), findsNothing);

    // Empty state renders cleanly without overflow
    container.read(notificationRepositoryProvider.notifier).clearAll();
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(
      find.text('No notifications yet'),
      200,
      scrollable: verticalScrollable,
    );
    expect(find.text('No notifications yet'), findsOneWidget);
  });
}
