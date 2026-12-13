import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'api_config.dart';

/// Environment-driven configuration for Socket.IO real-time connectivity.
///
/// Server URL and namespace are injected at build/run time via `--dart-define`:
/// - `DHARRIDE_SOCKET_URL` (override for any environment)
/// - `DHARRIDE_DEV_SOCKET_URL` (used in development mode; supports http/https/ws/wss)
/// - `DHARRIDE_PROD_SOCKET_URL` (used in production mode; requires https or wss)
/// - `DHARRIDE_SOCKET_NAMESPACE` (optional Socket.IO namespace; defaults to `/`)
/// - `DHARRIDE_DRIVER_GPS_INTERVAL_SEC` (optional driver GPS emit interval; defaults to `30`)
///
/// Never bundles fake production socket endpoints or credentials.
@immutable
class RealtimeConfig {
  static const String _envSocketUrl = String.fromEnvironment('DHARRIDE_SOCKET_URL');
  static const String _envDevSocketUrl = String.fromEnvironment('DHARRIDE_DEV_SOCKET_URL');
  static const String _envProdSocketUrl = String.fromEnvironment('DHARRIDE_PROD_SOCKET_URL');
  static const String _envNamespace = String.fromEnvironment('DHARRIDE_SOCKET_NAMESPACE');
  static const String _envGpsIntervalSec = String.fromEnvironment('DHARRIDE_DRIVER_GPS_INTERVAL_SEC');
  static const String _envMode = String.fromEnvironment('DHARRIDE_ENV');

  static const Duration defaultDriverLocationInterval = Duration(seconds: 30);
  static const Duration defaultCustomerStaleThreshold = Duration(minutes: 15);
  static const Duration defaultInitialReconnectDelay = Duration(seconds: 2);
  static const Duration defaultMaxReconnectDelay = Duration(seconds: 30);
  static const int defaultMaxReconnectAttempts = 6;
  static const Duration defaultAckTimeout = Duration(seconds: 10);

  final ApiEnvironment environment;
  final String developmentSocketUrl;
  final String productionSocketUrl;
  final String overrideSocketUrl;
  final String namespace;
  final Duration driverLocationEmitInterval;
  final Duration customerTrackingStaleThreshold;
  final Duration initialReconnectDelay;
  final Duration maxReconnectDelay;
  final double backoffMultiplier;
  final int maxReconnectAttempts;
  final Duration ackTimeout;

  const RealtimeConfig({
    required this.environment,
    this.developmentSocketUrl = '',
    this.productionSocketUrl = '',
    this.overrideSocketUrl = '',
    this.namespace = '/',
    this.driverLocationEmitInterval = defaultDriverLocationInterval,
    this.customerTrackingStaleThreshold = defaultCustomerStaleThreshold,
    this.initialReconnectDelay = defaultInitialReconnectDelay,
    this.maxReconnectDelay = defaultMaxReconnectDelay,
    this.backoffMultiplier = 2.0,
    this.maxReconnectAttempts = defaultMaxReconnectAttempts,
    this.ackTimeout = defaultAckTimeout,
  });

  factory RealtimeConfig.fromEnvironment() {
    final normalizedMode = _envMode.trim().toLowerCase();
    final ApiEnvironment env;
    if (normalizedMode == 'production' || normalizedMode == 'prod') {
      env = ApiEnvironment.production;
    } else if (normalizedMode == 'development' || normalizedMode == 'dev') {
      env = ApiEnvironment.development;
    } else {
      env = kReleaseMode ? ApiEnvironment.production : ApiEnvironment.development;
    }

    final parsedSeconds = int.tryParse(_envGpsIntervalSec.trim());
    final gpsInterval = (parsedSeconds != null && parsedSeconds > 0)
        ? Duration(seconds: parsedSeconds)
        : defaultDriverLocationInterval;

    final rawNamespace = _envNamespace.trim();
    final normalizedNamespace = rawNamespace.isEmpty
        ? '/'
        : (rawNamespace.startsWith('/') ? rawNamespace : '/$rawNamespace');

    return RealtimeConfig(
      environment: env,
      developmentSocketUrl: _envDevSocketUrl.trim(),
      productionSocketUrl: _envProdSocketUrl.trim(),
      overrideSocketUrl: _envSocketUrl.trim(),
      namespace: normalizedNamespace,
      driverLocationEmitInterval: gpsInterval,
    );
  }

  String get rawSocketUrl {
    final override = overrideSocketUrl.trim();
    if (override.isNotEmpty) return override;
    return environment == ApiEnvironment.production
        ? productionSocketUrl.trim()
        : developmentSocketUrl.trim();
  }

  bool get isConfigured => rawSocketUrl.isNotEmpty;

  /// Parsed and validated Socket.IO server URI, or `null` if unconfigured/invalid.
  Uri? get socketUri {
    final raw = rawSocketUrl;
    if (raw.isEmpty) return null;

    final parsed = Uri.tryParse(raw);
    if (parsed == null || !parsed.hasScheme || parsed.host.trim().isEmpty) {
      return null;
    }

    final scheme = parsed.scheme.toLowerCase();
    if (environment == ApiEnvironment.production) {
      if (scheme != 'https' && scheme != 'wss') return null;
    } else {
      if (scheme != 'http' &&
          scheme != 'https' &&
          scheme != 'ws' &&
          scheme != 'wss') {
        return null;
      }
    }

    return parsed;
  }

