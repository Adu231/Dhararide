import 'dart:async';

import 'package:dharride/core/config/api_config.dart';
import 'package:dharride/core/config/realtime_config.dart';
import 'package:dharride/core/network/api_exception.dart';
import 'package:dharride/core/network/auth_token_refresher.dart';
import 'package:dharride/core/realtime/realtime_events.dart';
import 'package:dharride/core/realtime/realtime_service.dart';
import 'package:dharride/core/services/auth_session_service.dart';
import 'package:dharride/core/services/customer_driver_location_service.dart';
import 'package:dharride/core/services/driver_location_publisher_service.dart';
import 'package:dharride/core/theme/app_theme.dart';
import 'package:dharride/data/demo/demo_data.dart';
import 'package:dharride/data/models/driver_model.dart';
import 'package:dharride/data/models/enums.dart';
import 'package:dharride/data/models/ride_model.dart';
import 'package:dharride/data/models/user_model.dart';
import 'package:dharride/data/repositories/api_repository_support.dart';
import 'package:dharride/data/repositories/driver_repository.dart';
import 'package:dharride/data/repositories/ride_repository.dart';
import 'package:dharride/data/session/session_manager.dart';
import 'package:dharride/features/customer/searching_driver_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:geolocator/geolocator.dart';

class FakeRealtimeTransport implements RealtimeTransport {
  final _eventsController = StreamController<RealtimeRawEvent>.broadcast();
  final _signalsController =
      StreamController<RealtimeTransportSignal>.broadcast();

  final List<String> connectTokens = [];
  final List<(String event, Map<String, dynamic> payload)> emittedEvents = [];
  bool failNextConnect = false;
  bool autoEmitConnected = true;
  Future<Map<String, dynamic>> Function(String event, Map<String, dynamic> payload)?
      onEmitWithAck;
  int connectCount = 0;
  int disconnectCount = 0;

  @override
  Stream<RealtimeRawEvent> get events => _eventsController.stream;

  @override
  Stream<RealtimeTransportSignal> get signals => _signalsController.stream;

  @override
  Future<void> connect({
    required Uri engineIoUri,
    required String namespace,
    required String accessToken,
  }) async {
    connectCount++;
    connectTokens.add(accessToken);
    if (failNextConnect) {
      failNextConnect = false;
      throw const RealtimeException(
        type: RealtimeErrorType.networkFailure,
        message: 'Simulated connect failure',
      );
    }
    if (autoEmitConnected) {
      _signalsController.add(
        const RealtimeTransportSignal(RealtimeTransportSignalType.connected),
      );
    }
  }

  @override
  Future<void> disconnect() async {
    disconnectCount++;
  }

  @override
  void emit(String event, Map<String, dynamic> payload) {
    emittedEvents.add((event, payload));
  }

  @override
  Future<Map<String, dynamic>> emitWithAck(
    String event,
    Map<String, dynamic> payload, {
    Duration timeout = const Duration(seconds: 10),
  }) async {
    emittedEvents.add((event, payload));
    if (onEmitWithAck != null) {
      return onEmitWithAck!(event, payload);
    }
    return const {'accepted': true};
  }

  void pushInboundEvent(String eventName, Map<String, dynamic> payload) {
    _eventsController.add(
      RealtimeRawEvent(eventName: eventName, payload: payload),
    );
  }

  void pushSignal(RealtimeTransportSignal signal) {
    _signalsController.add(signal);
  }

  @override
  void dispose() {
    _eventsController.close();
    _signalsController.close();
  }
}

class FakeTokenRefresher implements AuthTokenRefresher {
  int calls = 0;
  bool shouldFail = false;

  @override
  bool get isConfigured => true;

  @override
  Future<AuthTokenPair> refreshTokens(String refreshToken) async {
    calls++;
    if (shouldFail) {
      throw const ApiException(
        type: ApiErrorType.unauthorized,
        statusCode: 401,
        message: 'Refresh expired',
      );
    }
    return AuthTokenPair(
      accessToken: 'refreshed-socket-token-$calls',
      refreshToken: 'refreshed-rt-$calls',
      expiresAt: DateTime.now().toUtc().add(const Duration(hours: 1)),
    );
  }
}

