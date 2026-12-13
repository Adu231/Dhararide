import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../data/models/enums.dart';
import '../../data/models/notification_model.dart';
import '../../data/models/notification_settings_model.dart';
import '../../data/models/user_model.dart';
import '../../data/repositories/api_repository_support.dart';
import '../../data/repositories/notification_repository.dart';
import '../../data/session/session_manager.dart';
import '../localization/app_strings.dart';
import '../network/api_client.dart';
import '../network/api_exception.dart';
import '../network/auth_token_refresher.dart';
import 'local_notification_service.dart';

/// Availability of the Firebase SDK / FCM runtime.
enum FcmServiceStatus {
  uninitialized,
  sdkUnavailable,
  ready,
  permissionDenied,
  error,
}

/// Notification runtime permission state for FCM push delivery.
enum FcmPermissionStatus {
  notDetermined,
  authorized,
  provisional,
  denied,
  permanentlyDenied,
  unavailable,
}

/// Lifecycle sync state for the backend FCM device-token registration contract.
enum FcmTokenSyncStatus {
  unregistered,
  registering,
  registered,
  pendingBackend,
  mockSkipped,
  unregistering,
  error,
}

/// Origin lifecycle state of an incoming FCM message.
enum FcmMessageSource {
  foreground,
  backgroundTap,
  terminatedTap,
}

/// Typed failure reasons returned by [FcmPushService].
enum FcmErrorType {
  firebaseUnavailable,
  backendNotConfigured,
  permissionDenied,
  unauthenticated,
  networkFailure,
  invalidPayload,
  unauthorizedNotification,
}

/// Endpoint contract paths for authenticated FCM device-token management.
///
/// Defaults remain empty until backend endpoint contracts are finalized via
/// `--dart-define=DHARRIDE_FCM_REGISTER_PATH`,
/// `--dart-define=DHARRIDE_FCM_REFRESH_PATH`, and
/// `--dart-define=DHARRIDE_FCM_UNREGISTER_PATH` (or explicit constructor overrides).
@immutable
class FcmEndpointConfig {
  static const String _envRegisterPath =
      String.fromEnvironment('DHARRIDE_FCM_REGISTER_PATH');
  static const String _envRefreshPath =
      String.fromEnvironment('DHARRIDE_FCM_REFRESH_PATH');
  static const String _envUnregisterPath =
      String.fromEnvironment('DHARRIDE_FCM_UNREGISTER_PATH');

  final String registerEndpointPath;
  final String refreshEndpointPath;
  final String unregisterEndpointPath;

  const FcmEndpointConfig({
    this.registerEndpointPath = '',
    this.refreshEndpointPath = '',
    this.unregisterEndpointPath = '',
  });

  factory FcmEndpointConfig.fromEnvironment() {
    return FcmEndpointConfig(
      registerEndpointPath: _envRegisterPath.trim(),
      refreshEndpointPath: _envRefreshPath.trim(),
      unregisterEndpointPath: _envUnregisterPath.trim(),
    );
  }

  bool get hasRegisterEndpoint => registerEndpointPath.trim().isNotEmpty;
  bool get hasRefreshEndpoint =>
      refreshEndpointPath.trim().isNotEmpty || hasRegisterEndpoint;
  bool get hasUnregisterEndpoint => unregisterEndpointPath.trim().isNotEmpty;

  String get effectiveRefreshPath => refreshEndpointPath.trim().isNotEmpty
      ? refreshEndpointPath.trim()
      : registerEndpointPath.trim();
}

/// Normalized incoming FCM message independent of Firebase SDK package version.
@immutable
class FcmRemoteMessage {
  final String? messageId;
  final String? title;
  final String? body;
  final Map<String, dynamic> data;
  final DateTime? sentTime;
  final FcmMessageSource source;

  const FcmRemoteMessage({
    this.messageId,
    this.title,
    this.body,
    this.data = const {},
    this.sentTime,
    this.source = FcmMessageSource.foreground,
  });
}

/// Top-level background entrypoint hook ready for `FirebaseMessaging.onBackgroundMessage`.
@pragma('vm:entry-point')
Future<void> fcmBackgroundMessageHandler(FcmRemoteMessage message) async {
  // Background isolates must validate payload structure without mutating UI
  // state or trusting payload fields as ride-lifecycle authorization.
  FcmPayloadValidator.validate(message);
}

