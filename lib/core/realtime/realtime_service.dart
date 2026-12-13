import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../data/session/session_manager.dart';
import '../config/realtime_config.dart';
import '../network/api_client.dart';
import '../network/api_exception.dart';
import '../network/auth_token_refresher.dart';
import '../services/auth_session_service.dart';
import 'realtime_events.dart';

/// Connection lifecycle states for the centralized real-time client.
enum RealtimeConnectionStatus {
  disconnected,
  connecting,
  connected,
  reconnecting,
  unavailable,
  error,
}

/// Categorized real-time transport and authentication errors.
enum RealtimeErrorType {
  backendNotConfigured,
  unauthorized,
  tokenRefreshFailed,
  networkFailure,
  timeout,
  validationError,
  serverError,
}

/// Typed real-time exception without exposing tokens or sensitive payloads.
class RealtimeException implements Exception {
  final RealtimeErrorType type;
  final String message;
  final bool canRetry;

  const RealtimeException({
    required this.type,
    required this.message,
    this.canRetry = true,
  });

  @override
  String toString() => 'RealtimeException(${type.name}): $message';
}

/// Snapshot describing the active connection and reconnect progress.
@immutable
class RealtimeConnectionState {
  final RealtimeConnectionStatus status;
  final int reconnectAttempt;
  final DateTime? lastConnectedAt;
  final DateTime? lastDisconnectedAt;
  final String? errorMessage;
  final RealtimeErrorType? errorType;

  const RealtimeConnectionState({
    this.status = RealtimeConnectionStatus.disconnected,
    this.reconnectAttempt = 0,
    this.lastConnectedAt,
    this.lastDisconnectedAt,
    this.errorMessage,
    this.errorType,
  });

  bool get isConnected => status == RealtimeConnectionStatus.connected;
  bool get isReconnecting => status == RealtimeConnectionStatus.reconnecting;
  bool get isUnavailable => status == RealtimeConnectionStatus.unavailable;

  RealtimeConnectionState copyWith({
    RealtimeConnectionStatus? status,
    int? reconnectAttempt,
    DateTime? lastConnectedAt,
    DateTime? lastDisconnectedAt,
    String? errorMessage,
    bool clearError = false,
    RealtimeErrorType? errorType,
  }) {
    return RealtimeConnectionState(
      status: status ?? this.status,
      reconnectAttempt: reconnectAttempt ?? this.reconnectAttempt,
      lastConnectedAt: lastConnectedAt ?? this.lastConnectedAt,
      lastDisconnectedAt: lastDisconnectedAt ?? this.lastDisconnectedAt,
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
      errorType: clearError ? null : (errorType ?? this.errorType),
    );
  }
}

/// Raw inbound Socket.IO event frame emitted by a [RealtimeTransport].
@immutable
class RealtimeRawEvent {
  final String eventName;
  final Map<String, dynamic> payload;

  const RealtimeRawEvent({
    required this.eventName,
    required this.payload,
  });
}

/// Internal transport lifecycle signal.
enum RealtimeTransportSignalType {
  connected,
  disconnected,
  authRejected,
  networkError,
}

@immutable
class RealtimeTransportSignal {
  final RealtimeTransportSignalType type;
  final String? message;

  const RealtimeTransportSignal(this.type, {this.message});
}

/// Transport abstraction allowing Engine.IO/Socket.IO WebSocket delivery in
/// production and deterministic fake transports in unit tests.
abstract class RealtimeTransport {
  Stream<RealtimeRawEvent> get events;
  Stream<RealtimeTransportSignal> get signals;

  Future<void> connect({
    required Uri engineIoUri,
    required String namespace,
    required String accessToken,
  });

  Future<void> disconnect();

  void emit(String event, Map<String, dynamic> payload);

  Future<Map<String, dynamic>> emitWithAck(
    String event,
    Map<String, dynamic> payload, {
    Duration timeout = const Duration(seconds: 10),
  });

  void dispose();
}

