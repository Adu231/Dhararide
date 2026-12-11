import 'package:dharride/core/theme/app_theme.dart';
import 'package:dharride/data/demo/demo_data.dart';
import 'package:dharride/data/models/driver_model.dart';
import 'package:dharride/data/models/enums.dart';
import 'package:dharride/data/repositories/driver_repository.dart';
import 'package:dharride/data/repositories/user_repository.dart';
import 'package:dharride/data/session/session_manager.dart';
import 'package:dharride/features/driver/driver_documents_screen.dart';
import 'package:dharride/features/driver/driver_edit_profile_screen.dart';
import 'package:dharride/features/driver/driver_profile_screen.dart';
import 'package:dharride/features/driver/pending_approval_screen.dart';
import 'package:dharride/features/support/help_support_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

DriverDocuments _sampleDriverDocuments() {
  final doc = DriverDocumentItem(
    type: DocumentType.aadhaarFront,
    fileName: 'secret_aadhaar_front.jpg',
    fileSizeBytes: 204800,
    uploadedAt: DateTime(2026, 10, 1),
    isMasked: true,
    secureStorageKey: 'secure_storage://drivers/9822011111/secret_aadhaar_front.jpg',
  );
  return DriverDocuments(
    aadhaarFront: doc,
    aadhaarBack: doc,
    drivingLicenceFront: doc,
    drivingLicenceBack: doc,
    rcBook: doc,
    driverPhoto: doc,
    documentConsentGiven: true,
  );
}