/// Platform/SDK adapter isolating `firebase_core` + `firebase_messaging` calls.
abstract class FcmGatewayAdapter {
  bool get isFirebaseAvailable;

  Future<void> initializeFirebase();
  Future<FcmPermissionStatus> getPermissionStatus();
  Future<FcmPermissionStatus> requestPermission();
  Future<String?> getToken();
  Stream<String> get onTokenRefresh;
  Stream<FcmRemoteMessage> get onForegroundMessage;
  Stream<FcmRemoteMessage> get onMessageOpenedApp;
  Future<FcmRemoteMessage?> getInitialMessage();
  void dispose();
}

/// Default pre-Firebase adapter used until `firebase_core` / `firebase_messaging`
/// and `google-services.json` are configured in the project.
class UnconfiguredFcmGatewayAdapter implements FcmGatewayAdapter {
  const UnconfiguredFcmGatewayAdapter();

  @override
  bool get isFirebaseAvailable => false;

  @override
  Future<void> initializeFirebase() async {}

  @override
  Future<FcmPermissionStatus> getPermissionStatus() async =>
      FcmPermissionStatus.unavailable;

  @override
  Future<FcmPermissionStatus> requestPermission() async =>
      FcmPermissionStatus.unavailable;

  @override
  Future<String?> getToken() async => null;

  @override
  Stream<String> get onTokenRefresh => const Stream<String>.empty();

  @override
  Stream<FcmRemoteMessage> get onForegroundMessage =>
      const Stream<FcmRemoteMessage>.empty();

  @override
  Stream<FcmRemoteMessage> get onMessageOpenedApp =>
      const Stream<FcmRemoteMessage>.empty();

  @override
  Future<FcmRemoteMessage?> getInitialMessage() async => null;

  @override
  void dispose() {}
}

/// Result of validating and parsing an incoming FCM payload.
@immutable
class FcmPayloadValidationResult {
  final bool isValid;
  final NotificationModel? notification;
  final String? deduplicationKey;
  final String? safeRoute;
  final String? errorReason;

  const FcmPayloadValidationResult._({
    required this.isValid,
    this.notification,
    this.deduplicationKey,
    this.safeRoute,
    this.errorReason,
  });

  const FcmPayloadValidationResult.valid({
    required NotificationModel notification,
    required String deduplicationKey,
    required String? safeRoute,
  }) : this._(
          isValid: true,
          notification: notification,
          deduplicationKey: deduplicationKey,
          safeRoute: safeRoute,
        );

  const FcmPayloadValidationResult.invalid(String reason)
      : this._(isValid: false, errorReason: reason);
}

/// Validates FCM payload integrity, internal deep-link safety, and role rules.
abstract final class FcmPayloadValidator {
  static const Set<String> _allowedRoutePrefixes = {
    '/customer/',
    '/driver/',
    '/ride-detail',
    '/support',
  };

