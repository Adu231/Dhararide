import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:dharride/core/theme/app_colors.dart';
import 'package:dharride/core/theme/app_theme.dart';
import 'package:dharride/core/widgets/status_badge.dart';
import 'package:dharride/data/demo/demo_data.dart';
import 'package:dharride/data/models/enums.dart';
import 'package:dharride/data/session/session_manager.dart';
import 'package:dharride/features/auth/login_screen.dart';
import 'package:dharride/features/customer/customer_profile_screen.dart';
import 'package:dharride/features/customer/customer_rides_screen.dart';
import 'package:dharride/features/notifications/widgets/notification_card.dart';
import 'package:dharride/features/onboarding/onboarding_screen.dart';

Widget _wrapDark(Widget child) {
  return ProviderScope(
    child: MaterialApp(
      theme: AppTheme.lightTheme,
      darkTheme: AppTheme.darkTheme,
      themeMode: ThemeMode.dark,
      home: child,
    ),
  );
}

void main() {
  group('Dark Mode Contrast & Readability', () {
    testWidgets('OnboardingScreen uses light text on dark background', (tester) async {
      await tester.pumpWidget(_wrapDark(const OnboardingScreen()));
      await tester.pumpAndSettle();

      final skipText = tester.widget<Text>(find.text('Skip'));
      expect(skipText.style?.color, AppColors.darkTextSecondary);
    });

    testWidgets('LoginScreen renders DharRide heading in light color on dark surface', (tester) async {
      await tester.pumpWidget(_wrapDark(const LoginScreen()));
      await tester.pumpAndSettle();

      final heading = tester.widget<Text>(find.text('DharRide'));
      expect(heading.style?.color, AppColors.darkTextPrimary);
    });

    testWidgets('CustomerProfileScreen renders user name in light color on dark card', (tester) async {
      final container = ProviderContainer();
      addTearDown(container.dispose);
      container.read(currentUserProvider.notifier).login(DemoData.demoCustomer, persist: false);

      await tester.pumpWidget(
        UncontrolledProviderScope(
          container: container,
          child: MaterialApp(
            theme: AppTheme.lightTheme,
            darkTheme: AppTheme.darkTheme,
            themeMode: ThemeMode.dark,
            home: const CustomerProfileScreen(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final nameWidget = tester.widget<Text>(find.text(DemoData.demoCustomer.name));
      expect(nameWidget.style?.color, AppColors.darkTextPrimary);
    });

    testWidgets('CustomerRidesScreen and StatusBadge render readable dark-mode text', (tester) async {
      final container = ProviderContainer();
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

      expect(find.byType(StatusBadge), findsWidgets);
      final completedText = tester.widget<Text>(find.text('Ride Completed').first);
      expect(completedText.style?.color, isNot(Colors.white));
    });

    testWidgets('NotificationCard renders Ride Accepted heading in light color in Dark Mode', (tester) async {
      final notif = DemoData.demoNotifications.firstWhere(
        (n) => n.type == NotificationType.rideAccepted,
      );
      await tester.pumpWidget(
        _wrapDark(
          Scaffold(
            body: NotificationCard(
              notification: notif,
              role: UserRole.customer,
              isMr: false,
              onTap: () {},
              onDismiss: () {},
              onMarkAsRead: () {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final titleWidget = tester.widget<Text>(find.text('Ride Accepted!'));
      expect(titleWidget.style?.color, AppColors.darkTextPrimary);
    });
  });
}