/// Lightweight Socket.IO (Engine.IO v4 WebSocket) transport backed by `dart:io`
/// [WebSocket] with zero extra third-party package dependencies.
class SocketIoWebSocketTransport implements RealtimeTransport {
  final _eventsController = StreamController<RealtimeRawEvent>.broadcast();
  final _signalsController =
      StreamController<RealtimeTransportSignal>.broadcast();

  WebSocket? _socket;
  StreamSubscription<dynamic>? _socketSub;
  String _namespace = '/';
  String _pendingAuthToken = '';
  bool _socketIoHandshakeComplete = false;
  int _nextAckId = 1;
  final Map<int, Completer<Map<String, dynamic>>> _pendingAcks = {};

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
    await disconnect();
    _namespace = namespace.trim().isEmpty ? '/' : namespace.trim();
    _pendingAuthToken = accessToken;
    _socketIoHandshakeComplete = false;

    try {
      final socket = await WebSocket.connect(
        engineIoUri.toString(),
        headers: {
          if (accessToken.isNotEmpty) 'Authorization': 'Bearer $accessToken',
        },
      );
      _socket = socket;
      _socketSub = socket.listen(
        _handleFrame,
        onError: (_) {
          _failPendingAcks('WebSocket connection error.');
          if (!_signalsController.isClosed) {
            _signalsController.add(
              const RealtimeTransportSignal(
                RealtimeTransportSignalType.networkError,
                message: 'Real-time connection encountered a network error.',
              ),
            );
          }
        },
        onDone: () {
          _socketIoHandshakeComplete = false;
          _failPendingAcks('Real-time connection closed.');
          if (!_signalsController.isClosed) {
            _signalsController.add(
              const RealtimeTransportSignal(
                RealtimeTransportSignalType.disconnected,
                message: 'Real-time connection closed.',
              ),
            );
          }
        },
        cancelOnError: false,
      );
    } on WebSocketException {
      throw const RealtimeException(
        type: RealtimeErrorType.networkFailure,
        message: 'Unable to establish WebSocket connection to real-time server.',
      );
    } on SocketException {
      throw const RealtimeException(
        type: RealtimeErrorType.networkFailure,
        message: 'Network error connecting to real-time server.',
      );
    }
  }

  void _handleFrame(dynamic rawData) {
    if (rawData is! String || rawData.isEmpty) return;

    // Engine.IO heartbeat
    if (rawData == '2') {
      _socket?.add('3');
      return;
    }

    // Engine.IO open packet ("0{...}") -> initiate Socket.IO CONNECT ("40")
    if (rawData.startsWith('0')) {
      final authJson = jsonEncode({'token': _pendingAuthToken});
      final nsPrefix = _namespace == '/' ? '' : '$_namespace,';
      _socket?.add('40$nsPrefix$authJson');
      return;
    }

    // Socket.IO CONNECT ack ("40" or "40/nsp,{...}")
    if (rawData.startsWith('40')) {
      _socketIoHandshakeComplete = true;
      _pendingAuthToken = '';
      if (!_signalsController.isClosed) {
        _signalsController.add(
          const RealtimeTransportSignal(RealtimeTransportSignalType.connected),
        );
      }
      return;
    }

    // Socket.IO CONNECT_ERROR ("44{...}")
    if (rawData.startsWith('44')) {
      _pendingAuthToken = '';
      final isUnauthorized = rawData.toLowerCase().contains('unauthorized') ||
          rawData.contains('401') ||
          rawData.toLowerCase().contains('token');
      if (!_signalsController.isClosed) {
        _signalsController.add(
          RealtimeTransportSignal(
            isUnauthorized
                ? RealtimeTransportSignalType.authRejected
                : RealtimeTransportSignalType.networkError,
            message: isUnauthorized
                ? 'Real-time authentication rejected.'
                : 'Real-time namespace connection rejected.',
          ),
        );
      }
      return;
    }

    // Socket.IO ACK ("43<id>[...]")
    if (rawData.startsWith('43')) {
      _handleAckFrame(rawData);
      return;
    }

    // Socket.IO EVENT ("42[...]" or "42/nsp,[...]")
    if (rawData.startsWith('42')) {
      _handleEventFrame(rawData);
    }
  }

  void _handleAckFrame(String frame) {
    final bracketIdx = frame.indexOf('[');
    if (bracketIdx <= 2) return;
    var idSegment = frame.substring(2, bracketIdx);
    if (idSegment.contains(',')) {
      idSegment = idSegment.split(',').last;
    }
    final ackId = int.tryParse(idSegment);
    if (ackId == null) return;
    final completer = _pendingAcks.remove(ackId);
    if (completer == null || completer.isCompleted) return;

    try {
      final decoded = jsonDecode(frame.substring(bracketIdx));
      if (decoded is List && decoded.isNotEmpty && decoded.first is Map) {
        completer.complete(Map<String, dynamic>.from(decoded.first as Map));
      } else if (decoded is Map) {
        completer.complete(Map<String, dynamic>.from(decoded));
      } else {
        completer.complete(const <String, dynamic>{});
      }
    } catch (_) {
      completer.completeError(
        const RealtimeException(
          type: RealtimeErrorType.validationError,
          message: 'Malformed acknowledgement payload.',
        ),
      );
    }
  }

  void _handleEventFrame(String frame) {
    final bracketIdx = frame.indexOf('[');
    if (bracketIdx < 2) return;
    try {
      final decoded = jsonDecode(frame.substring(bracketIdx));
      if (decoded is! List || decoded.isEmpty || decoded.first is! String) {
        return;
      }
      final eventName = (decoded.first as String).trim();
      final Map<String, dynamic> payload =
          decoded.length > 1 && decoded[1] is Map
              ? Map<String, dynamic>.from(decoded[1] as Map)
              : const <String, dynamic>{};

      if (eventName.isNotEmpty && !_eventsController.isClosed) {
        _eventsController.add(
          RealtimeRawEvent(eventName: eventName, payload: payload),
        );
      }
    } catch (_) {
      // Ignore malformed JSON frames cleanly.
    }
  }

  @override
  void emit(String event, Map<String, dynamic> payload) {
    if (_socket == null || !_socketIoHandshakeComplete) {
      throw const RealtimeException(
        type: RealtimeErrorType.networkFailure,
        message: 'Cannot emit event while real-time socket is disconnected.',
      );
    }
    final nsPrefix = _namespace == '/' ? '' : '$_namespace,';
    _socket!.add('42$nsPrefix${jsonEncode([event, payload])}');
  }

  @override
  Future<Map<String, dynamic>> emitWithAck(
    String event,
    Map<String, dynamic> payload, {
    Duration timeout = const Duration(seconds: 10),
  }) async {
    if (_socket == null || !_socketIoHandshakeComplete) {
      throw const RealtimeException(
        type: RealtimeErrorType.networkFailure,
        message: 'Cannot emit acknowledged command while disconnected.',
      );
    }
    final ackId = _nextAckId++;
    final completer = Completer<Map<String, dynamic>>();
    _pendingAcks[ackId] = completer;

    final nsPrefix = _namespace == '/' ? '' : '$_namespace,';
    _socket!.add('42$nsPrefix$ackId${jsonEncode([event, payload])}');

    return completer.future.timeout(
      timeout,
      onTimeout: () {
        _pendingAcks.remove(ackId);
        throw const RealtimeException(
          type: RealtimeErrorType.timeout,
          message: 'Real-time command timed out waiting for server confirmation.',
        );
      },
    );
  }

  void _failPendingAcks(String message) {
    if (_pendingAcks.isEmpty) return;
    final entries = _pendingAcks.values.toList();
    _pendingAcks.clear();
    for (final c in entries) {
      if (!c.isCompleted) {
        c.completeError(
          RealtimeException(
            type: RealtimeErrorType.networkFailure,
            message: message,
          ),
        );
      }
    }
  }

  @override
  Future<void> disconnect() async {
    _pendingAuthToken = '';
    _socketIoHandshakeComplete = false;
    _failPendingAcks('Disconnected from real-time server.');
    await _socketSub?.cancel();
    _socketSub = null;
    final socket = _socket;
    _socket = null;
    if (socket != null) {
      try {
        await socket.close();
      } catch (_) {}
    }
  }

  @override
  void dispose() {
    unawaited(disconnect());
    if (!_eventsController.isClosed) _eventsController.close();
    if (!_signalsController.isClosed) _signalsController.close();
  }
}