  /// Validates [message] structure without trusting payload as backend auth.
  static FcmPayloadValidationResult validate(
    FcmRemoteMessage message, {
    UserRole? activeRole,
  }) {
    final data = Map<String, dynamic>.from(message.data);
    final rawId = (message.messageId?.trim().isNotEmpty == true)
        ? message.messageId!.trim()
        : (data['id'] as String?)?.trim() ?? '';

    if (rawId.isEmpty) {
      return const FcmPayloadValidationResult.invalid(
        'Missing required notification identifier.',
      );
    }

    final mergedTitle = (data['title'] as String?)?.trim().isNotEmpty == true
        ? (data['title'] as String).trim()
        : (data['titleEn'] as String?)?.trim().isNotEmpty == true
            ? (data['titleEn'] as String).trim()
            : (message.title ?? '').trim();

    final mergedBody = (data['message'] as String?)?.trim().isNotEmpty == true
        ? (data['message'] as String).trim()
        : (data['bodyEn'] as String?)?.trim().isNotEmpty == true
            ? (data['bodyEn'] as String).trim()
            : (message.body ?? '').trim();

    if (mergedTitle.isEmpty && mergedBody.isEmpty) {
      return const FcmPayloadValidationResult.invalid(
        'Notification payload missing both title and message content.',
      );
    }

    final normalizedMap = <String, dynamic>{
      ...data,
      'id': rawId,
      if (mergedTitle.isNotEmpty) 'title': mergedTitle,
      if (mergedBody.isNotEmpty) 'message': mergedBody,
      if (message.sentTime != null && !data.containsKey('createdAt'))
        'createdAt': message.sentTime!.toUtc().toIso8601String(),
    };

    // Sanitize unsafe or external deep links before parsing model.
    final rawDeepLink = (normalizedMap['deepLink'] as String?)?.trim();
    if (rawDeepLink != null &&
        rawDeepLink.isNotEmpty &&
        !isSafeInternalRoute(rawDeepLink)) {
      return const FcmPayloadValidationResult.invalid(
        'Rejected untrusted external or malformed notification deepLink.',
      );
    }

    final model = NotificationModel.fromPushPayload(normalizedMap);

    // Ride lifecycle notifications require an explicit rideId to prevent broken routes.
    if (model.type.isRideEvent &&
        (model.rideId == null || model.rideId!.trim().isEmpty)) {
      return const FcmPayloadValidationResult.invalid(
        'Ride notification payload missing required rideId.',
      );
    }

    final safeRoute = activeRole != null
        ? resolveSafeNavigationRoute(model, activeRole)
        : null;

    return FcmPayloadValidationResult.valid(
      notification: model,
      deduplicationKey: '$rawId:${model.type.name}:${model.rideId ?? ''}',
      safeRoute: safeRoute,
    );
  }

  /// Ensures tap destinations stay strictly inside trusted app routes.
  static bool isSafeInternalRoute(String route) {
    final clean = route.trim();
    if (clean.isEmpty || clean.contains('..') || clean.contains('://')) {
      return false;
    }
    if (!clean.startsWith('/')) return false;
    return _allowedRoutePrefixes.any(clean.startsWith);
  }

  /// Resolves role-safe navigation route while preserving existing notification routing.
  static String? resolveSafeNavigationRoute(
    NotificationModel model,
    UserRole role,
  ) {
    if (role == UserRole.admin) return null;

    if (model.deepLink != null && isSafeInternalRoute(model.deepLink!)) {
      // Prevent cross-role route leakage via deepLink.
      if (role == UserRole.customer && model.deepLink!.startsWith('/driver/')) {
        return '/customer/notifications';
      }
      if (role == UserRole.driver && model.deepLink!.startsWith('/customer/')) {
        return '/driver/notifications';
      }
      return model.deepLink!;
    }

    if (model.pushKind == PushNotificationKind.rideBookingReminder) {
      return role == UserRole.driver ? '/driver/home' : '/customer/home';
    }

    switch (model.type) {
      case NotificationType.newRideRequest:
        return role == UserRole.driver ? '/driver/home' : '/customer/searching';
      case NotificationType.rideAccepted:
      case NotificationType.driverArriving:
      case NotificationType.driverArrived:
      case NotificationType.rideStarted:
        return role == UserRole.driver
            ? '/driver/active-ride'
            : '/customer/active-ride';
      case NotificationType.rideCompleted:
        return role == UserRole.driver ? '/driver/rides' : '/customer/rating';
      case NotificationType.rideCancelled:
        return role == UserRole.driver ? '/driver/home' : '/customer/rides';
      case NotificationType.systemAlert:
      case NotificationType.announcement:
        return role == UserRole.driver
            ? '/driver/notifications'
            : '/customer/notifications';
    }
  }
}

/// Outcome returned when processing an incoming FCM push message.
@immutable
class FcmMessageProcessResult {
  final bool accepted;
  final bool isDuplicate;
  final bool displayedLocally;
  final String? navigationRoute;
  final FcmErrorType? rejectionReason;

  const FcmMessageProcessResult({
    required this.accepted,
    this.isDuplicate = false,
    this.displayedLocally = false,
    this.navigationRoute,
    this.rejectionReason,
  });
}

/// Immutable state snapshot exposed by [FcmPushService].
@immutable
class FcmPushState {
  final FcmServiceStatus status;
  final FcmPermissionStatus permissionStatus;
  final FcmTokenSyncStatus tokenSyncStatus;
  final bool hasActiveToken;
  final String? registeredUserId;
  final UserRole? registeredRole;
  final String? pendingNavigationRoute;
  final String? errorMessage;
  final FcmErrorType? errorType;

