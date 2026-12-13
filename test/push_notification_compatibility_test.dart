import 'dart:async';
import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

import 'package:dharride/core/config/api_config.dart';
import 'package:dharride/core/network/api_client.dart';
import 'package:dharride/core/network/auth_token_refresher.dart';
import 'package:dharride/core/services/auth_session_service.dart';
import 'package:dharride/core/services/fcm_push_service.dart';
import 'package:dharride/core/services/push_notification_bridge.dart';
import 'package:dharride/data/demo/demo_data.dart';
import 'package:dharride/data/models/enums.dart';
import 'package:dharride/data/models/notification_model.dart';
import 'package:dharride/data/models/notification_settings_model.dart';
import 'package:dharride/data/repositories/api_repository_support.dart';
import 'package:dharride/data/repositories/notification_repository.dart';
import 'package:dharride/data/repositories/ride_repository.dart';
import 'package:dharride/data/session/session_manager.dart';

class FakeFcmGatewayAdapter implements FcmGatewayAdapter {
  @override
  bool isFirebaseAvailable;
  FcmPermissionStatus permission;
  FcmPermissionStatus requestedPermissionResult;
  String? currentToken;
  FcmRemoteMessage? initialMessage;

  final _tokenRefreshCtrl = StreamController<String>.broadcast();
  final _foregroundCtrl = StreamController<FcmRemoteMessage>.broadcast();
  final _openedCtrl = StreamController<FcmRemoteMessage>.broadcast();

  FakeFcmGatewayAdapter({
    this.isFirebaseAvailable = true,
    this.permission = FcmPermissionStatus.authorized,
    this.requestedPermissionResult = FcmPermissionStatus.authorized,
    this.currentToken = 'fake-fcm-token-001',
    this.initialMessage,
  });

  @override
  Future<void> initializeFirebase() async {}

  @override
  Future<FcmPermissionStatus> getPermissionStatus() async => permission;

  @override
  Future<FcmPermissionStatus> requestPermission() async {
    permission = requestedPermissionResult;
    return permission;
  }

  @override
  Future<String?> getToken() async => currentToken;

  @override
  Stream<String> get onTokenRefresh => _tokenRefreshCtrl.stream;

  @override
  Stream<FcmRemoteMessage> get onForegroundMessage => _foregroundCtrl.stream;

  @override
  Stream<FcmRemoteMessage> get onMessageOpenedApp => _openedCtrl.stream;

  @override
  Future<FcmRemoteMessage?> getInitialMessage() async => initialMessage;

  void emitTokenRefresh(String token) => _tokenRefreshCtrl.add(token);
  void emitForeground(FcmRemoteMessage msg) => _foregroundCtrl.add(msg);
  void emitOpenedApp(FcmRemoteMessage msg) => _openedCtrl.add(msg);