/// Handle returned when subscribing to a real-time event; [cancel] removes the
/// exact registration safely.
class RealtimeSubscriptionHandle {
  final VoidCallback _onCancel;
  bool _cancelled = false;

  RealtimeSubscriptionHandle(this._onCancel);

  bool get isCancelled => _cancelled;

  void cancel() {
    if (_cancelled) return;
    _cancelled = true;
    _onCancel();
  }
}

class _ListenerRegistration {
  final String listenerId;
  final String ownerKey;
  final void Function(Map<String, dynamic> payload) callback;

  const _ListenerRegistration({
    required this.listenerId,
    required this.ownerKey,
    required this.callback,
  });
}

/// Centralized Socket.IO real-time client manager for DharRide.
///
/// Reuses [AuthSessionService] and [AuthTokenRefresher] without duplicating
/// authentication state, prevents duplicate listeners, supports controlled
/// exponential-backoff reconnection, and exposes validated typed events.
class RealtimeService {
  final RealtimeConfig config;
  final RealtimeEventContract contract;
  final RealtimeTransport _transport;
  final AuthSessionService _sessionService;
  final AuthTokenRefresher _tokenRefresher;
  final VoidCallback? onSessionExpired;
  final String? Function()? authenticatedUserIdProvider;
  final String? Function()? authenticatedDriverIdProvider;