  const FcmPushState({
    this.status = FcmServiceStatus.uninitialized,
    this.permissionStatus = FcmPermissionStatus.notDetermined,
    this.tokenSyncStatus = FcmTokenSyncStatus.unregistered,
    this.hasActiveToken = false,
    this.registeredUserId,
    this.registeredRole,
    this.pendingNavigationRoute,
    this.errorMessage,
    this.errorType,
  });

  FcmPushState copyWith({
    FcmServiceStatus? status,
    FcmPermissionStatus? permissionStatus,
    FcmTokenSyncStatus? tokenSyncStatus,
    bool? hasActiveToken,
    String? registeredUserId,
    bool clearRegisteredIdentity = false,
    UserRole? registeredRole,
    String? pendingNavigationRoute,
    bool clearPendingNavigation = false,
    String? errorMessage,
    bool clearError = false,
    FcmErrorType? errorType,
  }) {
    return FcmPushState(
      status: status ?? this.status,
      permissionStatus: permissionStatus ?? this.permissionStatus,
      tokenSyncStatus: tokenSyncStatus ?? this.tokenSyncStatus,
      hasActiveToken: hasActiveToken ?? this.hasActiveToken,
      registeredUserId: clearRegisteredIdentity
          ? null
          : (registeredUserId ?? this.registeredUserId),
      registeredRole:
          clearRegisteredIdentity ? null : (registeredRole ?? this.registeredRole),
      pendingNavigationRoute: clearPendingNavigation
          ? null
          : (pendingNavigationRoute ?? this.pendingNavigationRoute),
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
      errorType: clearError ? null : (errorType ?? this.errorType),
    );
  }
}

/// Callback signature matching [LocalNotificationService.showNotificationForModel].
typedef FcmLocalNotificationDisplayer = Future<bool> Function(
  NotificationModel notification, {
  UserRole? userRole,
  bool isMr,
  bool playSound,
  bool enableVibration,
});

/// Centralized FCM initialization, token registration, message lifecycle, and
/// safe deep-link handler.
///
/// Security & reliability guarantees:
/// - Never logs FCM tokens or sensitive user metadata.
/// - Never treats push payloads as ride-state or auth overrides.
/// - Deduplicates notifications and token registrations cleanly.
/// - Never uploads device tokens when backend API config is missing.
class FcmPushService {
  static const int _maxDedupCacheSize = 200;

  final FcmGatewayAdapter _gateway;
  final ApiClient _apiClient;
  final FcmEndpointConfig _endpointConfig;
  final RepositoryDataSourceMode _dataSourceMode;
  final NotificationRepositoryNotifier _notificationRepo;
  final FcmLocalNotificationDisplayer _showLocalNotification;
  final NotificationSettingsModel Function() _readSettings;
  final UserModel? Function() _readCurrentUser;
  final bool Function() _readIsMarathi;
  final void Function(String route)? _onNavigate;

  final _stateController = StreamController<FcmPushState>.broadcast();
  FcmPushState _state = const FcmPushState();

  StreamSubscription<String>? _tokenRefreshSub;
  StreamSubscription<FcmRemoteMessage>? _foregroundSub;
  StreamSubscription<FcmRemoteMessage>? _openedAppSub;

  bool _listenersBound = false;
  bool _disposed = false;
  String? _currentToken;
  String? _lastSyncedTokenSignature;
  final List<String> _dedupQueue = <String>[];
  final Set<String> _dedupSet = <String>{};

  FcmPushService({
    required this._gateway,
    required this._apiClient,
    required this._endpointConfig,
    required this._dataSourceMode,
    required this._notificationRepo,
    FcmLocalNotificationDisplayer? showLocalNotification,
    required this._readSettings,
    required this._readCurrentUser,
    required this._readIsMarathi,
    this._onNavigate,
  }) : _showLocalNotification = showLocalNotification ??
            LocalNotificationService().showNotificationForModel;

  FcmPushState get currentState => _state;
  Stream<FcmPushState> get stateStream => _stateController.stream;