  bool get isValid => socketUri != null;

  String? get validationError {
    final raw = rawSocketUrl;
    if (raw.isEmpty) {
      return 'Real-time Socket.IO server URL is not configured for ${environment.name}.';
    }
    final parsed = Uri.tryParse(raw);
    if (parsed == null || !parsed.hasScheme || parsed.host.trim().isEmpty) {
      return 'Invalid Socket.IO server URL configuration.';
    }
    final scheme = parsed.scheme.toLowerCase();
    if (environment == ApiEnvironment.production &&
        scheme != 'https' &&
        scheme != 'wss') {
      return 'Production Socket.IO URL must use WSS or HTTPS.';
    }
    if (scheme != 'http' &&
        scheme != 'https' &&
        scheme != 'ws' &&
        scheme != 'wss') {
      return 'Socket.IO server URL must use WS, WSS, HTTP, or HTTPS.';
    }
    return null;
  }

  /// Resolves the Engine.IO v4 WebSocket handshake URI (`?EIO=4&transport=websocket`).
  Uri? buildEngineIoWebSocketUri() {
    final base = socketUri;
    if (base == null) return null;

    final wsScheme =
        (base.scheme.toLowerCase() == 'https' || base.scheme.toLowerCase() == 'wss')
            ? 'wss'
            : 'ws';

    final cleanPath = base.path.endsWith('/')
        ? base.path.substring(0, base.path.length - 1)
        : base.path;

    final mergedQuery = <String, String>{
      ...base.queryParameters,
      'EIO': '4',
      'transport': 'websocket',
    };

    return base.replace(
      scheme: wsScheme,
      path: '$cleanPath/socket.io/',
      queryParameters: mergedQuery,
    );
  }
}

/// Isolated, configurable Socket.IO event identifier contract.
///
/// Event identifiers intentionally default to empty strings until the backend
/// real-time contract is finalized—never invent final event names here.
/// Override at startup or in tests via explicit named parameters.
@immutable
class RealtimeEventContract {
  // Driver outbound & inbound events (pending backend contract)
  final String driverLocationEmitEvent;
  final String driverAvailabilityEmitEvent;
  final String driverAcceptRideCommandEvent;
  final String driverIncomingRideRequestEvent;
  final String driverRideRequestExpiredEvent;
  final String driverLocationUpdateInboundEvent;

  // Customer events (pending backend contract)
  final String customerRideRequestStatusEvent;
  final String customerDriverAcceptedEvent;
  final String customerDriverLocationEvent;
  final String customerDriverArrivingEvent;
  final String customerDriverArrivedEvent;
  final String customerRideStartedEvent;
  final String customerRideCompletedEvent;

  // Shared ride cancellation & reconnect sync events (pending backend contract)
  final String rideCancelledEvent;
  final String rideStateSyncCommandEvent;
  final String rideStateSyncInboundEvent;

  const RealtimeEventContract({
    this.driverLocationEmitEvent = '',
    this.driverAvailabilityEmitEvent = '',
    this.driverAcceptRideCommandEvent = '',
    this.driverIncomingRideRequestEvent = '',
    this.driverRideRequestExpiredEvent = '',
    this.driverLocationUpdateInboundEvent = '',
    this.customerRideRequestStatusEvent = '',
    this.customerDriverAcceptedEvent = '',
    this.customerDriverLocationEvent = '',
    this.customerDriverArrivingEvent = '',
    this.customerDriverArrivedEvent = '',
    this.customerRideStartedEvent = '',
    this.customerRideCompletedEvent = '',
    this.rideCancelledEvent = '',
    this.rideStateSyncCommandEvent = '',
    this.rideStateSyncInboundEvent = '',
  });

  bool isEventConfigured(String eventName) => eventName.trim().isNotEmpty;

  /// All configured inbound event names mapped safely without duplicates.
  Set<String> get configuredInboundEvents {
    return {
      driverIncomingRideRequestEvent,
      driverRideRequestExpiredEvent,
      driverLocationUpdateInboundEvent,
      customerRideRequestStatusEvent,
      customerDriverAcceptedEvent,
      customerDriverLocationEvent,
      customerDriverArrivingEvent,
      customerDriverArrivedEvent,
      customerRideStartedEvent,
      customerRideCompletedEvent,
      rideCancelledEvent,
      rideStateSyncInboundEvent,
    }.map((e) => e.trim()).where((e) => e.isNotEmpty).toSet();
  }
}

/// Shared Riverpod provider for environment-driven [RealtimeConfig].
final realtimeConfigProvider = Provider<RealtimeConfig>((ref) {
  return RealtimeConfig.fromEnvironment();
});

/// Shared Riverpod provider for configurable [RealtimeEventContract].
final realtimeEventContractProvider = Provider<RealtimeEventContract>((ref) {
  return const RealtimeEventContract();
});