  late final RealtimeEventParser _parser;

  final _connectionStateController =
      StreamController<RealtimeConnectionState>.broadcast();
  final _typedEventController =
      StreamController<RealtimeInboundEvent>.broadcast();

  RealtimeConnectionState _connectionState = const RealtimeConnectionState();
  StreamSubscription<RealtimeRawEvent>? _rawEventSub;
  StreamSubscription<RealtimeTransportSignal>? _signalSub;
  Timer? _reconnectTimer;
  Future<AuthTokenPair>? _inFlightRefresh;

  bool _manualDisconnect = true;
  bool _disposed = false;
  bool _sessionExpirationNotified = false;

  /// Keyed by eventName -> (listenerId -> registration) to prevent duplicates.
  final Map<String, Map<String, _ListenerRegistration>> _listenersByEvent = {};

  RealtimeService({
    required this.config,
    required this.contract,
    RealtimeTransport? transport,
    AuthSessionService? sessionService,
    AuthTokenRefresher? tokenRefresher,
    this.onSessionExpired,
    this.authenticatedUserIdProvider,
    this.authenticatedDriverIdProvider,
  })  : _transport = transport ?? SocketIoWebSocketTransport(),
        _sessionService = sessionService ?? AuthSessionService(),
        _tokenRefresher =
            tokenRefresher ?? const UnconfiguredAuthTokenRefresher() {
    _parser = RealtimeEventParser(contract);
    if (!config.isValid) {
      _connectionState = RealtimeConnectionState(
        status: RealtimeConnectionStatus.unavailable,
        errorType: RealtimeErrorType.backendNotConfigured,
        errorMessage: config.validationError,
      );
    }
    _rawEventSub = _transport.events.listen(_handleInboundRawEvent);
    _signalSub = _transport.signals.listen(_handleTransportSignal);
  }

  RealtimeConnectionState get currentState => _connectionState;
  Stream<RealtimeConnectionState> get connectionStates =>
      _connectionStateController.stream;
  Stream<RealtimeInboundEvent> get events => _typedEventController.stream;