  /// Initializes Firebase integration, binds deduplicated lifecycle listeners,
  /// inspects terminated-state launch messages, and synchronizes device token.
  Future<void> initializeLifecycle({bool requestPermission = false}) async {
    if (_disposed) return;

    if (!_gateway.isFirebaseAvailable) {
      _setState(
        _state.copyWith(
          status: FcmServiceStatus.sdkUnavailable,
          permissionStatus: FcmPermissionStatus.unavailable,
          tokenSyncStatus: _dataSourceMode == RepositoryDataSourceMode.api
              ? FcmTokenSyncStatus.pendingBackend
              : FcmTokenSyncStatus.mockSkipped,
          errorType: FcmErrorType.firebaseUnavailable,
          errorMessage: 'Firebase Messaging SDK is not yet integrated.',
        ),
      );
      return;
    }

    try {
      await _gateway.initializeFirebase();
      var perm = await _gateway.getPermissionStatus();
      if (requestPermission && perm == FcmPermissionStatus.notDetermined) {
        perm = await _gateway.requestPermission();
      }

      if (perm == FcmPermissionStatus.denied ||
          perm == FcmPermissionStatus.permanentlyDenied) {
        _setState(
          _state.copyWith(
            status: FcmServiceStatus.permissionDenied,
            permissionStatus: perm,
            errorType: FcmErrorType.permissionDenied,
            errorMessage: 'Push notification permission was denied.',
          ),
        );
      } else {
        _setState(
          _state.copyWith(
            status: FcmServiceStatus.ready,
            permissionStatus: perm,
            clearError: true,
          ),
        );
      }

      _bindLifecycleListenersOnce();

      final initialMsg = await _gateway.getInitialMessage();
      if (initialMsg != null) {
        await handleIncomingMessage(
          FcmRemoteMessage(
            messageId: initialMsg.messageId,
            title: initialMsg.title,
            body: initialMsg.body,
            data: initialMsg.data,
            sentTime: initialMsg.sentTime,
            source: FcmMessageSource.terminatedTap,
          ),
        );
      }

      if (perm == FcmPermissionStatus.authorized ||
          perm == FcmPermissionStatus.provisional) {
        final token = await _gateway.getToken();
        if (token != null && token.trim().isNotEmpty) {
          _currentToken = token.trim();
          _setState(_state.copyWith(hasActiveToken: true));
          final activeUser = _readCurrentUser();
          if (activeUser != null) {
            await registerDeviceToken(
              token: _currentToken!,
              userId: activeUser.id,
              role: activeUser.role,
            );
          }
        }
      }
    } catch (_) {
      _setState(
        _state.copyWith(
          status: FcmServiceStatus.error,
          errorType: FcmErrorType.firebaseUnavailable,
          errorMessage: 'Unable to initialize Firebase Cloud Messaging.',
        ),
      );
    }
  }

  void _bindLifecycleListenersOnce() {
    if (_listenersBound) return;
    _listenersBound = true;

    _tokenRefreshSub = _gateway.onTokenRefresh.listen((newToken) {
      unawaited(handleTokenRefresh(newToken));
    });
    _foregroundSub = _gateway.onForegroundMessage.listen((msg) {
      unawaited(
        handleIncomingMessage(
          FcmRemoteMessage(
            messageId: msg.messageId,
            title: msg.title,
            body: msg.body,
            data: msg.data,
            sentTime: msg.sentTime,
            source: FcmMessageSource.foreground,
          ),
        ),
      );
    });
    _openedAppSub = _gateway.onMessageOpenedApp.listen((msg) {
      unawaited(
        handleIncomingMessage(
          FcmRemoteMessage(
            messageId: msg.messageId,
            title: msg.title,
            body: msg.body,
            data: msg.data,
            sentTime: msg.sentTime,
            source: FcmMessageSource.backgroundTap,
          ),
        ),
      );
    });
  }

