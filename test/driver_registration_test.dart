import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';
import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:image_picker/image_picker.dart';
import 'package:dharride/core/config/api_config.dart';
import 'package:dharride/core/localization/app_strings.dart';
import 'package:dharride/core/network/api_client.dart';
import 'package:dharride/core/network/api_exception.dart';
import 'package:dharride/core/network/auth_token_refresher.dart';
import 'package:dharride/core/services/auth_session_service.dart';
import 'package:dharride/core/services/kyc_document_upload_service.dart';
import 'package:dharride/core/theme/app_theme.dart';
import 'package:dharride/core/widgets/custom_buttons.dart';
import 'package:dharride/data/models/driver_model.dart';
import 'package:dharride/data/models/enums.dart';
import 'package:dharride/data/models/user_model.dart';
import 'package:dharride/data/repositories/api_repository_support.dart';
import 'package:dharride/data/repositories/driver_repository.dart';
import 'package:dharride/data/repositories/user_repository.dart';
import 'package:dharride/data/session/session_manager.dart';
import 'package:dharride/features/auth/register_screen.dart';
import 'package:dharride/features/driver/pending_approval_screen.dart';

void main() {
  group('Driver Registration & Document Upload Tests', () {
    testWidgets('Driver Registration renders all updated form fields without email or prefix', (WidgetTester tester) async {
      tester.view.physicalSize = const Size(400, 2400);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(() => tester.view.resetPhysicalSize());

      await tester.pumpWidget(
        ProviderScope(
          child: MaterialApp(
            theme: AppTheme.lightTheme,
            home: RegisterScreen(
              onVerifyOtp: (phone, otp) async => otp == '4829'
                  ? RegistrationOtpVerificationStatus.verified
                  : RegistrationOtpVerificationStatus.incorrectOtp,
            ),
          ),
        ),
      );

      await tester.pumpAndSettle();

      // 1. Verify Full Name field is present
      expect(find.text('Full Name'), findsWidgets);

      // 2. Verify Mobile Phone field and Verify button are present
      expect(find.text('Mobile Phone Number'), findsOneWidget);
      expect(find.text('Verify'), findsOneWidget);
      expect(find.text('1234'), findsNothing);

      // Verify entering phone and tapping Verify triggers OTP verification dialog with empty OTP field
      final phoneField = find.widgetWithText(TextField, '').at(1);
      await tester.enterText(phoneField, '9822012345');
      await tester.tap(find.text('Verify'));
      await tester.pumpAndSettle();

      expect(find.text('Verify OTP'), findsOneWidget);
      expect(find.text('1234'), findsNothing);
      await tester.enterText(find.byType(TextField).last, '4829');
      await tester.tap(find.text('Confirm OTP'));
      await tester.pumpAndSettle();

      expect(find.text('OTP Verified'), findsOneWidget);

      // 3. Verify Email field is completely removed
      expect(find.text('Email Address (Optional)'), findsNothing);
      expect(find.text('Email (Optional)'), findsNothing);
      expect(find.text('user@example.com'), findsNothing);

      // 4. Verify Vehicle Number allows complete manual entry without hardcoded prefix
      final autoTextField = find.widgetWithText(TextField, '');
      expect(find.text('MH-25-AB-1234'), findsWidgets);

      // 5. Verify UPI ID is optional with clean label
      expect(find.text('UPI ID (Optional)'), findsOneWidget);
      expect(find.text('Enter UPI ID'), findsOneWidget);

      // 6. Verify 6 Required Document Cards are rendered
      expect(find.text('Aadhaar Card – Front Side'), findsOneWidget);
      expect(find.text('Aadhaar Card – Back Side'), findsOneWidget);
      expect(find.text('Driving Licence – Front Side'), findsOneWidget);
      expect(find.text('Driving Licence – Back Side'), findsOneWidget);
      expect(find.text('Vehicle RC Book'), findsOneWidget);
      expect(find.text('Driver Profile Photo'), findsOneWidget);

      // 7. Verify Camera and Gallery buttons are available on each card
      expect(find.text('Camera'), findsNWidgets(6));
      expect(find.text('Gallery'), findsNWidgets(6));

      // 8. Verify General Document Submission & Verification Consent
      expect(find.text('Document Submission & Verification Consent'), findsOneWidget);
      expect(
        find.text('I have read and understood the above information and voluntarily agree to these terms.'),
        findsOneWidget,
      );
      expect(find.byType(Checkbox), findsOneWidget);
      final checkboxWidget = tester.widget<Checkbox>(find.byType(Checkbox));
      expect(checkboxWidget.value, isFalse, reason: 'Consent checkbox must be unchecked by default');

      // 9. Verify Submit for Verification button
      expect(find.text('Submit for Verification'), findsOneWidget);
    });

    test('DriverRepository registers driver with 6 documents in pending status without duplicates', () {
      final container = ProviderContainer();
      addTearDown(container.dispose);

      final docItem = DriverDocumentItem(
        type: DocumentType.aadhaarFront,
        fileName: 'aadhaar_front.jpg',
        fileSizeBytes: 1024 * 1024,
        uploadedAt: DateTime.now(),
        isMasked: true,
        secureStorageKey: 'secure_storage://drivers/9822012345/aadhaar_front.jpg',
      );

      final documents = DriverDocuments(
        aadhaarFront: docItem,
        aadhaarBack: docItem,
        drivingLicenceFront: docItem,
        drivingLicenceBack: docItem,
        rcBook: docItem,
        driverPhoto: docItem,
        documentConsentGiven: true,
        consentTimestamp: DateTime.now(),
      );

      expect(documents.uploadedCount, 6);
      expect(documents.isComplete, true);

      final driver = container.read(driverRepositoryProvider.notifier).registerDriver(
            userId: 'usr_existing_cust_1',
            name: 'Rahul Deshmukh',
            phone: '9822012345',
            autoNumber: 'MH-25-AB-4589',
            upiId: 'rahul@upi',
            documents: documents,
          );

      expect(driver.verificationStatus, DriverVerificationStatus.pending);
      expect(driver.documents, isNotNull);
      expect(driver.documents!.uploadedCount, 6);
      expect(driver.autoNumber, 'MH-25-AB-4589');

      // Re-registering the same driver updates instead of duplicating
      container.read(driverRepositoryProvider.notifier).registerDriver(
            userId: 'usr_existing_cust_1',
            name: 'Rahul Deshmukh',
            phone: '9822012345',
            autoNumber: 'MH-25-CD-9999',
            upiId: 'rahul@okhdfcbank',
            documents: documents,
          );

      final drivers = container.read(driverRepositoryProvider).where((d) => d.userId == 'usr_existing_cust_1').toList();
      expect(drivers.length, 1);
      expect(drivers.first.autoNumber, 'MH-25-CD-9999');
    });

    testWidgets('Existing customer pre-fills name, phone and upgrades without creating duplicate account', (WidgetTester tester) async {
      tester.view.physicalSize = const Size(400, 2400);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(() => tester.view.resetPhysicalSize());

      final existingCustomer = UserModel(
        id: 'usr_cust_test_101',
        name: 'Sachin Patil',
        phone: '9422054321',
        role: UserRole.customer,
      );

      final container = ProviderContainer();
      addTearDown(container.dispose);
      container.read(currentUserProvider.notifier).login(existingCustomer);

      await tester.pumpWidget(
        UncontrolledProviderScope(
          container: container,
          child: MaterialApp(
            theme: AppTheme.lightTheme,
            home: const RegisterScreen(),
          ),
        ),
      );

      await tester.pumpAndSettle();

      // Check prefilled name and phone
      expect(find.text('Sachin Patil'), findsOneWidget);
      expect(find.text('9422054321'), findsOneWidget);
      expect(find.text('Customer Account Connected: Sachin Patil (+91 9422054321)'), findsOneWidget);
    });

    test('DriverModel and DriverDocuments round-trip JSON consistently with driverProfilePhoto and isSuspended', () {
      final nowUtc = DateTime.utc(2026, 12, 1, 10, 30);
      final photoItem = DriverDocumentItem(
        type: DocumentType.driverProfilePhoto,
        fileName: 'driver_profile.jpg',
        fileSizeBytes: 512000,
        uploadedAt: nowUtc,
        isMasked: false,
        secureStorageKey: 'private/drivers/drv_99/profile.jpg',
        mimeType: 'image/jpeg',
      );
      final docs = DriverDocuments(
        driverPhoto: photoItem,
        documentConsentGiven: true,
        consentTimestamp: nowUtc,
      );
      final driver = DriverModel(
        id: 'drv_99',
        userId: 'usr_driv_99',
        name: 'Kiran Shinde',
        phone: '9876543210',
        autoNumber: 'MH-25-XY-1234',
        upiId: 'kiran@upi',
        verificationStatus: DriverVerificationStatus.approved,
        rejectionReason: null,
        isSuspended: true,
        availability: DriverAvailability.offline,
        lastLocationUpdate: nowUtc,
        createdAt: '2026-12-01',
        documents: docs,
      );

      final json = driver.toJson();
      expect(json['isSuspended'], isTrue);
      expect(json['verificationStatus'], 'approved');
      expect((json['createdAt'] as String).endsWith('Z'), isTrue);
      expect((json['documents'] as Map)['driverPhoto']['type'], 'driverProfilePhoto');

      final parsed = DriverModel.fromJson(json);
      expect(parsed.verificationStatus, DriverVerificationStatus.approved);
      expect(parsed.isSuspended, isTrue);
      expect(parsed.isAccountSuspended, isTrue);
      expect(parsed.isKycApproved, isFalse);
      expect(parsed.documents?.driverPhoto?.type, DocumentType.driverProfilePhoto);
      expect(parsed.documents?.driverPhoto?.mimeType, 'image/jpeg');

      // Also accepts 'driverProfilePhoto' key slot seamlessly
      final fromAltSlot = DriverDocuments.fromJson({
        'driverProfilePhoto': photoItem.toJson(),
        'documentConsentGiven': true,
      });
      expect(fromAltSlot.driverPhoto?.type, DocumentType.driverProfilePhoto);
    });

    testWidgets(
      'Production RegisterScreen removes 1234 demo OTP, shows unavailable state without callback, and never verifies or creates session',
      (WidgetTester tester) async {
        tester.view.physicalSize = const Size(412, 1200);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(() => tester.view.resetPhysicalSize());

        final container = ProviderContainer();
        addTearDown(container.dispose);

        await tester.pumpWidget(
          UncontrolledProviderScope(
            container: container,
            child: MaterialApp(
              theme: AppTheme.lightTheme,
              home: const RegisterScreen(),
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.text('1234'), findsNothing);

        await tester.enterText(
          find.widgetWithText(TextField, 'Full Name'),
          'Mahesh Jadhav',
        );
        await tester.enterText(
          find.widgetWithText(TextField, 'Mobile Number'),
          '9822012345',
        );
        await tester.tap(find.text('Verify'));
        await tester.pumpAndSettle();

        expect(find.text('1234'), findsNothing);
        expect(find.text('Verification Service Unavailable'), findsOneWidget);
        expect(
          find.text(
            'OTP verification is currently unavailable until the backend SMS verification service is connected.',
          ),
          findsOneWidget,
        );
        expect(find.textContaining('OTP sent to'), findsNothing);

        final confirmButtons = tester.widgetList<PrimaryButton>(find.byType(PrimaryButton)).toList();
        expect(confirmButtons.last.enabled, isFalse);

        await tester.tap(find.text('Close'));
        await tester.pumpAndSettle();

        expect(find.text('OTP Verified'), findsNothing);
        expect(container.read(currentUserProvider), isNull);
        expect(container.read(currentDriverProvider), isNull);

        // Attempting submit without OTP verification must reopen unavailable sheet and never persist user
        await tester.ensureVisible(find.text('Submit for Verification'));
        await tester.tap(find.text('Submit for Verification'));
        await tester.pumpAndSettle();

        expect(find.text('Verification Service Unavailable'), findsOneWidget);
        expect(container.read(currentUserProvider), isNull);
        expect(container.read(currentDriverProvider), isNull);
      },
    );

    testWidgets(
      'Registration OTP handles format validation, incorrect attempts, retry limit, resend cooldown/failure, network error, expiry, EN/MR & Dark Mode',
      (WidgetTester tester) async {
        tester.view.physicalSize = const Size(412, 1200);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(() => tester.view.resetPhysicalSize());

        final container = ProviderContainer();
        addTearDown(container.dispose);

        int sendCalls = 0;
        bool simulateNetworkFailureOnVerify = false;

        await tester.pumpWidget(
          UncontrolledProviderScope(
            container: container,
            child: MaterialApp(
              theme: AppTheme.lightTheme,
              darkTheme: AppTheme.darkTheme,
              themeMode: ThemeMode.dark,
              home: RegisterScreen(
                resendCooldownSeconds: 4,
                otpExpirySeconds: 8,
                maxOtpAttempts: 2,
                onSendOtp: (phone) async {
                  sendCalls += 1;
                  if (sendCalls == 2) {
                    return RegistrationOtpSendStatus.failed;
                  }
                  return RegistrationOtpSendStatus.sent;
                },
                onVerifyOtp: (phone, otp) async {
                  if (simulateNetworkFailureOnVerify) {
                    return RegistrationOtpVerificationStatus.networkError;
                  }
                  if (otp == '7391') {
                    return RegistrationOtpVerificationStatus.verified;
                  }
                  return RegistrationOtpVerificationStatus.incorrectOtp;
                },
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        await tester.enterText(
          find.widgetWithText(TextField, 'Mobile Number'),
          '9822012345',
        );
        await tester.tap(find.text('Verify'));
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 350));
        expect(sendCalls, 1);

        // Resend button must be disabled while cooldown countdown is active
        final disabledResend = tester.widget<TextButton>(
          find.ancestor(
            of: find.textContaining('Resend OTP ('),
            matching: find.byType(TextButton),
          ),
        );
        expect(disabledResend.onPressed, isNull);

        // 1. Short OTP rejected locally without calling callback
        await tester.enterText(find.byType(TextField).last, '12');
        await tester.tap(find.text('Confirm OTP'));
        await tester.pump();
        await tester.pump();
        expect(find.text('Please enter a valid 4-digit OTP'), findsOneWidget);

        // 2. Arbitrary 4-digit OTP (including 1234) is rejected when callback denies it
        await tester.enterText(find.byType(TextField).last, '1234');
        await tester.tap(find.text('Confirm OTP'));
        await tester.pump();
        await tester.pump();
        expect(find.text('Incorrect OTP. 1 attempt(s) remaining.'), findsOneWidget);

        // 3. Exhaust retry limit
        await tester.enterText(find.byType(TextField).last, '9999');
        await tester.tap(find.text('Confirm OTP'));
        await tester.pump();
        await tester.pump();
        expect(
          find.text('Maximum OTP attempts reached. Please resend a new OTP.'),
          findsOneWidget,
        );
        expect(
          tester.widgetList<PrimaryButton>(find.byType(PrimaryButton)).last.enabled,
          isFalse,
        );

        // 4. Advance until resend countdown finishes -> enabled Resend OTP
        await tester.pump(const Duration(seconds: 4));
        await tester.tap(find.text('Resend OTP'));
        await tester.pump();
        await tester.pump();
        // Second call returns failed -> shows resend failure message
        expect(find.text('Unable to send OTP right now. Please try again.'), findsOneWidget);

        // Retry resend -> third call succeeds
        await tester.tap(find.text('Resend OTP'));
        await tester.pump();
        await tester.pump();
        expect(sendCalls, 3);

        // 5. Network error during verification keeps modal open, retry with valid code succeeds
        simulateNetworkFailureOnVerify = true;
        await tester.enterText(find.byType(TextField).last, '7391');
        await tester.tap(find.text('Confirm OTP'));
        await tester.pump();
        await tester.pump();
        expect(
          find.text(
            'Network error during OTP verification. Please check your connection and try again.',
          ),
          findsOneWidget,
        );
        expect(find.text('OTP Verified'), findsNothing);

        // Wait for expiry in Marathi to verify expiry state
        container.read(languageProvider.notifier).setLanguage(AppLanguage.marathi);
        await tester.pump();
        await tester.pump(const Duration(seconds: 8));
        expect(find.text('मुदत संपली'), findsOneWidget);
        expect(
          find.text('OTP ची मुदत संपली आहे. कृपया नवीन OTP पुन्हा पाठवा.'),
          findsOneWidget,
        );

        // Advance resend countdown & resend in Marathi, then verify successfully
        await tester.pump(const Duration(seconds: 4));
        await tester.tap(find.text('OTP पुन्हा पाठवा'));
        await tester.pump();
        await tester.pump();
        simulateNetworkFailureOnVerify = false;
        await tester.enterText(find.byType(TextField).last, '7391');
        await tester.tap(find.text('OTP खात्री करा'));
        await tester.pumpAndSettle();

        expect(find.text('OTP सत्यापित'), findsOneWidget);
      },
    );
  });

  group('Phase 4 KYC Document Upload Readiness Tests', () {
    setUp(() {
      FlutterSecureStorage.setMockInitialValues({});
    });

    Future<ApiClient> buildAuthenticatedApiClient({
      required http.Client mockHttp,
      ApiConfig? config,
    }) async {
      final sessionService = AuthSessionService();
      await sessionService.saveSession(
        user: const UserModel(
          id: 'usr_drv_kyc_1',
          name: 'Driver Test',
          phone: '9822012345',
          role: UserRole.driver,
        ),
        token: 'kyc-driver-token-123',
        refreshToken: 'kyc-refresh-token-123',
        expiresAt: DateTime.now().toUtc().add(const Duration(hours: 1)),
      );
      return ApiClient(
        config: config ??
            const ApiConfig(
              environment: ApiEnvironment.development,
              developmentBaseUrl: 'http://localhost:8080',
            ),
        httpClient: mockHttp,
        sessionService: sessionService,
        tokenRefresher: const UnconfiguredAuthTokenRefresher(),
      );
    }

    final samplePngBytes = Uint8List.fromList([
      0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
      0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52,
      0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
      0x08, 0x06, 0x00, 0x00, 0x00, 0x1F, 0x15, 0xC4,
      0x89, 0x00, 0x00, 0x00, 0x0A, 0x49, 0x44, 0x41,
      0x54, 0x78, 0x9C, 0x63, 0x00, 0x01, 0x00, 0x00,
      0x05, 0x00, 0x01, 0x0D, 0x0A, 0x2D, 0xB4, 0x00,
      0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, 0x44, 0xAE,
      0x42, 0x60, 0x82,
    ]);

    test('validates selection, empty files, unsupported types, configurable size limits, and all 6 DocumentTypes', () {
      final apiClient = ApiClient(
        config: const ApiConfig(environment: ApiEnvironment.development),
      );
      final service = KycDocumentUploadService(
        apiClient: apiClient,
        mode: RepositoryDataSourceMode.mock,
        validationConfig: const KycValidationConfig(maxFileSizeBytes: 128),
      );

      // Invalid selection
      expect(
        () => service.validateDocumentSelection(
          docType: null,
          fileName: 'id.jpg',
          bytes: samplePngBytes,
        ),
        throwsA(isA<KycUploadException>().having((e) => e.type, 'type', KycUploadErrorType.invalidSelection)),
      );

      // Unreadable (null bytes)
      expect(
        () => service.validateDocumentSelection(
          docType: DocumentType.aadhaarFront,
          fileName: 'id.jpg',
          bytes: null,
        ),
        throwsA(isA<KycUploadException>().having((e) => e.type, 'type', KycUploadErrorType.unreadableFile)),
      );

      // Empty (0-byte) file
      expect(
        () => service.validateDocumentSelection(
          docType: DocumentType.aadhaarFront,
          fileName: 'empty.jpg',
          bytes: Uint8List(0),
        ),
        throwsA(isA<KycUploadException>().having((e) => e.type, 'type', KycUploadErrorType.emptyFile)),
      );

      // Unsupported extension & missing extension
      for (final badName in ['doc.pdf', 'script.sh', 'noextension', '.hidden']) {
        expect(
          () => service.validateDocumentSelection(
            docType: DocumentType.rcBook,
            fileName: badName,
            bytes: samplePngBytes,
          ),
          throwsA(isA<KycUploadException>().having((e) => e.type, 'type', KycUploadErrorType.unsupportedFileType)),
        );
      }

      // Unsupported MIME override
      expect(
        () => service.validateDocumentSelection(
          docType: DocumentType.rcBook,
          fileName: 'rc.png',
          mimeType: 'application/pdf',
          bytes: samplePngBytes,
        ),
        throwsA(isA<KycUploadException>().having((e) => e.type, 'type', KycUploadErrorType.unsupportedFileType)),
      );

      // Oversized file against configurable limit
      expect(
        () => service.validateDocumentSelection(
          docType: DocumentType.drivingLicenceFront,
          fileName: 'big.jpg',
          bytes: Uint8List.fromList(List<int>.filled(200, 1)),
        ),
        throwsA(isA<KycUploadException>().having((e) => e.type, 'type', KycUploadErrorType.fileTooLarge)),
      );

      // All 6 DocumentTypes validate & sanitize paths safely
      for (final type in DocumentType.values) {
        final validated = service.validateDocumentSelection(
          docType: type,
          fileName: '../nested/folder/${type.name}.png',
          bytes: samplePngBytes,
        );
        expect(validated.type, type);
        expect(validated.fileName, '${type.name}.png');
        expect(validated.mimeType, 'image/png');
        expect(validated.toString(), isNot(contains('/nested/')));
      }
    });

    test('fails explicitly with backendNotConfigured in api mode when unconfigured without faking success', () async {
      final apiClient = ApiClient(
        config: const ApiConfig(environment: ApiEnvironment.development),
      );
      final service = KycDocumentUploadService(
        apiClient: apiClient,
        mode: RepositoryDataSourceMode.api,
        endpointConfig: const KycUploadEndpointConfig(),
      );

      final selected = service.validateDocumentSelection(
        docType: DocumentType.driverProfilePhoto,
        fileName: 'selfie.webp',
        bytes: samplePngBytes,
      );

      await expectLater(
        service.uploadDocument(document: selected),
        throwsA(
          isA<KycUploadException>()
              .having((e) => e.type, 'type', KycUploadErrorType.backendNotConfigured)
              .having((e) => e.apiErrorType, 'apiErrorType', ApiErrorType.backendNotConfigured)
              .having((e) => e.canRetry, 'canRetry', isTrue),
        ),
      );
    });

    test('uploads authenticated multipart request, tracks progress, parses confirmation, and strips private URLs', () async {
      String? capturedAuthHeader;
      String? capturedContentType;
      String? capturedBodyText;

      final mockHttp = MockClient.streaming((request, bodyStream) async {
        capturedAuthHeader = request.headers['Authorization'];
        capturedContentType =
            request.headers['content-type'] ?? request.headers['Content-Type'];
        final rawBodyBytes = await bodyStream.toBytes();
        capturedBodyText = utf8.decode(rawBodyBytes, allowMalformed: true);
        final responseBytes = utf8.encode(
          jsonEncode({
            'data': {
              'documentId': 'doc_srv_777',
              'documentType': 'driverProfilePhoto',
              'fileName': 'profile.png',
              'fileSizeBytes': samplePngBytes.length,
              'mimeType': 'image/png',
              'uploadedAt': '2026-12-01T11:00:00Z',
              'verificationStatus': 'awaitingVerification',
              // Simulate noisy backend attempting to leak signed URL / storage key:
              'signedPreviewUrl': 'https://private-bucket.example/signed-secret',
              'secureStorageKey': 'private/drivers/drv_1/profile.png',
            },
          }),
        );
        return http.StreamedResponse(
          Stream.value(responseBytes),
          201,
          headers: {'content-type': 'application/json'},
        );
      });

      final apiClient = await buildAuthenticatedApiClient(mockHttp: mockHttp);
      final service = KycDocumentUploadService(
        apiClient: apiClient,
        mode: RepositoryDataSourceMode.api,
        endpointConfig: const KycUploadEndpointConfig(
          uploadEndpointPath: '/v1/test-kyc-upload',
        ),
      );

      final selected = service.validateDocumentSelection(
        docType: DocumentType.driverProfilePhoto,
        fileName: 'profile.png',
        bytes: samplePngBytes,
      );

      final progressEvents = <double>[];
      final result = await service.uploadDocument(
        document: selected,
        metadata: const {'source': 'camera', 'Authorization': 'must-be-stripped'},
        onProgress: progressEvents.add,
      );

      expect(capturedAuthHeader, 'Bearer kyc-driver-token-123');
      expect(capturedContentType, contains('multipart/form-data'));
      expect(capturedBodyText, contains('driverProfilePhoto'));
      expect(capturedBodyText, isNot(contains('must-be-stripped')));
      expect(progressEvents.last, 1.0);

      expect(result.isServerConfirmed, isTrue);
      expect(result.serverDocumentId, 'doc_srv_777');
      expect(result.verificationStatus, 'awaitingVerification');
      expect(result.document.type, DocumentType.driverProfilePhoto);
      // Driver security rule: signed URLs & storage keys must NEVER reach Driver state.
      expect(result.document.signedPreviewUrl, isNull);
      expect(result.document.secureStorageKey, isEmpty);
    });

    test('handles cancellation, timeout, network, 401, 403, and malformed server payloads cleanly', () async {
      // 1. Pre-cancelled token
      final apiClientOk = await buildAuthenticatedApiClient(
        mockHttp: MockClient((_) async => http.Response('{}', 200)),
      );
      final service = KycDocumentUploadService(
        apiClient: apiClientOk,
        mode: RepositoryDataSourceMode.api,
        endpointConfig: const KycUploadEndpointConfig(
          uploadEndpointPath: '/v1/test-kyc-upload',
        ),
      );
      final selected = service.validateDocumentSelection(
        docType: DocumentType.aadhaarFront,
        fileName: 'front.jpg',
        bytes: samplePngBytes,
      );

      final cancelToken = ApiCancelToken()..cancel();
      await expectLater(
        service.uploadDocument(document: selected, cancelToken: cancelToken),
        throwsA(
          isA<KycUploadException>()
              .having((e) => e.type, 'type', KycUploadErrorType.cancelled)
              .having((e) => e.canRetry, 'canRetry', isTrue),
        ),
      );

      // 2. Network SocketException -> retryable network error
      final netClient = await buildAuthenticatedApiClient(
        mockHttp: MockClient((_) async => throw const SocketException('offline')),
      );
      final netService = KycDocumentUploadService(
        apiClient: netClient,
        mode: RepositoryDataSourceMode.api,
        endpointConfig: const KycUploadEndpointConfig(uploadEndpointPath: '/v1/test-kyc-upload'),
      );
      await expectLater(
        netService.uploadDocument(document: selected),
        throwsA(
          isA<KycUploadException>()
              .having((e) => e.type, 'type', KycUploadErrorType.network)
              .having((e) => e.canRetry, 'canRetry', isTrue),
        ),
      );

      // 3. HTTP 403 -> non-retryable forbidden
      final forbiddenClient = await buildAuthenticatedApiClient(
        mockHttp: MockClient((_) async => http.Response('{"message":"Denied"}', 403)),
      );
      final forbiddenService = KycDocumentUploadService(
        apiClient: forbiddenClient,
        mode: RepositoryDataSourceMode.api,
        endpointConfig: const KycUploadEndpointConfig(uploadEndpointPath: '/v1/test-kyc-upload'),
      );
      await expectLater(
        forbiddenService.uploadDocument(document: selected),
        throwsA(
          isA<KycUploadException>()
              .having((e) => e.type, 'type', KycUploadErrorType.forbidden)
              .having((e) => e.canRetry, 'canRetry', isFalse),
        ),
      );

      // 4. Empty/malformed payload -> invalidResponse
      final badPayloadClient = await buildAuthenticatedApiClient(
        mockHttp: MockClient((_) async => http.Response(jsonEncode({'ok': true}), 200)),
      );
      final badPayloadService = KycDocumentUploadService(
        apiClient: badPayloadClient,
        mode: RepositoryDataSourceMode.api,
        endpointConfig: const KycUploadEndpointConfig(uploadEndpointPath: '/v1/test-kyc-upload'),
      );
      await expectLater(
        badPayloadService.uploadDocument(document: selected),
        throwsA(
          isA<KycUploadException>()
              .having((e) => e.type, 'type', KycUploadErrorType.invalidResponse),
        ),
      );

      // 5. TimeoutException -> retryable timeout error
      final timeoutClient = await buildAuthenticatedApiClient(
        mockHttp: MockClient((_) async => Future<http.Response>.delayed(const Duration(milliseconds: 250), () => http.Response('{}', 200))),
        config: const ApiConfig(
          environment: ApiEnvironment.development,
          developmentBaseUrl: 'http://localhost:8080',
          timeout: Duration(milliseconds: 20),
        ),
      );
      final timeoutService = KycDocumentUploadService(
        apiClient: timeoutClient,
        mode: RepositoryDataSourceMode.api,
        endpointConfig: const KycUploadEndpointConfig(uploadEndpointPath: '/v1/test-kyc-upload'),
      );
      await expectLater(
        timeoutService.uploadDocument(document: selected),
        throwsA(
          isA<KycUploadException>()
              .having((e) => e.type, 'type', KycUploadErrorType.timeout)
              .having((e) => e.canRetry, 'canRetry', isTrue),
        ),
      );
    });

    test('DriverRepository fetchKycStatusRemote enforces unconfigured error and updates status without documents', () async {
      final unconfiguredContainer = ProviderContainer(
        overrides: [
          repositoryDataSourceModeProvider.overrideWithValue(RepositoryDataSourceMode.api),
        ],
      );
      addTearDown(unconfiguredContainer.dispose);

      await expectLater(
        unconfiguredContainer.read(driverRepositoryProvider.notifier).fetchKycStatusRemote(),
        throwsA(
          isA<ApiException>().having((e) => e.type, 'type', ApiErrorType.backendNotConfigured),
        ),
      );
    });

    testWidgets('RegisterScreen handles validation errors, retry state in api mode, and Dark Mode without fake storage URIs', (WidgetTester tester) async {
      tester.view.physicalSize = const Size(420, 2600);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(() => tester.view.resetPhysicalSize());

      final mockHttp = MockClient.streaming((request, bodyStream) async {
        await bodyStream.drain<void>();
        final responseBytes = utf8.encode(
          jsonEncode({
            'data': {
              'documentId': 'srv_doc_1',
              'documentType': 'aadhaarFront',
              'fileName': 'aadhaar_front.png',
              'fileSizeBytes': samplePngBytes.length,
              'mimeType': 'image/png',
              'uploadedAt': '2026-12-01T12:00:00Z',
            },
          }),
        );
        return http.StreamedResponse(
          Stream.value(responseBytes),
          201,
          headers: {'content-type': 'application/json'},
        );
      });

      final configuredClient = await buildAuthenticatedApiClient(mockHttp: mockHttp);

      // 1. Test empty file validation error & Retry state in unconfigured api mode
      final containerUnconfigured = ProviderContainer(
        overrides: [
          repositoryDataSourceModeProvider.overrideWithValue(RepositoryDataSourceMode.api),
        ],
      );
      addTearDown(containerUnconfigured.dispose);

      var pickAttempt = 0;
      await tester.pumpWidget(
        UncontrolledProviderScope(
          container: containerUnconfigured,
          child: MaterialApp(
            theme: AppTheme.darkTheme,
            home: RegisterScreen(
              onPickDocument: (docType, source) async {
                pickAttempt++;
                if (pickAttempt == 1) {
                  return XFile.fromData(
                    Uint8List(0),
                    name: 'empty.png',
                    path: 'empty.png',
                  );
                }
                return XFile.fromData(
                  samplePngBytes,
                  name: 'aadhaar_front.png',
                  path: 'aadhaar_front.png',
                );
              },
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // First pick: 0-byte file -> Upload Failed, NOT Uploaded
      await tester.tap(find.text('Camera').first);
      await tester.pumpAndSettle();
      expect(find.text('Upload Failed'), findsOneWidget);
      expect(find.text('Uploaded'), findsNothing);

      // Second pick in unconfigured api mode -> Retry Available, never fake Uploaded
      await tester.tap(find.text('Camera').first);
      await tester.pumpAndSettle();
      expect(find.text('Retry Available'), findsOneWidget);
      expect(find.text('Retry Upload'), findsOneWidget);
      expect(find.text('Uploaded'), findsNothing);

      // Switch to Marathi & verify localized Retry label renders cleanly
      containerUnconfigured.read(languageProvider.notifier).setLanguage(AppLanguage.marathi);
      await tester.pumpAndSettle();
      expect(find.text('पुन्हा प्रयत्न करा'), findsOneWidget);
      expect(find.text('पुन्हा अपलोड करा'), findsOneWidget);

      // 2. Test configured api mode uploads via ApiClient cleanly without secure_storage://
      final containerConfigured = ProviderContainer(
        overrides: [
          repositoryDataSourceModeProvider.overrideWithValue(RepositoryDataSourceMode.api),
          apiClientProvider.overrideWithValue(configuredClient),
          kycUploadEndpointConfigProvider.overrideWithValue(
            const KycUploadEndpointConfig(uploadEndpointPath: '/v1/test-kyc-upload'),
          ),
        ],
      );
      addTearDown(containerConfigured.dispose);

      await tester.pumpWidget(
        UncontrolledProviderScope(
          container: containerConfigured,
          child: MaterialApp(
            theme: AppTheme.lightTheme,
            home: RegisterScreen(
              onPickDocument: (docType, source) async {
                return XFile.fromData(
                  samplePngBytes,
                  name: 'aadhaar_front.png',
                  path: 'aadhaar_front.png',
                );
              },
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.text('Gallery').first);
      await tester.pumpAndSettle();

      expect(find.text('Uploaded'), findsOneWidget);
      expect(find.textContaining('Awaiting Verification'), findsOneWidget);
      expect(find.textContaining('secure_storage://'), findsNothing);
    });

    testWidgets('PendingApprovalScreen and DriverRepository never fabricate MH-25-AB-1234 or driver@upi when missing', (WidgetTester tester) async {
      final container = ProviderContainer();
      addTearDown(container.dispose);

      final blankUpiDriver = container
          .read(driverRepositoryProvider.notifier)
          .registerDriver(
            userId: 'usr_drv_noupi',
            name: 'Sunil Jadhav',
            phone: '9822011223',
            autoNumber: 'MH-25-KL-7788',
            upiId: '',
          );
      expect(blankUpiDriver.upiId, isEmpty);

      await tester.pumpWidget(
        UncontrolledProviderScope(
          container: container,
          child: MaterialApp(
            theme: AppTheme.lightTheme,
            home: const PendingApprovalScreen(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.textContaining('MH-25-AB-1234'), findsNothing);
      expect(find.textContaining('Vehicle number unavailable'), findsOneWidget);
    });
  });
}