  /// Computes bounded exponential backoff delay for [attempt] (1-based).
  Duration computeBackoffDelay(int attempt) {
    final safeAttempt = attempt < 1 ? 1 : attempt;
    final factor = math.pow(config.backoffMultiplier, safeAttempt - 1);
    final rawMs =
        (config.initialReconnectDelay.inMilliseconds * factor).round();
    final clampedMs = math.min(
      config.maxReconnectDelay.inMilliseconds,
      math.max(config.initialReconnectDelay.inMilliseconds, rawMs),
    );
    return Duration(milliseconds: clampedMs);
  }

  /// Connects using the stored backend-issued access token (refreshing if needed).
  Future<void> connect() async {
    if (_disposed) return;

    if (!config.isValid) {
      _setConnectionState(
        RealtimeConnectionState(
          status: RealtimeConnectionStatus.unavailable,
          errorType: RealtimeErrorType.backendNotConfigured,
          errorMessage: config.validationError,
        ),
      );
      throw RealtimeException(
        type: RealtimeErrorType.backendNotConfigured,
        message: config.validationError ?? 'Socket.IO server not configured.',
        canRetry: false,
      );
    }

    _manualDisconnect = false;
    _reconnectTimer?.cancel();
    _reconnectTimer = null;

    _setConnectionState(
      _connectionState.copyWith(
        status: _connectionState.reconnectAttempt > 0
            ? RealtimeConnectionStatus.reconnecting
            : RealtimeConnectionStatus.connecting,
        clearError: true,
      ),
    );

    final token = await _resolveValidAccessToken();
    if (token == null || token.isEmpty) {
      _manualDisconnect = true;
      _setConnectionState(
        _connectionState.copyWith(
          status: RealtimeConnectionStatus.error,
          errorType: RealtimeErrorType.unauthorized,
          errorMessage: 'Authentication required for real-time connection.',
        ),
      );
      throw const RealtimeException(
        type: RealtimeErrorType.unauthorized,
        message: 'Authentication required for real-time connection.',
        canRetry: false,
      );
    }

    final wsUri = config.buildEngineIoWebSocketUri();
    if (wsUri == null) {
      _setConnectionState(
        _connectionState.copyWith(
          status: RealtimeConnectionStatus.unavailable,
          errorType: RealtimeErrorType.backendNotConfigured,
          errorMessage: config.validationError,
        ),
      );
      throw RealtimeException(
        type: RealtimeErrorType.backendNotConfigured,
        message: config.validationError ?? 'Invalid Socket.IO URI.',
        canRetry: false,
      );
    }

    _sessionExpirationNotified = false;

    try {
      await _transport.connect(
        engineIoUri: wsUri,
        namespace: config.namespace,
        accessToken: token,
      );
    } on RealtimeException catch (e) {
      _setConnectionState(
        _connectionState.copyWith(
          status: RealtimeConnectionStatus.error,
          errorType: e.type,
          errorMessage: e.message,
        ),
      );
      if (e.canRetry && !_manualDisconnect) {
        _scheduleReconnect();
      }
      rethrow;
    }
  }

  /// Registers a deduplicated listener for [eventName]. Repeated registrations
  /// with the same `(eventName, listenerId)` replace rather than stacking.
  RealtimeSubscriptionHandle subscribe(
    String eventName, {
    required String listenerId,
    String ownerKey = 'global',
    required void Function(Map<String, dynamic> payload) onEvent,
  }) {
    final cleanEvent = eventName.trim();
    final cleanId = listenerId.trim();
    if (cleanEvent.isEmpty || cleanId.isEmpty) {
      return RealtimeSubscriptionHandle(() {});
    }

    final bucket =
        _listenersByEvent.putIfAbsent(cleanEvent, () => <String, _ListenerRegistration>{});
    bucket[cleanId] = _ListenerRegistration(
      listenerId: cleanId,
      ownerKey: ownerKey,
      callback: onEvent,
    );

    return RealtimeSubscriptionHandle(() {
      final eventBucket = _listenersByEvent[cleanEvent];
      eventBucket?.remove(cleanId);
      if (eventBucket != null && eventBucket.isEmpty) {
        _listenersByEvent.remove(cleanEvent);
      }
    });
  }