  /// Registers the device's FCM token with the backend using authenticated requests.
  Future<bool> registerDeviceToken({
    required String token,
    required String userId,
    required UserRole role,
    String platform = 'android',
    String appVersion = '1.0.0',
  }) async {
    final cleanToken = token.trim();
    final cleanUserId = userId.trim();
    if (cleanToken.isEmpty || cleanUserId.isEmpty) {
      _setState(
        _state.copyWith(
          tokenSyncStatus: FcmTokenSyncStatus.error,
          errorType: FcmErrorType.unauthenticated,
          errorMessage: 'Authenticated user and device token required.',
        ),
      );
      return false;
    }

    _currentToken = cleanToken;
    final signature = '$cleanUserId:${role.name}:$cleanToken';
    if (_lastSyncedTokenSignature == signature &&
        _state.tokenSyncStatus == FcmTokenSyncStatus.registered) {
      // Prevent duplicate backend registration calls for identical active token.
      return true;
    }

    if (_dataSourceMode == RepositoryDataSourceMode.mock) {
      _setState(
        _state.copyWith(
          tokenSyncStatus: FcmTokenSyncStatus.mockSkipped,
          hasActiveToken: true,
          registeredUserId: cleanUserId,
          registeredRole: role,
          clearError: true,
        ),
      );
      return false;
    }

    if (!_apiClient.config.isValid || !_endpointConfig.hasRegisterEndpoint) {
      _setState(
        _state.copyWith(
          tokenSyncStatus: FcmTokenSyncStatus.pendingBackend,
          hasActiveToken: true,
          errorType: FcmErrorType.backendNotConfigured,
          errorMessage: 'FCM token registration endpoint is not configured.',
        ),
      );
      return false;
    }

    _setState(
      _state.copyWith(
        tokenSyncStatus: FcmTokenSyncStatus.registering,
        clearError: true,
      ),
    );

    try {
      await _apiClient.post<Map<String, dynamic>>(
        _endpointConfig.registerEndpointPath,
        body: {
          'fcmToken': cleanToken,
          'userId': cleanUserId,
          'role': role.name,
          'platform': platform,
          'appVersion': appVersion,
          'updatedAt': DateTime.now().toUtc().toIso8601String(),
        },
        authPolicy: ApiAuthPolicy.authenticated,
        allowAuthRetry: false,
      );

      _lastSyncedTokenSignature = signature;
      _setState(
        _state.copyWith(
          tokenSyncStatus: FcmTokenSyncStatus.registered,
          hasActiveToken: true,
          registeredUserId: cleanUserId,
          registeredRole: role,
          clearError: true,
        ),
      );
      return true;
    } on ApiException catch (e) {
      _setState(
        _state.copyWith(
          tokenSyncStatus: e.type == ApiErrorType.backendNotConfigured
              ? FcmTokenSyncStatus.pendingBackend
              : FcmTokenSyncStatus.error,
          errorType: e.type == ApiErrorType.backendNotConfigured
              ? FcmErrorType.backendNotConfigured
              : FcmErrorType.networkFailure,
          errorMessage: e.message,
        ),
      );
      return false;
    }
  }

  /// Handles FCM token rotation cleanly without duplicating identical uploads.
  Future<bool> handleTokenRefresh(String newToken) async {
    final cleanToken = newToken.trim();
    if (cleanToken.isEmpty) return false;
    _currentToken = cleanToken;

    final user = _readCurrentUser();
    if (user == null) {
      _setState(
        _state.copyWith(
          hasActiveToken: true,
          tokenSyncStatus: FcmTokenSyncStatus.unregistered,
        ),
      );
      return false;
    }

    if (_dataSourceMode == RepositoryDataSourceMode.mock) {
      return registerDeviceToken(
        token: cleanToken,
        userId: user.id,
        role: user.role,
      );
    }

    if (!_apiClient.config.isValid || !_endpointConfig.hasRefreshEndpoint) {
      _setState(
        _state.copyWith(
          tokenSyncStatus: FcmTokenSyncStatus.pendingBackend,
          hasActiveToken: true,
          errorType: FcmErrorType.backendNotConfigured,
          errorMessage: 'FCM token refresh endpoint is not configured.',
        ),
      );
      return false;
    }

    final signature = '${user.id}:${user.role.name}:$cleanToken';
    if (_lastSyncedTokenSignature == signature &&
        _state.tokenSyncStatus == FcmTokenSyncStatus.registered) {
      return true;
    }

    try {
      await _apiClient.post<Map<String, dynamic>>(
        _endpointConfig.effectiveRefreshPath,
        body: {
          'fcmToken': cleanToken,
          'userId': user.id,
          'role': user.role.name,
          'platform': 'android',
          'refreshedAt': DateTime.now().toUtc().toIso8601String(),
        },
        authPolicy: ApiAuthPolicy.authenticated,
        allowAuthRetry: false,
      );
      _lastSyncedTokenSignature = signature;
      _setState(
        _state.copyWith(
          tokenSyncStatus: FcmTokenSyncStatus.registered,
          hasActiveToken: true,
          registeredUserId: user.id,
          registeredRole: user.role,
          clearError: true,
        ),
      );
      return true;
    } on ApiException catch (e) {
      _setState(
        _state.copyWith(
          tokenSyncStatus: FcmTokenSyncStatus.error,
          errorType: FcmErrorType.networkFailure,
          errorMessage: e.message,
        ),
      );
      return false;
    }
  }