void main() {
  group('Driver Profile Edit & Strict Access Controls', () {
    testWidgets(
        'Driver can edit ONLY display name while phone, vehicle, and KYC remain restricted',
        (WidgetTester tester) async {
      tester.view.physicalSize = const Size(412, 915);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(() {
        tester.view.resetPhysicalSize();
        tester.view.resetDevicePixelRatio();
      });

      final container = ProviderContainer();
      addTearDown(container.dispose);

      final seededDriver = DemoData.demoDriver.copyWith(
        documents: _sampleDriverDocuments(),
      );
      container.read(currentUserProvider.notifier).login(
            DemoData.demoDriverUser,
            persist: false,
          );
      container.read(currentDriverProvider.notifier).setDriver(seededDriver);

      await tester.pumpWidget(
        UncontrolledProviderScope(
          container: container,
          child: MaterialApp(
            theme: AppTheme.darkTheme,
            home: const DriverProfileScreen(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Profile displays driver details + Edit Profile + Read-only vehicle + Help link
      expect(find.text(seededDriver.name), findsOneWidget);
      expect(find.text('Edit Profile'), findsOneWidget);
      expect(find.text('Approved'), findsOneWidget);
      expect(find.text('Request Correction via Help & Support'), findsOneWidget);

      // Zero document filenames/previews/download buttons anywhere in Driver Profile
      expect(find.text('secret_aadhaar_front.jpg'), findsNothing);
      expect(find.text('Aadhaar Card – Front Side'), findsNothing);
      expect(find.text('Download'), findsNothing);

      // Open Driver Edit Profile
      await tester.tap(find.text('Edit Profile'));
      await tester.pumpAndSettle();
      expect(find.byType(DriverEditProfileScreen), findsOneWidget);

      // Strictly ONE editable TextFormField (display name only)
      expect(find.byType(TextFormField), findsOneWidget);

      // Mobile number & vehicle details are visible and marked Read-only
      expect(find.text(seededDriver.phone), findsOneWidget);
      expect(find.text(seededDriver.autoNumber), findsOneWidget);
      expect(find.text('Read-only'), findsNWidgets(2));
      expect(find.text('Approved'), findsOneWidget);

      // KYC documents, filenames, and view/download controls are completely inaccessible
      expect(find.text('secret_aadhaar_front.jpg'), findsNothing);
      expect(find.text('Aadhaar Card – Front Side'), findsNothing);
      expect(find.text('Driving Licence – Front Side'), findsNothing);
      expect(find.text('Vehicle RC Book'), findsNothing);
      expect(find.text('Download'), findsNothing);
      expect(find.text('Preview'), findsNothing);

      // Validation error in English & Marathi
      await tester.enterText(find.byType(TextFormField), '   ');
      await tester.ensureVisible(find.text('Save Changes'));
      await tester.tap(find.text('Save Changes'));
      await tester.pumpAndSettle();
      expect(find.text('Name is required'), findsOneWidget);
      expect(
        find.text('Please fix the name validation error before saving.'),
        findsOneWidget,
      );

      container.read(languageProvider.notifier).setLanguage(AppLanguage.marathi);
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextFormField), 'Driver@123');
      await tester.ensureVisible(find.text('बदल जतन करा'));
      await tester.tap(find.text('बदल जतन करा'));
      await tester.pumpAndSettle();
      expect(
        find.text('कृपया नावामध्ये फक्त वैध अक्षरे आणि स्पेस वापरा'),
        findsOneWidget,
      );

      // Help & Support link opens HelpSupportScreen cleanly
      await tester.ensureVisible(
        find.text('मदत व साहाय्य द्वारे दुरुस्ती विनंती करा'),
      );
      await tester.tap(find.text('मदत व साहाय्य द्वारे दुरुस्ती विनंती करा'));
      await tester.pumpAndSettle();
      expect(find.byType(HelpSupportScreen), findsOneWidget);

      // Return to DriverEditProfileScreen and verify Cancel keeps original name
      Navigator.of(tester.element(find.byType(HelpSupportScreen))).pop();
      await tester.pumpAndSettle();
      container.read(languageProvider.notifier).setLanguage(AppLanguage.english);
      await tester.pumpAndSettle();

      await tester.ensureVisible(find.text('Cancel'));
      await tester.tap(find.text('Cancel'));
      await tester.pumpAndSettle();
      expect(find.byType(DriverEditProfileScreen), findsNothing);
      expect(container.read(currentDriverProvider)?.name, seededDriver.name);

      // Re-open Edit Profile and save normalized display name
      await tester.ensureVisible(find.text('Edit Profile'));
      await tester.tap(find.text('Edit Profile'));
      await tester.pumpAndSettle();

      await tester.enterText(find.byType(TextFormField), '  Vikram   Jadhav ');
      await tester.ensureVisible(find.text('Save Changes'));
      await tester.tap(find.text('Save Changes'));
      await tester.pump(const Duration(milliseconds: 50));
      expect(find.byType(CircularProgressIndicator), findsOneWidget);

      await tester.pump(const Duration(milliseconds: 250));
      await tester.pumpAndSettle();

      expect(find.byType(DriverEditProfileScreen), findsNothing);
      expect(find.text('Vikram Jadhav'), findsOneWidget);
      expect(find.text('Profile updated successfully'), findsOneWidget);

      // Verify state updated ONLY name while phone, autoNumber, KYC & documents are untouched
      final updatedDriver = container.read(currentDriverProvider)!;
      expect(updatedDriver.name, 'Vikram Jadhav');
      expect(updatedDriver.phone, seededDriver.phone);
      expect(updatedDriver.autoNumber, seededDriver.autoNumber);
      expect(updatedDriver.verificationStatus, DriverVerificationStatus.approved);
      expect(updatedDriver.documents?.uploadedCount, 6);

      final updatedUser = container.read(currentUserProvider)!;
      expect(updatedUser.name, 'Vikram Jadhav');
      expect(updatedUser.phone, seededDriver.phone);

      final repoDriver = container
          .read(driverRepositoryProvider)
          .firstWhere((d) => d.id == seededDriver.id);
      expect(repoDriver.name, 'Vikram Jadhav');
      expect(repoDriver.autoNumber, seededDriver.autoNumber);

      final repoUser = container
          .read(userRepositoryProvider)
          .firstWhere((u) => u.id == seededDriver.userId);
      expect(repoUser.name, 'Vikram Jadhav');
    });

    testWidgets(
        'DriverDocumentsScreen and PendingApprovalScreen show status-only KYC and never expose documents',
        (WidgetTester tester) async {
      tester.view.physicalSize = const Size(412, 915);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(() {
        tester.view.resetPhysicalSize();
        tester.view.resetDevicePixelRatio();
      });

      final container = ProviderContainer();
      addTearDown(container.dispose);

      for (final status in DriverVerificationStatus.values) {
        final driverWithDocs = DemoData.demoDriver.copyWith(
          verificationStatus: status,
          documents: _sampleDriverDocuments(),
        );
        container.read(currentDriverProvider.notifier).setDriver(driverWithDocs);

        await tester.pumpWidget(
          UncontrolledProviderScope(
            container: container,
            child: MaterialApp(
              theme: AppTheme.lightTheme,
              home: const DriverDocumentsScreen(),
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(
          find.text('KYC Status: ${status.name.toUpperCase()}'),
          findsOneWidget,
        );
        expect(find.text('secret_aadhaar_front.jpg'), findsNothing);
        expect(find.text('Aadhaar Card – Front Side'), findsNothing);
        expect(find.text('Vehicle RC Book'), findsNothing);
        expect(find.text('Download'), findsNothing);
        expect(find.text('Request Correction via Help & Support'), findsOneWidget);
      }

      // Verify PendingApprovalScreen also hides all document items/previews
      await tester.pumpWidget(
        UncontrolledProviderScope(
          container: container,
          child: MaterialApp(
            theme: AppTheme.darkTheme,
            home: const PendingApprovalScreen(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Aadhaar Card – Front Side'), findsNothing);
      expect(find.text('Driving Licence – Front Side'), findsNothing);
      expect(find.text('Vehicle RC Book'), findsNothing);
      expect(find.text('secret_aadhaar_front.jpg'), findsNothing);
      expect(find.text('Request Correction via Help & Support'), findsOneWidget);
    });
  });
}