class FakeDriverLocationAdapter implements DriverLocationPlatformAdapter {
  bool serviceEnabled = true;
  LocationPermission checkPerm = LocationPermission.whileInUse;
  LocationPermission requestPerm = LocationPermission.whileInUse;
  DriverPositionFix? initialFix;
  final _streamController = StreamController<DriverPositionFix>.broadcast();
  bool streamDisposed = false;

  @override
  Future<bool> isLocationServiceEnabled() async => serviceEnabled;

  @override
  Future<LocationPermission> checkPermission() async => checkPerm;

  @override
  Future<LocationPermission> requestPermission() async => requestPerm;

  @override
  Future<DriverPositionFix?> getCurrentPosition() async => initialFix;

  @override
  Future<DriverPositionFix?> getLastKnownPosition() async => initialFix;

  @override
  Stream<DriverPositionFix> getPositionStream({
    required Duration interval,
    int distanceFilterMeters = 5,
  }) =>
      _streamController.stream;

  void pushFix(DriverPositionFix fix) {
    if (!_streamController.isClosed) _streamController.add(fix);
  }

  @override
  Future<bool> openLocationSettings() async => true;

  @override
  Future<bool> openAppSettings() async => true;

  Future<void> dispose() async {
    streamDisposed = true;
    await _streamController.close();
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  const testContract = RealtimeEventContract(
    driverLocationEmitEvent: 'driver:location:update',
    driverAvailabilityEmitEvent: 'driver:availability',
    driverAcceptRideCommandEvent: 'driver:ride:accept',
    driverIncomingRideRequestEvent: 'driver:ride:incoming',
    driverRideRequestExpiredEvent: 'driver:ride:expired',
    driverLocationUpdateInboundEvent: 'driver:location:sync',
    customerRideRequestStatusEvent: 'customer:ride:status',
    customerDriverAcceptedEvent: 'customer:ride:accepted',
    customerDriverLocationEvent: 'customer:driver:location',
    customerDriverArrivingEvent: 'customer:driver:arriving',
    customerDriverArrivedEvent: 'customer:driver:arrived',
    customerRideStartedEvent: 'customer:ride:started',
    customerRideCompletedEvent: 'customer:ride:completed',
    rideCancelledEvent: 'ride:cancelled',
    rideStateSyncCommandEvent: 'ride:sync:request',
    rideStateSyncInboundEvent: 'ride:sync:state',
  );

  const validDevRealtimeConfig = RealtimeConfig(
    environment: ApiEnvironment.development,
    developmentSocketUrl: 'https://socket.dharride.test',
    namespace: '/realtime',
    initialReconnectDelay: Duration(milliseconds: 25),
    maxReconnectDelay: Duration(milliseconds: 100),
    maxReconnectAttempts: 3,
  );

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
  });

  group('RealtimeConfig & Socket.IO Architecture Tests', () {
    test('defaults to unconfigured and enforces WSS/HTTPS in production', () {
      final unconfigured = RealtimeConfig.fromEnvironment();
      expect(unconfigured.isConfigured, isFalse);
      expect(unconfigured.isValid, isFalse);
      expect(
        unconfigured.driverLocationEmitInterval,
        const Duration(seconds: 30),
      );

      const prodWs = RealtimeConfig(
        environment: ApiEnvironment.production,
        productionSocketUrl: 'ws://insecure.dharride.test',
      );
      expect(prodWs.isValid, isFalse);
      expect(prodWs.validationError, contains('WSS'));

      const prodWss = RealtimeConfig(
        environment: ApiEnvironment.production,
        productionSocketUrl: 'wss://rt.dharride.test/api',
      );
      expect(prodWss.isValid, isTrue);
      final eioUri = prodWss.buildEngineIoWebSocketUri()!;
      expect(eioUri.scheme, 'wss');
      expect(eioUri.path, '/api/socket.io/');
      expect(eioUri.queryParameters['EIO'], '4');
      expect(eioUri.queryParameters['transport'], 'websocket');
    });

    test('exposes unavailable state when unconfigured and prevents emits cleanly', () async {
      final transport = FakeRealtimeTransport();
      final service = RealtimeService(
        config: const RealtimeConfig(environment: ApiEnvironment.development),
        contract: testContract,
        transport: transport,
      );
      addTearDown(service.dispose);

      expect(service.currentState.status, RealtimeConnectionStatus.unavailable);
      expect(service.currentState.isUnavailable, isTrue);

      await expectLater(
        service.connect(),
        throwsA(
          isA<RealtimeException>()
              .having((e) => e.type, 'type', RealtimeErrorType.backendNotConfigured),
        ),
      );
      expect(transport.connectCount, 0);
    });

    test('authenticates with stored token, handles reconnect exponential backoff, and refreshes expired token', () async {
      final sessionService = AuthSessionService();
      await sessionService.saveSession(
        user: DemoData.demoCustomer,
        token: 'initial-socket-jwt',
        refreshToken: 'socket-refresh-1',
        expiresAt: DateTime.now().toUtc().add(const Duration(minutes: 30)),
      );

      final refresher = FakeTokenRefresher();
      final transport = FakeRealtimeTransport();
      final service = RealtimeService(
        config: validDevRealtimeConfig,
        contract: testContract,
        transport: transport,
        sessionService: sessionService,
        tokenRefresher: refresher,
        authenticatedUserIdProvider: () => DemoData.demoCustomer.id,
      );
      addTearDown(service.dispose);

      expect(service.computeBackoffDelay(1), const Duration(milliseconds: 25));
      expect(service.computeBackoffDelay(2), const Duration(milliseconds: 50));
      expect(service.computeBackoffDelay(3), const Duration(milliseconds: 100));
      expect(service.computeBackoffDelay(5), const Duration(milliseconds: 100));

      await service.connect();
      expect(service.currentState.status, RealtimeConnectionStatus.connected);
      expect(transport.connectTokens.last, 'initial-socket-jwt');

      // Simulate unexpected disconnect -> transitions to reconnecting & requests ride state sync after recovery.
      transport.pushSignal(
        const RealtimeTransportSignal(RealtimeTransportSignalType.disconnected),
      );
      await Future<void>.delayed(Duration.zero);
      expect(service.currentState.status, RealtimeConnectionStatus.reconnecting);

      await Future<void>.delayed(const Duration(milliseconds: 120));
      expect(service.currentState.status, RealtimeConnectionStatus.connected);
      expect(transport.connectCount, 2);
      expect(
        transport.emittedEvents.any((e) => e.$1 == 'ride:sync:request'),
        isTrue,
      );

      // Simulate auth rejection -> single-flight refresh and reconnect with new token.
      transport.pushSignal(
        const RealtimeTransportSignal(RealtimeTransportSignalType.authRejected),
      );
      await Future<void>.delayed(const Duration(milliseconds: 80));
      expect(refresher.calls, 1);
      expect(transport.connectTokens.last, 'refreshed-socket-token-1');
    });

    test('expires session once when authentication and token refresh both fail', () async {
      final sessionService = AuthSessionService();
      await sessionService.saveSession(
        user: DemoData.demoCustomer,
        token: 'bad-jwt',
        refreshToken: 'expired-rt',
        expiresAt: DateTime.now().toUtc().add(const Duration(minutes: 5)),
      );

      var expiredCallbacks = 0;
      final refresher = FakeTokenRefresher()..shouldFail = true;
      final transport = FakeRealtimeTransport();
      final service = RealtimeService(
        config: validDevRealtimeConfig,
        contract: testContract,
        transport: transport,
        sessionService: sessionService,
        tokenRefresher: refresher,
        onSessionExpired: () => expiredCallbacks++,
      );
      addTearDown(service.dispose);

      await service.connect();
      transport.pushSignal(
        const RealtimeTransportSignal(RealtimeTransportSignalType.authRejected),
      );
      await Future<void>.delayed(const Duration(milliseconds: 20));

      expect(expiredCallbacks, 1);
      expect(service.currentState.status, RealtimeConnectionStatus.error);
      expect(service.currentState.errorType, RealtimeErrorType.unauthorized);
      expect(await sessionService.getStoredToken(), isNull);
    });

    test('prevents duplicate listeners and cleanly removes listeners by handle or owner', () async {
      final sessionService = AuthSessionService();
      await sessionService.saveSession(
        user: DemoData.demoCustomer,
        token: 'jwt-ok',
        expiresAt: DateTime.now().toUtc().add(const Duration(hours: 1)),
      );

      final transport = FakeRealtimeTransport();
      final service = RealtimeService(
        config: validDevRealtimeConfig,
        contract: testContract,
        transport: transport,
        sessionService: sessionService,
        authenticatedUserIdProvider: () => DemoData.demoCustomer.id,
      );
      addTearDown(service.dispose);
      await service.connect();

      var callCount = 0;
      final handle1 = service.subscribe(
        'customer:driver:location',
        listenerId: 'loc-listener',
        ownerKey: 'activeRideScreen',
        onEvent: (_) => callCount++,
      );
      // Duplicate registration with same listenerId replaces cleanly.
      service.subscribe(
        'customer:driver:location',
        listenerId: 'loc-listener',
        ownerKey: 'activeRideScreen',
        onEvent: (_) => callCount++,
      );
      expect(service.listenerCountForEvent('customer:driver:location'), 1);

      transport.pushInboundEvent('customer:driver:location', {
        'rideId': 'RIDE-100',
        'driverId': 'drv_01',
        'customerId': DemoData.demoCustomer.id,
        'latitude': 18.1872,
        'longitude': 76.0420,
        'timestamp': DateTime.now().toUtc().toIso8601String(),
      });
      await Future<void>.delayed(Duration.zero);
      expect(callCount, 1);

      handle1.cancel();
      expect(service.listenerCountForEvent('customer:driver:location'), 0);

      service.subscribe(
        'ride:cancelled',
        listenerId: 'cancel-listener',
        ownerKey: 'screenA',
        onEvent: (_) => callCount++,
      );
      service.removeListenersForOwner('screenA');
      expect(service.listenerCountForEvent('ride:cancelled'), 0);
    });

    test('parses valid Driver/Customer events and rejects malformed or unauthorized payloads', () {
      const parser = RealtimeEventParser(testContract);
      final now = DateTime.utc(2026, 12, 1, 10, 0);

      final incoming = parser.parseEvent(
        eventName: 'driver:ride:incoming',
        authenticatedDriverId: 'drv_01',
        now: now,
        payload: {
          'batchNumber': 2,
          'batchSize': RideDispatchRules.batchSize,
          'responseWindowSeconds': 15,
          'ride': {
            'id': 'RIDE-500',
            'customerId': 'cust_1',
            'customerName': 'Suresh',
            'customerPhone': '9822000001',
            'pickup': {'placeName': 'Bus Stand', 'address': 'Bus Stand', 'latitude': 18.1865, 'longitude': 76.0410},
            'destination': {'placeName': 'Station', 'address': 'Station', 'latitude': 18.1750, 'longitude': 76.0300},
            'suggestedFare': 30,
          },
        },
      );
      expect(incoming, isA<IncomingRideRequestEvent>());
      final incEvent = incoming as IncomingRideRequestEvent;
      expect(incEvent.batchNumber, 2);
      expect(incEvent.batchSize, 4);
      expect(incEvent.responseWindowSeconds, 15);

      // Invalid GPS coordinates (0,0) rejected strictly.
      expect(
        () => parser.parseEvent(
          eventName: 'customer:driver:location',
          payload: {
            'rideId': 'RIDE-500',
            'driverId': 'drv_01',
            'latitude': 0.0,
            'longitude': 0.0,
          },
        ),
        throwsA(isA<RealtimeEventValidationException>()),
      );

      // Cross-customer payload rejected strictly.
      expect(
        () => parser.parseEvent(
          eventName: 'customer:ride:accepted',
          authenticatedUserId: 'cust_actual',
          payload: {
            'rideId': 'RIDE-500',
            'customerId': 'cust_other',
            'driverId': 'drv_01',
            'driverName': 'Ramesh',
            'driverPhone': '9422054321',
            'autoNumber': 'MH-25-AZ-4589',
          },
        ),
        throwsA(isA<RealtimeEventValidationException>()),
      );
    });
  });

  group('Driver GPS & Customer Live Tracking Readiness Tests', () {
    setUp(() {
      FlutterSecureStorage.setMockInitialValues({});
    });

    test('handles GPS disabled, permission denied, 30s deduplication, H3 indexing, and stops when offline', () async {
      final adapter = FakeDriverLocationAdapter()
        ..serviceEnabled = false
        ..initialFix = DriverPositionFix(
          latitude: 18.1870,
          longitude: 76.0415,
          timestamp: DateTime.now().toUtc(),
        );
      addTearDown(adapter.dispose);

      final container = ProviderContainer(
        overrides: [
          driverLocationPlatformAdapterProvider.overrideWithValue(adapter),
          repositoryDataSourceModeProvider.overrideWithValue(RepositoryDataSourceMode.mock),
        ],
      );
      addTearDown(container.dispose);

      final publisher = container.read(driverLocationPublisherProvider.notifier);

      // 1. GPS hardware disabled
      expect(await publisher.startTracking(driverId: 'drv_01'), isFalse);
      expect(
        container.read(driverLocationPublisherProvider).status,
        DriverLocationTrackingStatus.gpsDisabled,
      );

      // 2. Permission denied
      adapter
        ..serviceEnabled = true
        ..checkPerm = LocationPermission.denied
        ..requestPerm = LocationPermission.denied;
      expect(await publisher.startTracking(driverId: 'drv_01'), isFalse);
      expect(
        container.read(driverLocationPublisherProvider).status,
        DriverLocationTrackingStatus.permissionDenied,
      );

      // 3. Permission permanently denied
      adapter.checkPerm = LocationPermission.deniedForever;
      expect(await publisher.startTracking(driverId: 'drv_01'), isFalse);
      expect(
        container.read(driverLocationPublisherProvider).status,
        DriverLocationTrackingStatus.permissionPermanentlyDenied,
      );

      // 4. Active tracking updates H3, suppresses stationary duplicates, and stops on offline
      adapter
        ..checkPerm = LocationPermission.whileInUse
        ..requestPerm = LocationPermission.whileInUse;
      expect(await publisher.startTracking(driverId: 'drv_01'), isTrue);

      var state = container.read(driverLocationPublisherProvider);
      expect(state.status, DriverLocationTrackingStatus.active);
      expect(state.publishCount, 1);
      expect(state.h3Index, isNotNull);

      // Duplicate fix within min displacement + 30s interval is suppressed
      publisher.handlePositionFix(
        DriverPositionFix(
          latitude: 18.187001,
          longitude: 76.041501,
          timestamp: DateTime.now().toUtc(),
        ),
      );
      expect(container.read(driverLocationPublisherProvider).publishCount, 1);

      // Significant movement (>5m) when interval elapsed / forced publishes cleanly
      await publisher.stopTracking();
      expect(
        container.read(driverLocationPublisherProvider).status,
        DriverLocationTrackingStatus.stopped,
      );
      publisher.handlePositionFix(
        DriverPositionFix(
          latitude: 18.1900,
          longitude: 76.0450,
          timestamp: DateTime.now().toUtc(),
        ),
      );
      expect(
        container.read(driverLocationPublisherProvider).publishCount,
        1,
        reason: 'Stopped publisher must ignore fixes when offline',
      );
    });

    test('CustomerLiveTracking detects stale GPS, connection loss, reconnect sync, and authoritative dispatch', () async {
      final sessionService = AuthSessionService();
      await sessionService.saveSession(
        user: DemoData.demoCustomer,
        token: 'jwt-live-track',
        expiresAt: DateTime.now().toUtc().add(const Duration(hours: 1)),
      );

      final transport = FakeRealtimeTransport();
      final service = RealtimeService(
        config: validDevRealtimeConfig,
        contract: testContract,
        transport: transport,
        sessionService: sessionService,
        authenticatedUserIdProvider: () => DemoData.demoCustomer.id,
      );

      final container = ProviderContainer(
        overrides: [
          realtimeConfigProvider.overrideWithValue(validDevRealtimeConfig),
          realtimeEventContractProvider.overrideWithValue(testContract),
          realtimeServiceProvider.overrideWithValue(service),
        ],
      );
      addTearDown(container.dispose);

      await service.connect();

      final rideRepo = container.read(rideRepositoryProvider.notifier);
      final ride = rideRepo.createRideRequest(
        customer: DemoData.demoCustomer,
        pickup: DemoData.popularPlaces[0].toLocationPoint(),
        destination: DemoData.popularPlaces[1].toLocationPoint(),
      );

      // First atomic driver acceptance succeeds; competing driver cannot hijack.
      final firstAccepted = rideRepo.applyAuthoritativeDriverAcceptance(
        DriverAcceptedRideEvent(
          rideId: ride.id,
          driverId: DemoData.demoDriver.id,
          driverName: DemoData.demoDriver.name,
          driverPhone: DemoData.demoDriver.phone,
          autoNumber: DemoData.demoDriver.autoNumber,
          acceptedAt: DateTime.now().toUtc(),
          receivedAt: DateTime.now().toUtc(),
        ),
      );
      expect(firstAccepted, isTrue);

      final secondRejected = rideRepo.applyAuthoritativeDriverAcceptance(
        DriverAcceptedRideEvent(
          rideId: ride.id,
          driverId: 'drv_other',
          driverName: 'Other Driver',
          driverPhone: '9999999999',
          autoNumber: 'MH-25-ZZ-0001',
          acceptedAt: DateTime.now().toUtc(),
          receivedAt: DateTime.now().toUtc(),
        ),
      );
      expect(secondRejected, isFalse);

      // Bind customer live tracking & ingest live coordinates + stale threshold check
      final tracking = container.read(customerLiveTrackingProvider.notifier);
      tracking.bindToRide(rideId: ride.id, driverId: DemoData.demoDriver.id);

      transport.pushInboundEvent('customer:driver:location', {
        'rideId': ride.id,
        'driverId': DemoData.demoDriver.id,
        'customerId': DemoData.demoCustomer.id,
        'latitude': 18.1885,
        'longitude': 76.0430,
        'timestamp': DateTime.now().toUtc().toIso8601String(),
      });
      await Future<void>.delayed(Duration.zero);

      var liveState = container.read(customerLiveTrackingProvider);
      expect(liveState.hasLocation, isTrue);
      expect(liveState.isStale, isFalse);
      expect(liveState.latitude, 18.1885);

      tracking.evaluateStaleness(
        now: DateTime.now().toUtc().add(const Duration(minutes: 20)),
      );
      expect(container.read(customerLiveTrackingProvider).isStale, isTrue);

      // Connection loss flagged cleanly
      transport.pushSignal(
        const RealtimeTransportSignal(RealtimeTransportSignalType.networkError),
      );
      await Future<void>.delayed(Duration.zero);
      expect(container.read(customerLiveTrackingProvider).isConnectionLost, isTrue);

      // Authoritative cancellation transitions active ride safely & refuses stale restart
      final cancelled = rideRepo.applyAuthoritativeCancellation(
        RideCancelledEvent(
          rideId: ride.id,
          cancelledByRole: UserRole.driver,
          cancelledByUserId: DemoData.demoDriver.id,
          reason: 'Vehicle has a technical problem.',
          cancelledAt: DateTime.now().toUtc(),
          receivedAt: DateTime.now().toUtc(),
        ),
      );
      expect(cancelled, isTrue);
      expect(
        container.read(rideRepositoryProvider).activeRide?.status,
        RideStatus.cancelled,
      );

      final staleSyncRejected = rideRepo.applyAuthoritativeRideSync(
        ride.copyWith(status: RideStatus.rideStarted),
      );
      expect(staleSyncRejected, isFalse);
    });

    testWidgets('SearchingDriverScreen surfaces unavailable state when unconfigured in api mode and accepts only on authoritative event', (WidgetTester tester) async {
      // 1. Unconfigured API mode exposes explicit unavailable/error state without fake acceptance.
      final unconfiguredContainer = ProviderContainer(
        overrides: [
          repositoryDataSourceModeProvider.overrideWithValue(RepositoryDataSourceMode.api),
          realtimeConfigProvider.overrideWithValue(
            const RealtimeConfig(environment: ApiEnvironment.development),
          ),
        ],
      );
      addTearDown(unconfiguredContainer.dispose);

      final unconfiguredRide =
          unconfiguredContainer.read(rideRepositoryProvider.notifier).createRideRequest(
                customer: DemoData.demoCustomer,
                pickup: DemoData.popularPlaces[0].toLocationPoint(),
                destination: DemoData.popularPlaces[1].toLocationPoint(),
              );

      await tester.pumpWidget(
        UncontrolledProviderScope(
          container: unconfiguredContainer,
          child: MaterialApp(
            theme: AppTheme.lightTheme,
            home: const SearchingDriverScreen(enableDevTools: false),
          ),
        ),
      );
      await tester.pump();
      expect(find.text('Unable to Search for Drivers'), findsOneWidget);
      expect(
        find.textContaining('Socket.IO server URL is not configured'),
        findsOneWidget,
      );
      expect(
        unconfiguredContainer.read(rideRepositoryProvider).activeRide?.id,
        unconfiguredRide.id,
      );
      expect(
        unconfiguredContainer.read(rideRepositoryProvider).activeRide?.status,
        RideStatus.searching,
      );

      // 2. Configured real-time transport accepts ride ONLY upon server event.
      final sessionService = AuthSessionService();
      await sessionService.saveSession(
        user: DemoData.demoCustomer,
        token: 'jwt-search-screen',
        expiresAt: DateTime.now().toUtc().add(const Duration(hours: 1)),
      );
      final transport = FakeRealtimeTransport();
      final service = RealtimeService(
        config: validDevRealtimeConfig,
        contract: testContract,
        transport: transport,
        sessionService: sessionService,
        authenticatedUserIdProvider: () => DemoData.demoCustomer.id,
      );
      await service.connect();

      final liveContainer = ProviderContainer(
        overrides: [
          repositoryDataSourceModeProvider.overrideWithValue(RepositoryDataSourceMode.api),
          realtimeConfigProvider.overrideWithValue(validDevRealtimeConfig),
          realtimeEventContractProvider.overrideWithValue(testContract),
          realtimeServiceProvider.overrideWithValue(service),
        ],
      );
      addTearDown(liveContainer.dispose);

      final liveRide =
          liveContainer.read(rideRepositoryProvider.notifier).createRideRequest(
                customer: DemoData.demoCustomer,
                pickup: DemoData.popularPlaces[0].toLocationPoint(),
                destination: DemoData.popularPlaces[1].toLocationPoint(),
              );

      await tester.pumpWidget(
        UncontrolledProviderScope(
          container: liveContainer,
          child: MaterialApp(
            theme: AppTheme.lightTheme,
            home: const SearchingDriverScreen(
              key: ValueKey('configured-search'),
              enableDevTools: false,
            ),
          ),
        ),
      );
      await tester.pump();
      expect(find.text('Searching for nearby auto-rickshaws...'), findsOneWidget);

      transport.pushInboundEvent('customer:ride:accepted', {
        'rideId': liveRide.id,
        'customerId': DemoData.demoCustomer.id,
        'driverId': 'drv_srv_1',
        'driverName': 'Ramesh Shinde',
        'driverPhone': '9422054321',
        'autoNumber': 'MH-25-AZ-4589',
        'acceptedAt': DateTime.now().toUtc().toIso8601String(),
      });
      await tester.pump();
      await tester.pump();

      expect(find.text('Driver Accepted Your Ride!'), findsOneWidget);
      expect(
        liveContainer.read(rideRepositoryProvider).activeRide?.driverId,
        'drv_srv_1',
      );
    });
  });
}