  /// Removes every listener associated with [ownerKey] (e.g. on screen dispose).
  void removeListenersForOwner(String ownerKey) {
    final emptyEvents = <String>[];
    _listenersByEvent.forEach((eventName, bucket) {
      bucket.removeWhere((_, reg) => reg.ownerKey == ownerKey);
      if (bucket.isEmpty) emptyEvents.add(eventName);
    });
    for (final key in emptyEvents) {
      _listenersByEvent.remove(key);
    }
  }

  /// Count of currently active registered raw listeners (useful for diagnostics/tests).
  int listenerCountForEvent(String eventName) =>
      _listenersByEvent[eventName.trim()]?.length ?? 0;

  /// Emits an unacknowledged event when connected and [eventName] is configured.
  void emitEvent(String eventName, Map<String, dynamic> payload) {
    final clean = eventName.trim();
    if (!contract.isEventConfigured(clean)) {
      throw const RealtimeException(
        type: RealtimeErrorType.backendNotConfigured,
        message: 'Real-time event contract is pending backend integration.',
        canRetry: false,
      );
    }
    if (!config.isValid) {
      throw RealtimeException(
        type: RealtimeErrorType.backendNotConfigured,
        message: config.validationError ?? 'Real-time server not configured.',
        canRetry: false,
      );
    }
    if (!_connectionState.isConnected) {
      throw const RealtimeException(
        type: RealtimeErrorType.networkFailure,
        message: 'Real-time connection is offline.',
        canRetry: true,
      );
    }
    _transport.emit(clean, payload);
  }

  /// Emits a command requiring backend acknowledgement (never assumes success locally).
  Future<Map<String, dynamic>> emitWithAck(
    String eventName,
    Map<String, dynamic> payload, {
    Duration? timeout,
  }) async {
    final clean = eventName.trim();
    if (!contract.isEventConfigured(clean) || !config.isValid) {
      throw const RealtimeException(
        type: RealtimeErrorType.backendNotConfigured,
        message: 'Real-time command contract is pending backend configuration.',
        canRetry: false,
      );
    }
    if (!_connectionState.isConnected) {
      throw const RealtimeException(
        type: RealtimeErrorType.networkFailure,
        message: 'Cannot execute real-time command while disconnected.',
        canRetry: true,
      );
    }
    return _transport.emitWithAck(
      clean,
      payload,
      timeout: timeout ?? config.ackTimeout,
    );
  }

  /// Requests state synchronization after reconnection if configured.
  void requestRideStateSync({String? rideId}) {
    if (!_connectionState.isConnected) return;
    if (!contract.isEventConfigured(contract.rideStateSyncCommandEvent)) return;
    _transport.emit(contract.rideStateSyncCommandEvent, {
      if (rideId != null && rideId.isNotEmpty) 'rideId': rideId,
      'requestedAt': DateTime.now().toUtc().toIso8601String(),
    });
  }

  Future<void> disconnect() async {
    _manualDisconnect = true;
    _reconnectTimer?.cancel();
    _reconnectTimer = null;
    await _transport.disconnect();
    _setConnectionState(
      _connectionState.copyWith(
        status: config.isValid
            ? RealtimeConnectionStatus.disconnected
            : RealtimeConnectionStatus.unavailable,
        reconnectAttempt: 0,
        lastDisconnectedAt: DateTime.now().toUtc(),
        clearError: config.isValid,
      ),
    );
  }