  @override
  void dispose() {
    _tokenRefreshCtrl.close();
    _foregroundCtrl.close();
    _openedCtrl.close();
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('NotificationModel Push Compatibility', () {
    test('parses Admin push payload and resolves Ride Booking Reminder route', () {
      final model = NotificationModel.fromPushPayload({
        'id': 'PN-101',
        'title': 'Morning Commute Reminder',
        'message': 'Book your auto early for smooth travel.',
        'notificationType': 'ride_booking_reminder',
        'targetAudience': 'customers',
        'createdAt': '2026-12-05T10:00:00.000Z',
        'isRead': false,
      });

      expect(model.id, 'PN-101');
      expect(model.targetRole, NotificationTargetRole.customers);
      expect(model.pushKind, PushNotificationKind.rideBookingReminder);
      expect(model.isRead, isFalse);
      expect(model.resolveNavigationRoute(UserRole.customer), '/customer/home');
      expect(model.isTargetedForUser(role: UserRole.customer), isTrue);
      expect(model.isTargetedForUser(role: UserRole.driver), isFalse);
    });

    test('honors explicit deepLink over default route resolution', () {
      final model = NotificationModel.fromPushPayload({
        'id': 'PN-102',
        'title': 'Special Route Notice',
        'message': 'Check your ride details.',
        'notificationType': 'general_announcement',
        'targetAudience': 'all_users',
        'deepLink': '/ride-detail',
      });

      expect(model.resolveNavigationRoute(UserRole.customer), '/ride-detail');
      expect(model.resolveNavigationRoute(UserRole.driver), '/ride-detail');
    });

    test('PushNotificationIntegrationBridge filters specific_user payloads accurately', () {
      const bridge = PushNotificationIntegrationBridge();
      final payload = {
        'id': 'PN-103',
        'title': 'Driver KYC Reminder',
        'message': 'Please upload your updated badge.',
        'notificationType': 'important_notice',
        'targetAudience': 'specific_user',
        'targetUserId': 'DRV-55',
      };

      expect(
        bridge.parseForUser(
          payload: payload,
          currentRole: UserRole.driver,
          currentUserId: 'DRV-99',
        ),
        isNull,
      );

      final accepted = bridge.parseForUser(
        payload: payload,
        currentRole: UserRole.driver,
        currentUserId: 'DRV-55',
      );
      expect(accepted, isNotNull);
      expect(accepted!.titleEn, 'Driver KYC Reminder');
    });
  });

  group('Phase 6 FCM Push Notification Readiness Tests', () {
    setUp(() {
      FlutterSecureStorage.setMockInitialValues({});
    });

    Future<ApiClient> buildAuthenticatedApiClient({
      required http.Client mockHttp,
      bool configured = true,
    }) async {
      final sessionService = AuthSessionService();
      await sessionService.saveSession(
        user: DemoData.demoCustomer,
        token: 'jwt-fcm-auth-1',
        refreshToken: 'rt-fcm-1',
        expiresAt: DateTime.now().toUtc().add(const Duration(hours: 1)),
      );
      return ApiClient(
        config: configured
            ? const ApiConfig(
                environment: ApiEnvironment.development,
                developmentBaseUrl: 'https://api.dharride.test',
              )
            : const ApiConfig(environment: ApiEnvironment.development),
        httpClient: mockHttp,
        sessionService: sessionService,
        tokenRefresher: const UnconfiguredAuthTokenRefresher(),
      );
    }

    test('reports sdkUnavailable / pendingBackend cleanly without faking token upload when unconfigured', () async {
      var httpCalls = 0;
      final apiClient = await buildAuthenticatedApiClient(
        configured: false,
        mockHttp: MockClient((_) async {
          httpCalls++;
          return http.Response('{}', 200);
        }),
      );

      final container = ProviderContainer(
        overrides: [
          repositoryDataSourceModeProvider.overrideWithValue(RepositoryDataSourceMode.api),
          apiClientProvider.overrideWithValue(apiClient),
        ],
      );
      addTearDown(container.dispose);

      container.read(currentUserProvider.notifier).login(DemoData.demoCustomer, persist: false);
      final service = container.read(fcmPushServiceProvider);

      await service.initializeLifecycle();
      expect(service.currentState.status, FcmServiceStatus.sdkUnavailable);
      expect(service.currentState.tokenSyncStatus, FcmTokenSyncStatus.pendingBackend);

      final regOk = await service.registerDeviceToken(
        token: 'fcm-token-abc',
        userId: DemoData.demoCustomer.id,
        role: UserRole.customer,
      );
      expect(regOk, isFalse);
      expect(httpCalls, 0);
      expect(service.currentState.errorType, FcmErrorType.backendNotConfigured);
    });

    test('handles permission denial, authenticates token registration, deduplicates, refreshes, and unregisters on logout', () async {
      final recordedRequests = <String>[];
      final recordedBodies = <Map<String, dynamic>>[];

      final mockHttp = MockClient((request) async {
        recordedRequests.add('${request.method} ${request.url.path} ${request.headers['Authorization']}');
        recordedBodies.add(jsonDecode(request.body) as Map<String, dynamic>);
        return http.Response(jsonEncode({'ok': true}), 200);
      });

      final apiClient = await buildAuthenticatedApiClient(mockHttp: mockHttp);

      // 1. Permission denial handled gracefully without uploading token
      final deniedGateway = FakeFcmGatewayAdapter(
        permission: FcmPermissionStatus.notDetermined,
        requestedPermissionResult: FcmPermissionStatus.denied,
      );
      final deniedContainer = ProviderContainer(
        overrides: [
          repositoryDataSourceModeProvider.overrideWithValue(RepositoryDataSourceMode.api),
          apiClientProvider.overrideWithValue(apiClient),
          fcmGatewayAdapterProvider.overrideWithValue(deniedGateway),
          fcmEndpointConfigProvider.overrideWithValue(
            const FcmEndpointConfig(
              registerEndpointPath: '/v1/push/register',
              refreshEndpointPath: '/v1/push/refresh',
              unregisterEndpointPath: '/v1/push/unregister',
            ),
          ),
        ],
      );
      addTearDown(deniedContainer.dispose);
      deniedContainer
          .read(currentUserProvider.notifier)
          .login(DemoData.demoCustomer, persist: false);

      final deniedService = deniedContainer.read(fcmPushServiceProvider);
      await deniedService.initializeLifecycle(requestPermission: true);
      expect(deniedService.currentState.status, FcmServiceStatus.permissionDenied);
      expect(recordedRequests, isEmpty);

      // 2. Authorized gateway registers token once, handles refresh, and unregisters on logout
      final gateway = FakeFcmGatewayAdapter(
        permission: FcmPermissionStatus.authorized,
        currentToken: 'tok-android-1',
      );
      final container = ProviderContainer(
        overrides: [
          repositoryDataSourceModeProvider.overrideWithValue(RepositoryDataSourceMode.api),
          apiClientProvider.overrideWithValue(apiClient),
          fcmGatewayAdapterProvider.overrideWithValue(gateway),
          fcmEndpointConfigProvider.overrideWithValue(
            const FcmEndpointConfig(
              registerEndpointPath: '/v1/push/register',
              refreshEndpointPath: '/v1/push/refresh',
              unregisterEndpointPath: '/v1/push/unregister',
            ),
          ),
        ],
      );
      addTearDown(container.dispose);

      container
          .read(currentUserProvider.notifier)
          .login(DemoData.demoCustomer, persist: false);
      final service = container.read(fcmPushServiceProvider);

      await service.initializeLifecycle();
      expect(service.currentState.status, FcmServiceStatus.ready);
      expect(service.currentState.tokenSyncStatus, FcmTokenSyncStatus.registered);
      expect(recordedRequests.length, 1);
      expect(recordedRequests.first, 'POST /v1/push/register Bearer jwt-fcm-auth-1');
      expect(recordedBodies.first['role'], 'customer');

      // Duplicate registration with identical signature is skipped
      await service.registerDeviceToken(
        token: 'tok-android-1',
        userId: DemoData.demoCustomer.id,
        role: UserRole.customer,
      );
      expect(recordedRequests.length, 1);

      // Token refresh hits refresh contract cleanly
      gateway.emitTokenRefresh('tok-android-2');
      await Future<void>.delayed(Duration.zero);
      expect(recordedRequests.length, 2);
      expect(recordedRequests.last, 'POST /v1/push/refresh Bearer jwt-fcm-auth-1');
      expect(recordedBodies.last['fcmToken'], 'tok-android-2');

      // Logout triggers unregister cleanly and clears registered identity
      container.read(currentUserProvider.notifier).logout();
      await Future<void>.delayed(Duration.zero);
      expect(recordedRequests.length, 3);
      expect(recordedRequests.last, 'POST /v1/push/unregister Bearer jwt-fcm-auth-1');
      expect(service.currentState.tokenSyncStatus, FcmTokenSyncStatus.unregistered);
      expect(service.currentState.registeredUserId, isNull);
    });

    test('validates payloads, prevents duplicates, isolates ride state, handles foreground/background/terminated taps & logout', () async {
      final apiClient = await buildAuthenticatedApiClient(
        mockHttp: MockClient((_) async => http.Response('{}', 200)),
      );
      final gateway = FakeFcmGatewayAdapter(
        initialMessage: const FcmRemoteMessage(
          messageId: 'msg-term-1',
          title: 'Ride Completed',
          body: 'Tap to rate your trip',
          data: {
            'type': 'rideCompleted',
            'rideId': 'RIDE-9021',
            'targetAudience': 'customers',
          },
          source: FcmMessageSource.terminatedTap,
        ),
      );

      final navigatedRoutes = <String>[];
      final localBannerShown = <(String id, bool playSound)>[];

      final container = ProviderContainer();
      addTearDown(container.dispose);

      container
          .read(currentUserProvider.notifier)
          .login(DemoData.demoCustomer, persist: false);
      final activeRideBefore = container
          .read(rideRepositoryProvider.notifier)
          .createRideRequest(
            customer: DemoData.demoCustomer,
            pickup: DemoData.popularPlaces[0].toLocationPoint(),
            destination: DemoData.popularPlaces[1].toLocationPoint(),
          );

      final service = FcmPushService(
        gateway: gateway,
        apiClient: apiClient,
        endpointConfig: const FcmEndpointConfig(),
        dataSourceMode: RepositoryDataSourceMode.mock,
        notificationRepo: container.read(notificationRepositoryProvider.notifier),
        showLocalNotification: (
          notif, {
          userRole,
          isMr = false,
          playSound = false,
          enableVibration = true,
        }) async {
          localBannerShown.add((notif.id, playSound));
          return true;
        },
        readSettings: () => const NotificationSettingsModel(),
        readCurrentUser: () => container.read(currentUserProvider),
        readIsMarathi: () => false,
        onNavigate: null,
      );
      addTearDown(() {
        service.dispose();
        container.dispose();
      });

      // 1. Terminated launch message queued safely for authenticated user
      await service.initializeLifecycle();
      expect(service.consumePendingNavigationRoute(), '/customer/rating');
      expect(service.consumePendingNavigationRoute(), isNull);

      // Push notification never mutated authoritative RideRepository state
      expect(
        container.read(rideRepositoryProvider).activeRide?.status,
        activeRideBefore.status,
      );

      // 2. Rejects untrusted external deep links and missing rideId on ride events
      final badDeepLinkRes = await service.handleIncomingMessage(
        const FcmRemoteMessage(
          messageId: 'msg-evil',
          title: 'Offer',
          body: 'Click link',
          data: {'deepLink': 'https://malicious.example/phish'},
        ),
      );
      expect(badDeepLinkRes.accepted, isFalse);
      expect(badDeepLinkRes.rejectionReason, FcmErrorType.invalidPayload);

      final missingRideRes = await service.handleIncomingMessage(
        const FcmRemoteMessage(
          messageId: 'msg-no-ride',
          title: 'Ride Accepted',
          body: 'Missing ride id',
          data: {'type': 'rideAccepted'},
        ),
      );
      expect(missingRideRes.accepted, isFalse);

      // 3. Foreground message stored once, shown silently, and duplicate ignored
      final fgService = FcmPushService(
        gateway: FakeFcmGatewayAdapter(isFirebaseAvailable: false),
        apiClient: apiClient,
        endpointConfig: const FcmEndpointConfig(),
        dataSourceMode: RepositoryDataSourceMode.mock,
        notificationRepo: container.read(notificationRepositoryProvider.notifier),
        showLocalNotification: (
          notif, {
          userRole,
          isMr = false,
          playSound = false,
          enableVibration = true,
        }) async {
          localBannerShown.add((notif.id, playSound));
          return true;
        },
        readSettings: () => const NotificationSettingsModel(),
        readCurrentUser: () => container.read(currentUserProvider),
        readIsMarathi: () => true,
        onNavigate: navigatedRoutes.add,
      );
      addTearDown(fgService.dispose);

      const acceptedMsg = FcmRemoteMessage(
        messageId: 'msg-acc-1',
        title: 'Ride Accepted!',
        body: 'Ramesh Shinde is coming.',
        data: {
          'type': 'rideAccepted',
          'rideId': 'RIDE-9021',
          'targetAudience': 'customers',
        },
        source: FcmMessageSource.foreground,
      );
      final first = await fgService.handleIncomingMessage(acceptedMsg);
      final duplicate = await fgService.handleIncomingMessage(acceptedMsg);

      expect(first.accepted, isTrue);
      expect(first.displayedLocally, isTrue);
      expect(duplicate.isDuplicate, isTrue);
      expect(
        localBannerShown.where((e) => e.$1 == 'msg-acc-1').length,
        1,
      );
      expect(
        localBannerShown.where((e) => e.$1 == 'msg-acc-1').first.$2,
        isFalse,
      );

      // 4. Background tap routes safely to Driver or Customer destination
      final tapRes = await fgService.handleIncomingMessage(
        const FcmRemoteMessage(
          messageId: 'msg-bg-tap',
          title: 'Driver Arrived',
          body: 'At Bus Stand',
          data: {
            'type': 'driverArrived',
            'rideId': 'RIDE-9021',
            'targetAudience': 'customers',
          },
          source: FcmMessageSource.backgroundTap,
        ),
      );
      expect(tapRes.navigationRoute, '/customer/active-ride');
      expect(navigatedRoutes.last, '/customer/active-ride');

      // 5. Wrong-role push rejected cleanly (Driver announcement sent to Customer)
      final wrongRole = await fgService.handleIncomingMessage(
        const FcmRemoteMessage(
          messageId: 'msg-drv-only',
          title: 'Driver Shift Notice',
          body: 'Peak hours in Dharashiv',
          data: {
            'type': 'announcement',
            'targetAudience': 'drivers',
          },
        ),
      );
      expect(wrongRole.accepted, isFalse);
      expect(wrongRole.rejectionReason, FcmErrorType.unauthorizedNotification);

      // 6. All-users Admin announcement accepted cleanly
      final allUsersAnnouncement = await fgService.handleIncomingMessage(
        const FcmRemoteMessage(
          messageId: 'msg-all-users',
          title: 'DharRide Update',
          body: '0% commission rides active.',
          data: {
            'type': 'announcement',
            'targetAudience': 'all_users',
          },
        ),
      );
      expect(allUsersAnnouncement.accepted, isTrue);

      // 7. Notifications arriving after logout are rejected cleanly
      container.read(currentUserProvider.notifier).logout();
      final afterLogout = await fgService.handleIncomingMessage(
        const FcmRemoteMessage(
          messageId: 'msg-after-logout',
          title: 'Stale Push',
          body: 'Should not process while logged out',
          data: {'targetAudience': 'all_users'},
          source: FcmMessageSource.backgroundTap,
        ),
      );
      expect(afterLogout.accepted, isFalse);
      expect(afterLogout.rejectionReason, FcmErrorType.unauthenticated);
    });

    test('round-trips canonical Admin snake_case push kinds and target audiences cleanly', () {
      const model = NotificationModel(
        id: 'PN-SYNC-1',
        titleEn: 'Ride Booking Reminder',
        titleMr: 'राइड स्मरण',
        bodyEn: 'Book early.',
        bodyMr: 'लवकर बुक करा.',
        pushKind: PushNotificationKind.rideBookingReminder,
        targetRole: NotificationTargetRole.specificUser,
        targetUserId: 'usr_cust_01',
      );

      final wireJson = model.toPushJson();
      expect(wireJson['notificationType'], 'ride_booking_reminder');
      expect(wireJson['targetAudience'], 'specific_user');

      final roundTripped = NotificationModel.fromPushPayload(wireJson);
      expect(roundTripped.pushKind, PushNotificationKind.rideBookingReminder);
      expect(roundTripped.targetRole, NotificationTargetRole.specificUser);
      expect(roundTripped.targetUserId, 'usr_cust_01');
    });
  });
}