  /// Unregisters the active device token cleanly on logout or account removal.
  Future<void> unregisterOnLogout({
    String? userId,
    UserRole? role,
  }) async {
    final tokenToRemove = _currentToken;
    final targetUserId = userId ?? _state.registeredUserId;
    final targetRole = role ?? _state.registeredRole;

    _lastSyncedTokenSignature = null;

    if (_dataSourceMode == RepositoryDataSourceMode.api &&
        _apiClient.config.isValid &&
        _endpointConfig.hasUnregisterEndpoint &&
        tokenToRemove != null &&
        tokenToRemove.isNotEmpty) {
      _setState(
        _state.copyWith(tokenSyncStatus: FcmTokenSyncStatus.unregistering),
      );
      try {
        await _apiClient.post<Map<String, dynamic>>(
          _endpointConfig.unregisterEndpointPath,
          body: {
            'fcmToken': tokenToRemove,
            'userId': ?targetUserId,
            'role': ?targetRole?.name,
            'unregisteredAt': DateTime.now().toUtc().toIso8601String(),
          },
          authPolicy: ApiAuthPolicy.authenticated,
          allowAuthRetry: false,
        );
      } catch (_) {
        // Logout must still clear local push state even if network unregistration fails.
      }
    }

    _setState(
      _state.copyWith(
        tokenSyncStatus: FcmTokenSyncStatus.unregistered,
        clearRegisteredIdentity: true,
        clearPendingNavigation: true,
        clearError: true,
      ),
    );
  }

  /// Validates, deduplicates, filters by active role/user, stores in notification
  /// history, and triggers safe local banner/navigation for incoming FCM messages.
  Future<FcmMessageProcessResult> handleIncomingMessage(
    FcmRemoteMessage message, {
    bool showLocalBannerInForeground = true,
  }) async {
    final currentUser = _readCurrentUser();
    if (currentUser == null) {
      _setState(_state.copyWith(clearPendingNavigation: true));
      return const FcmMessageProcessResult(
        accepted: false,
        rejectionReason: FcmErrorType.unauthenticated,
      );
    }

    final validation = FcmPayloadValidator.validate(
      message,
      activeRole: currentUser.role,
    );
    if (!validation.isValid || validation.notification == null) {
      return const FcmMessageProcessResult(
        accepted: false,
        rejectionReason: FcmErrorType.invalidPayload,
      );
    }

    final model = validation.notification!;
    if (!model.isTargetedForUser(
      role: currentUser.role,
      userId: currentUser.id,
    )) {
      return const FcmMessageProcessResult(
        accepted: false,
        rejectionReason: FcmErrorType.unauthorizedNotification,
      );
    }

    final dedupKey = validation.deduplicationKey!;
    if (_dedupSet.contains(dedupKey)) {
      return FcmMessageProcessResult(
        accepted: true,
        isDuplicate: true,
        navigationRoute:
            message.source != FcmMessageSource.foreground ? validation.safeRoute : null,
      );
    }
    _rememberDedupKey(dedupKey);

    _notificationRepo.addNotification(model);

    final settings = _readSettings();
    final isMr = _readIsMarathi();
    var displayed = false;

    if (message.source == FcmMessageSource.foreground &&
        showLocalBannerInForeground &&
        _isNotificationAllowedBySettings(model, settings)) {
      // Reuse existing silent LocalNotificationService without introducing duplicate banners.
      displayed = await _showLocalNotification(
        model,
        userRole: currentUser.role,
        isMr: isMr,
        playSound: false,
        enableVibration: settings.vibration,
      );
    }

    String? navigatedRoute;
    if (message.source == FcmMessageSource.backgroundTap ||
        message.source == FcmMessageSource.terminatedTap) {
      navigatedRoute = validation.safeRoute;
      if (navigatedRoute != null) {
        if (message.source == FcmMessageSource.terminatedTap &&
            _onNavigate == null) {
          _setState(_state.copyWith(pendingNavigationRoute: navigatedRoute));
        } else {
          _onNavigate?.call(navigatedRoute);
        }
      }
    }

    return FcmMessageProcessResult(
      accepted: true,
      isDuplicate: false,
      displayedLocally: displayed,
      navigationRoute: navigatedRoute,
    );
  }

