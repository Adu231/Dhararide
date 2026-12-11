import 'package:dharride/core/localization/app_strings.dart';
import 'package:dharride/core/theme/app_theme.dart';
import 'package:dharride/data/demo/demo_data.dart';
import 'package:dharride/data/models/enums.dart';
import 'package:dharride/data/repositories/user_repository.dart';
import 'package:dharride/data/session/session_manager.dart';
import 'package:dharride/features/customer/customer_edit_profile_screen.dart';
import 'package:dharride/features/customer/customer_profile_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('CustomerNameValidator', () {
    final en = AppStrings(AppLanguage.english);
    final mr = AppStrings(AppLanguage.marathi);

    test('normalizes leading, trailing, and repeated spaces', () {
      expect(
        CustomerNameValidator.normalize('   Aditya   Patil   '),
        'Aditya Patil',
      );
    });

    test('rejects empty, short, invalid, and overly long names in EN & MR', () {
      expect(CustomerNameValidator.validate('   ', strings: en), en.nameRequiredError);
      expect(CustomerNameValidator.validate('   ', strings: mr), mr.nameRequiredError);

      expect(CustomerNameValidator.validate('A', strings: en), en.nameTooShortError);
      expect(CustomerNameValidator.validate('अ', strings: mr), mr.nameTooShortError);

      expect(CustomerNameValidator.validate('User@123', strings: en), en.nameInvalidError);
      expect(CustomerNameValidator.validate('नाव123', strings: mr), mr.nameInvalidError);

      final longName = List.filled(55, 'a').join();
      expect(CustomerNameValidator.validate(longName, strings: en), en.nameTooLongError);
      expect(CustomerNameValidator.validate(longName, strings: mr), mr.nameTooLongError);
    });

    test('accepts valid English and Marathi names with matras', () {
      expect(CustomerNameValidator.validate('Aditya Patil', strings: en), isNull);
      expect(CustomerNameValidator.validate("R. K. D'Souza", strings: en), isNull);
      expect(CustomerNameValidator.validate('आदित्य पाटील', strings: mr), isNull);
      expect(CustomerNameValidator.validate('सुप्रिया शिंदे', strings: mr), isNull);
    });
  });

  group('Customer Edit Profile Flow', () {
    testWidgets('validates EN/MR, cancels safely, and updates name everywhere',
        (WidgetTester tester) async {
      tester.view.physicalSize = const Size(412, 915);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(() {
        tester.view.resetPhysicalSize();
        tester.view.resetDevicePixelRatio();
      });

      final container = ProviderContainer();
      addTearDown(container.dispose);

      container
          .read(currentUserProvider.notifier)
          .login(DemoData.demoCustomer, persist: false);

      await tester.pumpWidget(
        UncontrolledProviderScope(
          container: container,
          child: MaterialApp(
            theme: AppTheme.darkTheme,
            home: const CustomerProfileScreen(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Edit Profile'), findsOneWidget);
      expect(find.text(DemoData.demoCustomer.name), findsOneWidget);

      // Open Edit Profile
      await tester.tap(find.text('Edit Profile'));
      await tester.pumpAndSettle();

      expect(find.byType(CustomerEditProfileScreen), findsOneWidget);
      expect(find.text(DemoData.demoCustomer.phone), findsOneWidget);
      expect(find.text('Read-only'), findsOneWidget);

      // Only one editable TextFormField (display name); mobile is read-only
      expect(find.byType(TextFormField), findsOneWidget);

      // 1. Empty name validation error (English)
      await tester.enterText(find.byType(TextFormField), '   ');
      await tester.ensureVisible(find.text('Save Changes'));
      await tester.tap(find.text('Save Changes'));
      await tester.pumpAndSettle();
      expect(
        find.text('Please fix the name validation error before saving.'),
        findsOneWidget,
      );
      expect(find.text('Name is required'), findsOneWidget);

      // 2. Marathi validation error
      container.read(languageProvider.notifier).setLanguage(AppLanguage.marathi);
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextFormField), 'R@mesh1');
      await tester.ensureVisible(find.text('बदल जतन करा'));
      await tester.tap(find.text('बदल जतन करा'));
      await tester.pumpAndSettle();
      expect(
        find.text('कृपया नावामध्ये फक्त वैध अक्षरे आणि स्पेस वापरा'),
        findsOneWidget,
      );

      // Switch back to English and test Cancel does not change name
      container.read(languageProvider.notifier).setLanguage(AppLanguage.english);
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.text('Cancel'));
      await tester.tap(find.text('Cancel'));
      await tester.pumpAndSettle();
      expect(find.byType(CustomerEditProfileScreen), findsNothing);
      expect(
        container.read(currentUserProvider)?.name,
        DemoData.demoCustomer.name,
      );

      // 3. Re-open Edit Profile and save valid normalized name
      await tester.ensureVisible(find.text('Edit Profile'));
      await tester.tap(find.text('Edit Profile'));
      await tester.pumpAndSettle();

      await tester.enterText(
        find.byType(TextFormField),
        '   Rohan   Kulkarni  ',
      );
      await tester.ensureVisible(find.text('Save Changes'));
      await tester.tap(find.text('Save Changes'));
      await tester.pump(const Duration(milliseconds: 50));

      // Saving/loading indicator state visible before completion
      expect(find.byType(CircularProgressIndicator), findsOneWidget);

      await tester.pump(const Duration(milliseconds: 250));
      await tester.pumpAndSettle();

      // Returned to CustomerProfileScreen with updated name, unchanged phone, & feedback
      expect(find.byType(CustomerEditProfileScreen), findsNothing);
      expect(find.text('Rohan Kulkarni'), findsOneWidget);
      expect(find.text('Profile updated successfully'), findsOneWidget);

      final updatedUser = container.read(currentUserProvider);
      expect(updatedUser?.name, 'Rohan Kulkarni');
      expect(updatedUser?.phone, DemoData.demoCustomer.phone);

      final repoCustomer = container
          .read(userRepositoryProvider)
          .firstWhere((u) => u.id == DemoData.demoCustomer.id);
      expect(repoCustomer.name, 'Rohan Kulkarni');
      expect(repoCustomer.phone, DemoData.demoCustomer.phone);
    });
  });
}