  void _handleTransportSignal(RealtimeTransportSignal signal) {
    if (_disposed) return;
    switch (signal.type) {
      case RealtimeTransportSignalType.connected:
        final wasReconnecting = _connectionState.reconnectAttempt > 0;
        _reconnectTimer?.cancel();
        _reconnectTimer = null;
        _setConnectionState(
          _connectionState.copyWith(
            status: RealtimeConnectionStatus.connected,
            reconnectAttempt: 0,
            lastConnectedAt: DateTime.now().toUtc(),
            clearError: true,
          ),
        );
        if (wasReconnecting) {
          requestRideStateSync();
        }
        break;
      case RealtimeTransportSignalType.authRejected:
        unawaited(_handleAuthRejection(signal.message));
        break;
      case RealtimeTransportSignalType.networkError:
        _setConnectionState(
          _connectionState.copyWith(
            status: RealtimeConnectionStatus.error,
            errorType: RealtimeErrorType.networkFailure,
            errorMessage: signal.message ?? 'Real-time network error.',
            lastDisconnectedAt: DateTime.now().toUtc(),
          ),
        );
        if (!_manualDisconnect) {
          _scheduleReconnect();
        }
        break;
      case RealtimeTransportSignalType.disconnected:
        _setConnectionState(
          _connectionState.copyWith(
            status: _manualDisconnect
                ? RealtimeConnectionStatus.disconnected
                : RealtimeConnectionStatus.reconnecting,
            lastDisconnectedAt: DateTime.now().toUtc(),
          ),
        );
        if (!_manualDisconnect) {
          _scheduleReconnect();
        }
        break;
    }
  }

  Future<void> _handleAuthRejection(String? message) async {
    final refreshToken = await _sessionService.getStoredRefreshToken();
    if (refreshToken != null && refreshToken.isNotEmpty) {
      try {
        await _refreshTokensSingleFlight(refreshToken);
        if (!_manualDisconnect && !_disposed) {
          await connect();
        }
        return;
      } on ApiException {
        // Refresh failed -> fall through to session expiration.
      }
    }

    _manualDisconnect = true;
    _reconnectTimer?.cancel();
    _reconnectTimer = null;
    await _expireSessionOnce();
    _setConnectionState(
      _connectionState.copyWith(
        status: RealtimeConnectionStatus.error,
        errorType: RealtimeErrorType.unauthorized,
        errorMessage: message ?? 'Session expired. Please log in again.',
      ),
    );
  }

  void _scheduleReconnect() {
    if (_disposed || _manualDisconnect || !config.isValid) return;
    if (_reconnectTimer?.isActive == true) return;

    final nextAttempt = _connectionState.reconnectAttempt + 1;
    if (nextAttempt > config.maxReconnectAttempts) {
      _setConnectionState(
        _connectionState.copyWith(
          status: RealtimeConnectionStatus.error,
          errorType: RealtimeErrorType.networkFailure,
          errorMessage: 'Unable to reconnect to real-time updates.',
        ),
      );
      return;
    }

    final delay = computeBackoffDelay(nextAttempt);
    _setConnectionState(
      _connectionState.copyWith(
        status: RealtimeConnectionStatus.reconnecting,
        reconnectAttempt: nextAttempt,
      ),
    );

    _reconnectTimer = Timer(delay, () {
      _reconnectTimer = null;
      if (_disposed || _manualDisconnect) return;
      unawaited(
        connect().catchError((_) {
          // Next reconnect attempt is scheduled cleanly by connect/signal handlers.
        }),
      );
    });
  }

  Future<String?> _resolveValidAccessToken() async {
    final stored = await _sessionService.getStoredToken();
    if (stored != null && stored.isNotEmpty) return stored;

    final refreshToken = await _sessionService.getStoredRefreshToken();
    if (refreshToken == null || refreshToken.isEmpty) {
      if (await _sessionService.hasExpiredRefreshToken()) {
        await _expireSessionOnce();
      }
      return null;
    }

    try {
      final renewed = await _refreshTokensSingleFlight(refreshToken);
      return renewed.accessToken;
    } on ApiException catch (e) {
      if (e.isUnauthorized ||
          e.isForbidden ||
          e.isInvalidResponse ||
          e.isClientError ||
          e.isBackendNotConfigured) {
        if (!e.isBackendNotConfigured) {
          await _expireSessionOnce();
        }
      }
      return null;
    }
  }