  /// Consumes and returns any pending terminated-launch navigation route once
  /// the user session is verified active; clears it cleanly if logged out.
  String? consumePendingNavigationRoute() {
    final route = _state.pendingNavigationRoute;
    _setState(_state.copyWith(clearPendingNavigation: true));
    if (route == null || _readCurrentUser() == null) return null;
    return FcmPayloadValidator.isSafeInternalRoute(route) ? route : null;
  }

  bool _isNotificationAllowedBySettings(
    NotificationModel model,
    NotificationSettingsModel settings,
  ) {
    if (model.type == NotificationType.newRideRequest) {
      return settings.bookingAlerts;
    }
    if (model.type.isRideEvent) {
      return settings.rideUpdates;
    }
    if (model.pushKind == PushNotificationKind.promotional) {
      return settings.promotionalAlerts;
    }
    return true;
  }

  void _rememberDedupKey(String key) {
    _dedupSet.add(key);
    _dedupQueue.add(key);
    if (_dedupQueue.length > _maxDedupCacheSize) {
      final oldest = _dedupQueue.removeAt(0);
      _dedupSet.remove(oldest);
    }
  }

  void _setState(FcmPushState next) {
    _state = next;
    if (!_disposed && !_stateController.isClosed) {
      _stateController.add(next);
    }
  }

  void dispose() {
    if (_disposed) return;
    _disposed = true;
    _listenersBound = false;
    unawaited(_tokenRefreshSub?.cancel());
    unawaited(_foregroundSub?.cancel());
    unawaited(_openedAppSub?.cancel());
    _gateway.dispose();
    if (!_stateController.isClosed) {
      _stateController.close();
    }
  }
}

final fcmEndpointConfigProvider = Provider<FcmEndpointConfig>((ref) {
  return FcmEndpointConfig.fromEnvironment();
});

final fcmGatewayAdapterProvider = Provider<FcmGatewayAdapter>((ref) {
  return const UnconfiguredFcmGatewayAdapter();
});

final fcmPushServiceProvider = Provider<FcmPushService>((ref) {
  final gateway = ref.watch(fcmGatewayAdapterProvider);
  final apiClient = ref.watch(apiClientProvider);
  final endpointConfig = ref.watch(fcmEndpointConfigProvider);
  final mode = ref.watch(repositoryDataSourceModeProvider);
  final notificationRepo = ref.read(notificationRepositoryProvider.notifier);
  final localNotifs = ref.read(localNotificationServiceProvider);

  final service = FcmPushService(
    gateway: gateway,
    apiClient: apiClient,
    endpointConfig: endpointConfig,
    dataSourceMode: mode,
    notificationRepo: notificationRepo,
    showLocalNotification: localNotifs.showNotificationForModel,
    readSettings: () => ref.read(notificationSettingsProvider),
    readCurrentUser: () => ref.read(currentUserProvider),
    readIsMarathi: () => ref.read(stringsProvider).isMr,
  );

  // React cleanly to login/logout identity changes without duplicating listeners.
  ref.listen<UserModel?>(currentUserProvider, (prev, next) {
    if (prev != null && next == null) {
      unawaited(service.unregisterOnLogout(userId: prev.id, role: prev.role));
    } else if (next != null && prev?.id != next.id) {
      final currentToken = service.currentState.hasActiveToken;
      if (!currentToken && gateway.isFirebaseAvailable) {
        unawaited(service.initializeLifecycle());
      }
    }
  });

  ref.onDispose(service.dispose);
  return service;
});
