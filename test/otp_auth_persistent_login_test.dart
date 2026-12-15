
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:dharride/core/brand/brand_config.dart';
import 'package:dharride/core/services/auth_session_service.dart';
import 'package:dharride/core/theme/app_theme.dart';
import 'package:dharride/core/widgets/custom_buttons.dart';
import 'package:dharride/data/demo/demo_data.dart';
import 'package:dharride/data/models/driver_model.dart';
import 'package:dharride/data/models/enums.dart';
import 'package:dharride/data/models/user_model.dart';
import 'package:dharride/data/repositories/driver_repository.dart';
import 'package:dharride/data/repositories/user_repository.dart';
import 'package:dharride/data/session/session_manager.dart';
import 'package:dharride/features/auth/customer_register_screen.dart';
import 'package:dharride/features/auth/login_screen.dart';
import 'package:dharride/main.dart' show restorePersistedSession;

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
  });

  group('AuthSessionService (Secure Storage) Tests', () {
    test('Saves, retrieves, and clears user session securely without passwords/OTPs', () async {
      final sessionService = AuthSessionService();
      await sessionService.clearSession();

      expect(await sessionService.hasValidSession(), isFalse);
      expect(await sessionService.getStoredUser(), isNull);
      expect(await sessionService.getStoredToken(), isNull);

      const testUser = UserModel(
        id: 'usr_test_persistent_01',
        name: 'Suresh More',
        phone: '9822112233',
        role: UserRole.customer,
        language: AppLanguage.marathi,
      );

      await sessionService.saveSession(
        user: testUser,
        token: 'jwt_secure_test_token_abc123',
        refreshToken: 'refresh_token_xyz',
        expiresAt: DateTime.now().toUtc().add(const Duration(hours: 1)),
      );

      expect(await sessionService.hasValidSession(), isTrue);
      expect(await sessionService.isAccessTokenExpired(), isFalse);
      expect(await sessionService.getStoredToken(), 'jwt_secure_test_token_abc123');
      expect(await sessionService.getStoredRefreshToken(), 'refresh_token_xyz');
      expect(await sessionService.getTokenExpiresAt(), isNotNull);

      final storedUser = await sessionService.getStoredUser();
      expect(storedUser, isNotNull);
      expect(storedUser!.id, 'usr_test_persistent_01');
      expect(storedUser.name, 'Suresh More');
      expect(storedUser.phone, '9822112233');
      expect(storedUser.role, UserRole.customer);
      expect(storedUser.language, AppLanguage.marathi);

      // Logout clears session completely
      await sessionService.clearSession();
      expect(await sessionService.hasValidSession(), isFalse);
      expect(await sessionService.getStoredUser(), isNull);
      expect(await sessionService.getStoredToken(), isNull);
      expect(await sessionService.getStoredRefreshToken(), isNull);
      expect(await sessionService.getTokenExpiresAt(), isNull);
    });

    test('Rejects missing, incomplete, suspended, and expired sessions', () async {
      final sessionService = AuthSessionService();
      await sessionService.clearSession();

      const testUser = UserModel(
        id: 'usr_cust_session_test',
        name: 'Test Customer',
        phone: '9822112233',
        role: UserRole.customer,
      );

      // 1. User cached without token -> NOT authenticated
      await sessionService.saveUserProfile(testUser);
      expect(await sessionService.getStoredToken(), isNull);
      expect(await sessionService.getStoredUser(), isNull);
      expect(await sessionService.hasValidSession(), isFalse);

      // 2. Token saved without user -> incomplete session, NOT authenticated
      await sessionService.clearSession();
      await sessionService.saveAuthTokens(
        accessToken: 'backend_token_only',
        expiresAt: DateTime.now().toUtc().add(const Duration(hours: 1)),
      );
      expect(await sessionService.getStoredToken(), 'backend_token_only');
      expect(await sessionService.getStoredUser(), isNull);
      expect(await sessionService.hasValidSession(), isFalse);

      // 3. Valid user + EXPIRED access token -> NOT authenticated, refresh token preserved
      await sessionService.saveSession(
        user: testUser,
        token: 'expired_access_token',
        refreshToken: 'valid_refresh_token',
        expiresAt: DateTime.now().toUtc().subtract(const Duration(minutes: 5)),
      );
      expect(await sessionService.isAccessTokenExpired(), isTrue);
      expect(await sessionService.getStoredToken(), isNull);
      expect(await sessionService.getStoredUser(), isNull);
      expect(await sessionService.hasValidSession(), isFalse);
      expect(await sessionService.getStoredRefreshToken(), 'valid_refresh_token');

      // 4. Corrupted expiresAt metadata -> treated as expired / unauthenticated
      FlutterSecureStorage.setMockInitialValues({
        'dharride_auth_token': 'token_with_bad_expiry',
        'dharride_auth_expires_at': 'not-a-valid-date',
        'dharride_auth_user':
            '{"id":"usr_1","name":"Test","phone":"9822012345","role":"customer","language":"en"}',
      });
      expect(await sessionService.isAccessTokenExpired(), isTrue);
      expect(await sessionService.getStoredUser(), isNull);
      expect(await sessionService.hasValidSession(), isFalse);

      // 5. Incomplete user JSON (empty id / malformed JSON) -> unauthenticated
      FlutterSecureStorage.setMockInitialValues({
        'dharride_auth_token': 'valid_token',
        'dharride_auth_user': '{"id":"","name":"Test","phone":"9822012345","role":"customer"}',
      });
      expect(await sessionService.getStoredUser(), isNull);
      expect(await sessionService.hasValidSession(), isFalse);

      FlutterSecureStorage.setMockInitialValues({
        'dharride_auth_token': 'valid_token',
        'dharride_auth_user': '{corrupt-json',
      });
      expect(await sessionService.getStoredUser(), isNull);
      expect(await sessionService.hasValidSession(), isFalse);

      // 6. Suspended user -> treated as unauthenticated
      await sessionService.saveSession(
        user: testUser.copyWith(isSuspended: true),
        token: 'valid_token_suspended',
        expiresAt: DateTime.now().toUtc().add(const Duration(hours: 1)),
      );
      expect(await sessionService.getStoredUser(), isNull);
      expect(await sessionService.hasValidSession(), isFalse);
    });
  });

  group('Common Customer Login Screen UI Tests', () {
    testWidgets('Renders DharRide logo, welcome heading, +91 prefix, Continue, Become a Driver, and NO passwords',
        (WidgetTester tester) async {
      tester.view.physicalSize = const Size(400, 1200);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(() => tester.view.resetPhysicalSize());

      await tester.pumpWidget(
        ProviderScope(
          child: MaterialApp(
            theme: AppTheme.lightTheme,
            home: const LoginScreen(),
          ),
        ),
      );

      await tester.pumpAndSettle();

      // 1. Branding & Header
      expect(find.text(BrandConfig.appName), findsOneWidget);
      expect(find.text('Welcome to DharRide'), findsOneWidget);
      expect(find.text('+91'), findsOneWidget);

      // 2. Mobile Number Input
      expect(find.text('Mobile Phone Number'), findsOneWidget);

      // 3. Action Buttons
      expect(find.text('Continue'), findsOneWidget);
      expect(find.text('Become a DharRide Driver'), findsOneWidget);
      expect(find.text('Apply as Driver'), findsOneWidget);

      // 4. CRITICAL: Completely NO Password Fields
      expect(find.text('Password'), findsNothing);
      expect(find.text('Enter Password'), findsNothing);
      expect(find.text('password123'), findsNothing);
      expect(find.byIcon(Icons.lock), findsNothing);
      expect(find.byIcon(Icons.visibility), findsNothing);
    });

    testWidgets('Production LoginScreen hides demo shortcuts, removes prefills, and uses resend countdown', (WidgetTester tester) async {
      tester.view.physicalSize = const Size(400, 1200);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(() => tester.view.resetPhysicalSize());

      await tester.pumpWidget(
        ProviderScope(
          child: MaterialApp(
            theme: AppTheme.lightTheme,
            home: const LoginScreen(
              enableDevTools: false,
              resendCooldownSeconds: 3,
            ),
          ),
        ),
      );

      await tester.pumpAndSettle();

      // 1. No prefilled phone, no demo OTP, and no quick-login shortcuts
      final phoneField = tester.widget<TextField>(find.byType(TextField).first);
      expect(phoneField.controller?.text, isEmpty);
      expect(find.text('9822012345'), findsNothing);
      expect(find.text('1234'), findsNothing);
      expect(find.text('Quick Login (tap an account below)'), findsNothing);
      expect(find.text('Customer'), findsNothing);
      expect(find.text('Driver'), findsNothing);

      // 2. Empty phone submit shows validation error cleanly
      await tester.tap(find.text('Continue'));
      await tester.pumpAndSettle();
      expect(find.text('Please enter a valid 10-digit mobile number'), findsWidgets);

      // 3. Enter valid phone & trigger OTP send
      await tester.enterText(find.byType(TextField).first, '9822012345');
      await tester.tap(find.text('Continue'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 500));

      // Verify OTP Input Card appears with empty OTP field & disabled Resend countdown
      expect(find.text('OTP Verification'), findsOneWidget);
      expect(find.text('Verify & Continue'), findsOneWidget);
      expect(find.text('Change Number'), findsOneWidget);
      expect(find.text('1234'), findsNothing);

      final otpField = tester.widget<TextField>(find.byType(TextField).last);
      expect(otpField.controller?.text, isEmpty);

      final disabledResend = tester.widget<TextButton>(
        find.ancestor(
          of: find.text('Resend OTP (3s)'),
          matching: find.byType(TextButton),
        ),
      );
      expect(disabledResend.onPressed, isNull);

      // Countdown completes -> Resend OTP becomes enabled
      await tester.pump(const Duration(seconds: 1));
      expect(find.text('Resend OTP (2s)'), findsOneWidget);
      await tester.pump(const Duration(seconds: 2));
      expect(find.text('Resend OTP'), findsOneWidget);

      final enabledResend = tester.widget<TextButton>(
        find.ancestor(
          of: find.text('Resend OTP'),
          matching: find.byType(TextButton),
        ),
      );
      expect(enabledResend.onPressed, isNotNull);
    });

    testWidgets('LoginScreen handles incorrect OTP attempts, retry-limit exhaustion, and OTP expiry in Light/Dark & EN/MR',
        (WidgetTester tester) async {
      tester.view.physicalSize = const Size(400, 1200);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(() => tester.view.resetPhysicalSize());

      final container = ProviderContainer();
      addTearDown(container.dispose);

      await tester.pumpWidget(
        UncontrolledProviderScope(
          container: container,
          child: MaterialApp(
            theme: AppTheme.lightTheme,
            darkTheme: AppTheme.darkTheme,
            themeMode: ThemeMode.dark,
            home: LoginScreen(
              enableDevTools: false,
              resendCooldownSeconds: 2,
              otpExpirySeconds: 3,
              maxOtpAttempts: 2,
              onVerifyOtp: (phone, otp) async => OtpVerificationStatus.incorrectOtp,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.enterText(find.byType(TextField).first, '9822012345');
      await tester.tap(find.text('Continue'));
      await tester.pump(const Duration(milliseconds: 500));

      // Attempt 1 (incorrect OTP)
      await tester.enterText(find.byType(TextField).last, 'abcdef');
      await tester.tap(find.text('Verify & Continue'));
      await tester.pumpAndSettle();
      expect(find.text('Incorrect OTP. 1 attempt(s) remaining.'), findsOneWidget);

      // Attempt 2 (retry limit exhausted)
      await tester.enterText(find.byType(TextField).last, 'GHIJKL');
      await tester.tap(find.text('Verify & Continue'));
      await tester.pumpAndSettle();
      expect(
        find.text('Maximum OTP attempts reached. Please resend a new OTP.'),
        findsOneWidget,
      );

      final verifyBtn = tester.widget<PrimaryButton>(find.byType(PrimaryButton));
      expect(verifyBtn.enabled, isFalse);

      // Let resend countdown complete and resend -> resets attempts & switches to Marathi expiry check
      await tester.pump(const Duration(seconds: 2));
      await tester.tap(find.text('Resend OTP'));
      await tester.pump(const Duration(milliseconds: 500));

      container.read(languageProvider.notifier).setLanguage(AppLanguage.marathi);
      await tester.pump();
      expect(find.textContaining('OTP पुन्हा पाठवा ('), findsOneWidget);

      // Wait for 3s OTP expiry in Marathi + Dark Mode
      await tester.pump(const Duration(seconds: 3));
      expect(find.text('मुदत संपली'), findsOneWidget);
      expect(
        find.text('OTP ची मुदत संपली आहे. कृपया नवीन OTP पुन्हा पाठवा.'),
        findsOneWidget,
      );
    });

    testWidgets('LoginScreen keeps dev quick-login chips gated under kDebugMode without prefilling 1234',
        (WidgetTester tester) async {
      tester.view.physicalSize = const Size(400, 1200);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(() => tester.view.resetPhysicalSize());

      await tester.pumpWidget(
        ProviderScope(
          child: MaterialApp(
            theme: AppTheme.lightTheme,
            home: const LoginScreen(enableDevTools: true),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Quick Login (tap an account below)'), findsOneWidget);
      await tester.tap(find.text('Customer'));
      await tester.pump(const Duration(milliseconds: 500));

      expect(find.text('OTP Verification'), findsOneWidget);
      expect(find.text('1234'), findsNothing);
    });
  });

  group('New Customer Registration Screen Tests', () {
    testWidgets('Renders preverified mobile, full name, language selection, and NO email or password',
        (WidgetTester tester) async {
      tester.view.physicalSize = const Size(400, 1200);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(() => tester.view.resetPhysicalSize());

      final container = ProviderContainer();
      addTearDown(container.dispose);

      await tester.pumpWidget(
        UncontrolledProviderScope(
          container: container,
          child: MaterialApp(
            theme: AppTheme.lightTheme,
            home: const CustomerRegisterScreen(verifiedPhone: '9855511223'),
          ),
        ),
      );

      await tester.pumpAndSettle();

      // 1. Header
      expect(find.text('Complete Your Profile'), findsOneWidget);

      // 2. Preverified Phone
      expect(find.text('+91 9855511223'), findsOneWidget);
      expect(find.text('Verified Mobile'), findsOneWidget);

      // 3. Full Name
      expect(find.text('Full Name'), findsWidgets);

      // 4. Preferred Language Options
      expect(find.text('Select Preferred Language'), findsOneWidget);
      expect(find.text('English'), findsOneWidget);
      expect(find.text('मराठी'), findsOneWidget);

      // 5. Submit Button
      expect(find.text('Get Started'), findsOneWidget);

      // 6. CRITICAL: NO Email and NO Password
      expect(find.text('Email Address (Optional)'), findsNothing);
      expect(find.text('Email (Optional)'), findsNothing);
      expect(find.text('Password'), findsNothing);

      // 7. Fill name and submit
      await tester.enterText(find.byType(TextField), 'Anil Kale');
      await tester.tap(find.text('मराठी'));
      await tester.pumpAndSettle();

      await tester.tap(find.byType(PrimaryButton));
      await tester.pumpAndSettle();

      final currentUser = container.read(currentUserProvider);
      expect(currentUser, isNotNull);
      expect(currentUser!.name, 'Anil Kale');
      expect(currentUser.phone, '9855511223');
      expect(currentUser.role, UserRole.customer);
      expect(currentUser.language, AppLanguage.marathi);
    });

    testWidgets('Rejects empty/unverified phone without inventing fallback 9800000000',
        (WidgetTester tester) async {
      tester.view.physicalSize = const Size(400, 1200);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(() => tester.view.resetPhysicalSize());

      final container = ProviderContainer();
      addTearDown(container.dispose);

      await tester.pumpWidget(
        UncontrolledProviderScope(
          container: container,
          child: MaterialApp(
            theme: AppTheme.lightTheme,
            home: const CustomerRegisterScreen(verifiedPhone: ''),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.enterText(find.byType(TextField), 'Unverified User');
      await tester.tap(find.byType(PrimaryButton));
      await tester.pumpAndSettle();

      expect(container.read(currentUserProvider), isNull);
    });
  });

  group('UserRepository & Role-Based Lookup Tests', () {
    test('Backend identifies existing account by phone without trusting client role', () {
      final container = ProviderContainer();
      addTearDown(container.dispose);

      final userRepo = container.read(userRepositoryProvider.notifier);

      // Customer lookup
      final customer = userRepo.getUserByPhone('9822012345');
      expect(customer, isNotNull);
      expect(customer!.id, DemoData.demoCustomer.id);
      expect(customer.role, UserRole.customer);

      // Driver lookup
      final driver = userRepo.getUserByPhone('9422054321');
      expect(driver, isNotNull);
      expect(driver!.id, DemoData.demoDriverUser.id);
      expect(driver.role, UserRole.driver);

      // Admin lookup
      final admin = userRepo.getUserByPhone('9999900000');
      expect(admin, isNotNull);
      expect(admin!.id, DemoData.demoAdmin.id);
      expect(admin.role, UserRole.admin);

      // Non-existent phone returns null for new customer registration
      final nonExistent = userRepo.getUserByPhone('9111122222');
      expect(nonExistent, isNull);
    });

    test('Login without backend token never mints synthetic JWT; backend-token login persists & profile/language updates preserve tokens', () async {
      final sessionService = AuthSessionService();
      await sessionService.clearSession();

      final container = ProviderContainer();
      addTearDown(container.dispose);

      expect(await sessionService.hasValidSession(), isFalse);

      // 1. Frontend-only login (no backend token) must NOT invent a synthetic jwt_dharride_ token
      container.read(currentUserProvider.notifier).login(DemoData.demoCustomer);
      await Future<void>.delayed(Duration.zero);
      expect(container.read(currentUserProvider), isNotNull);
      expect(container.read(currentUserProvider)!.name, DemoData.demoCustomer.name);
      expect(await sessionService.getStoredToken(), isNull);
      expect(await sessionService.hasValidSession(), isFalse);
      expect(await sessionService.getStoredUser(), isNull);

      // 2. Authenticated login with real backend tokens persists session cleanly
      final expiry = DateTime.now().toUtc().add(const Duration(hours: 2));
      container.read(currentUserProvider.notifier).login(
            DemoData.demoCustomer,
            accessToken: 'backend_access_token_live',
            refreshToken: 'backend_refresh_token_live',
            expiresAt: expiry,
          );
      await Future<void>.delayed(Duration.zero);

      expect(await sessionService.hasValidSession(), isTrue);
      expect(await sessionService.getStoredToken(), 'backend_access_token_live');
      expect(await sessionService.getStoredRefreshToken(), 'backend_refresh_token_live');

      // 3. Language and profile name updates mutate user data ONLY and never overwrite tokens
      container.read(currentUserProvider.notifier).updateLanguage(AppLanguage.marathi);
      container.read(currentUserProvider.notifier).updateProfileName('Aditya Updated');
      await Future<void>.delayed(Duration.zero);

      expect(await sessionService.getStoredToken(), 'backend_access_token_live');
      expect(await sessionService.getStoredRefreshToken(), 'backend_refresh_token_live');
      expect(await sessionService.getTokenExpiresAt(), expiry);
      final updatedStored = await sessionService.getStoredUser();
      expect(updatedStored, isNotNull);
      expect(updatedStored!.name, 'Aditya Updated');
      expect(updatedStored.language, AppLanguage.marathi);

      // 4. Explicit logout terminates tokens and user session completely
      container.read(currentUserProvider.notifier).logout();
      await Future<void>.delayed(Duration.zero);
      expect(container.read(currentUserProvider), isNull);
      expect(await sessionService.hasValidSession(), isFalse);
      expect(await sessionService.getStoredToken(), isNull);
      expect(await sessionService.getStoredRefreshToken(), isNull);
      expect(await sessionService.getStoredUser(), isNull);
    });

    test('Startup restoration matches real driver safely and never falls back to DemoData.demoDriver', () async {
      final sessionService = AuthSessionService();
      await sessionService.clearSession();

      // 1. Missing driver record in repository -> currentDriverProvider stays null (NEVER DemoData.demoDriver)
      const unknownRealDriverUser = UserModel(
        id: 'usr_real_driver_404',
        name: 'Prakash Kale',
        phone: '9000099999',
        role: UserRole.driver,
        language: AppLanguage.marathi,
      );
      await sessionService.saveSession(
        user: unknownRealDriverUser,
        token: 'valid_driver_token',
        expiresAt: DateTime.now().toUtc().add(const Duration(hours: 1)),
      );

      final missingDriverContainer = ProviderContainer();
      addTearDown(missingDriverContainer.dispose);
      await restorePersistedSession(missingDriverContainer, sessionService: sessionService);

      expect(missingDriverContainer.read(currentUserProvider)?.id, 'usr_real_driver_404');
      expect(missingDriverContainer.read(languageProvider), AppLanguage.marathi);
      expect(missingDriverContainer.read(currentDriverProvider), isNull);

      // 2. Invalid driver record (empty id) -> stays null safely without crashing
      final invalidDriverContainer = ProviderContainer(
        overrides: [
          driverRepositoryProvider.overrideWith(() => _InvalidDriverRepoNotifier()),
        ],
      );
      addTearDown(invalidDriverContainer.dispose);
      await restorePersistedSession(invalidDriverContainer, sessionService: sessionService);
      expect(invalidDriverContainer.read(currentDriverProvider), isNull);

      // 3. Matching valid driver record -> restores that exact driver
      await sessionService.saveSession(
        user: DemoData.demoDriverUser2,
        token: 'valid_driver2_token',
        expiresAt: DateTime.now().toUtc().add(const Duration(hours: 1)),
      );
      final validDriverContainer = ProviderContainer();
      addTearDown(validDriverContainer.dispose);
      await restorePersistedSession(validDriverContainer, sessionService: sessionService);
      expect(validDriverContainer.read(currentDriverProvider)?.id, DemoData.demoDriver2.id);

      // 4. Expired session on startup -> leaves user & driver null
      await sessionService.saveSession(
        user: DemoData.demoDriverUser,
        token: 'expired_token',
        expiresAt: DateTime.now().toUtc().subtract(const Duration(minutes: 1)),
      );
      final expiredContainer = ProviderContainer();
      addTearDown(expiredContainer.dispose);
      await restorePersistedSession(expiredContainer, sessionService: sessionService);
      expect(expiredContainer.read(currentUserProvider), isNull);
      expect(expiredContainer.read(currentDriverProvider), isNull);
    });

    test('Startup restoration matches real driver safely and never falls back to DemoData.demoDriver', () async {
      final sessionService = AuthSessionService();
      await sessionService.clearSession();

      // 1. Missing driver record in repository -> currentDriverProvider stays null (NEVER DemoData.demoDriver)
      const unknownRealDriverUser = UserModel(
        id: 'usr_real_driver_404',
        name: 'Prakash Kale',
        phone: '9000099999',
        role: UserRole.driver,
        language: AppLanguage.marathi,
      );
      await sessionService.saveSession(
        user: unknownRealDriverUser,
        token: 'valid_driver_token',
        expiresAt: DateTime.now().toUtc().add(const Duration(hours: 1)),
      );

      final missingDriverContainer = ProviderContainer();
      addTearDown(missingDriverContainer.dispose);
      await restorePersistedSession(missingDriverContainer, sessionService: sessionService);

      expect(missingDriverContainer.read(currentUserProvider)?.id, 'usr_real_driver_404');
      expect(missingDriverContainer.read(languageProvider), AppLanguage.marathi);
      expect(missingDriverContainer.read(currentDriverProvider), isNull);

      // 2. Invalid driver record (empty id) -> stays null safely without crashing
      final invalidDriverContainer = ProviderContainer(
        overrides: [
          driverRepositoryProvider.overrideWith(() => _InvalidDriverRepoNotifier()),
        ],
      );
      addTearDown(invalidDriverContainer.dispose);
      await restorePersistedSession(invalidDriverContainer, sessionService: sessionService);
      expect(invalidDriverContainer.read(currentDriverProvider), isNull);

      // 3. Matching valid driver record -> restores that exact driver
      await sessionService.saveSession(
        user: DemoData.demoDriverUser2,
        token: 'valid_driver2_token',
        expiresAt: DateTime.now().toUtc().add(const Duration(hours: 1)),
      );
      final validDriverContainer = ProviderContainer();
      addTearDown(validDriverContainer.dispose);
      await restorePersistedSession(validDriverContainer, sessionService: sessionService);
      expect(validDriverContainer.read(currentDriverProvider)?.id, DemoData.demoDriver2.id);

      // 4. Expired session on startup -> leaves user & driver null
      await sessionService.saveSession(
        user: DemoData.demoDriverUser,
        token: 'expired_token',
        expiresAt: DateTime.now().toUtc().subtract(const Duration(minutes: 1)),
      );
      final expiredContainer = ProviderContainer();
      addTearDown(expiredContainer.dispose);
      await restorePersistedSession(expiredContainer, sessionService: sessionService);
      expect(expiredContainer.read(currentUserProvider), isNull);
      expect(expiredContainer.read(currentDriverProvider), isNull);
    });
  });
}

class _InvalidDriverRepoNotifier extends DriverRepositoryNotifier {
  @override
  List<DriverModel> build() {
    return const [
      DriverModel(
        id: '',
        userId: 'usr_real_driver_404',
        name: 'Broken Record',
        phone: '9000099999',
        autoNumber: 'MH-25-XX-0000',
        upiId: 'broken@upi',
      ),
    ];
  }
}