  Future<AuthTokenPair> _refreshTokensSingleFlight(String refreshToken) {
    final existing = _inFlightRefresh;
    if (existing != null) return existing;

    final completer = Completer<AuthTokenPair>();
    _inFlightRefresh = completer.future;

    () async {
      try {
        final pair = await _tokenRefresher.refreshTokens(refreshToken);
        final cleanAccess = pair.accessToken.trim();
        if (cleanAccess.isEmpty) {
          throw const ApiException(
            type: ApiErrorType.invalidResponse,
            message: 'Refreshed token payload invalid.',
          );
        }
        final nextRefresh =
            (pair.refreshToken != null && pair.refreshToken!.trim().isNotEmpty)
                ? pair.refreshToken!.trim()
                : refreshToken;
        await _sessionService.saveAuthTokens(
          accessToken: cleanAccess,
          refreshToken: nextRefresh,
          expiresAt: pair.expiresAt,
          refreshExpiresAt: pair.refreshExpiresAt,
        );
        completer.complete(
          AuthTokenPair(
            accessToken: cleanAccess,
            refreshToken: nextRefresh,
            expiresAt: pair.expiresAt,
            refreshExpiresAt: pair.refreshExpiresAt,
          ),
        );
      } on ApiException catch (e) {
        completer.completeError(e);
      } catch (_) {
        completer.completeError(
          const ApiException(
            type: ApiErrorType.networkFailure,
            message: 'Unable to refresh session.',
          ),
        );
      } finally {
        _inFlightRefresh = null;
      }
    }();

    return completer.future;
  }

  Future<void> _expireSessionOnce() async {
    await _sessionService.clearSession();
    if (!_sessionExpirationNotified) {
      _sessionExpirationNotified = true;
      onSessionExpired?.call();
    }
  }

  void _handleInboundRawEvent(RealtimeRawEvent raw) {
    if (_disposed) return;

    // Parse & validate strictly before notifying listeners or streams.
    try {
      final parsed = _parser.parseEvent(
        eventName: raw.eventName,
        payload: raw.payload,
        authenticatedUserId: authenticatedUserIdProvider?.call(),
        authenticatedDriverId: authenticatedDriverIdProvider?.call(),
      );

      if (!_typedEventController.isClosed) {
        _typedEventController.add(parsed);
      }

      final bucket = _listenersByEvent[raw.eventName.trim()];
      if (bucket != null && bucket.isNotEmpty) {
        for (final reg in bucket.values.toList()) {
          reg.callback(raw.payload);
        }
      }
    } on RealtimeEventValidationException {
      // Reject malformed or unauthorized payloads silently without mutating state.
    }
  }

  void _setConnectionState(RealtimeConnectionState next) {
    _connectionState = next;
    if (!_connectionStateController.isClosed) {
      _connectionStateController.add(next);
    }
  }

  void dispose() {
    if (_disposed) return;
    _disposed = true;
    _manualDisconnect = true;
    _reconnectTimer?.cancel();
    _reconnectTimer = null;
    unawaited(_rawEventSub?.cancel());
    unawaited(_signalSub?.cancel());
    _listenersByEvent.clear();
    _transport.dispose();
    if (!_connectionStateController.isClosed) {
      _connectionStateController.close();
    }
    if (!_typedEventController.isClosed) {
      _typedEventController.close();
    }
  }
}

/// Shared Riverpod provider for [RealtimeService].
final realtimeServiceProvider = Provider<RealtimeService>((ref) {
  final config = ref.watch(realtimeConfigProvider);
  final contract = ref.watch(realtimeEventContractProvider);
  final refresher = ref.watch(authTokenRefresherProvider);

  final service = RealtimeService(
    config: config,
    contract: contract,
    tokenRefresher: refresher,
    authenticatedUserIdProvider: () => ref.read(currentUserProvider)?.id,
    authenticatedDriverIdProvider: () => ref.read(currentDriverProvider)?.id,
    onSessionExpired: () {
      ref.read(currentDriverProvider.notifier).setDriver(null);
      ref.read(currentUserProvider.notifier).logout();
    },
  );
  ref.onDispose(service.dispose);
  return service;
});
