import 'dart:convert';
import 'dart:io' show Platform;
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../data/demo/demo_data.dart';
import '../../data/models/enums.dart';
import '../../data/models/notification_model.dart';
import '../../data/repositories/notification_repository.dart';
import '../../data/repositories/ride_repository.dart';
import '../../data/session/session_manager.dart';
import '../brand/brand_config.dart';
import '../router/app_router.dart';
import '../theme/app_colors.dart';

/// Top-level background entry point required by flutter_local_notifications.
@pragma('vm:entry-point')
void notificationTapBackground(NotificationResponse notificationResponse) {
  debugPrint('Notification background action tapped: ${notificationResponse.actionId}');
}

/// Service responsible for managing local notifications on Android devices,
/// requesting runtime permissions (Android 13+), generating actionable notifications
/// (Accept, Reject, View, Call Customer/Driver), and routing actions.
class LocalNotificationService {
  static final LocalNotificationService _instance = LocalNotificationService._internal();
  factory LocalNotificationService() => _instance;
  LocalNotificationService._internal();

  final FlutterLocalNotificationsPlugin _notificationsPlugin =
      FlutterLocalNotificationsPlugin();
  static const MethodChannel _nativeCustomChannel =
      MethodChannel('com.dharride/custom_notifications');

  bool _isInitialized = false;
  bool _permissionRequestedOnce = false;
  bool _permissionGrantedInSession = false;
  ProviderContainer? _container;
  NotificationResponse? _pendingLaunchResponse;
  String? _pendingRoute;

  // Channels (migrated to silent v4/v2 channels — all custom sounds removed)
  static const String rideChannelId = 'dharride_rides_silent_v4';
  static const String rideChannelName = 'Ride Updates';
  static const String rideChannelDesc =
      'Real-time notifications for auto bookings, driver arrival, trip progress, and completion';

  static const String alertsChannelId = 'dharride_alerts_silent_v4';
  static const String alertsChannelName = 'Service Announcements & Alerts';
  static const String alertsChannelDesc =
      'Platform announcements and community notices for Dharashiv auto network';

  static const String rideAcceptedChannelId = 'dharride_ride_accepted_silent_v2';
  static const String rideAcceptedChannelName = 'Ride Accepted Alerts';
  static const String rideAcceptedChannelDesc =
      'Notifications when a driver accepts your ride';

  final Set<String> _shownRideAcceptedOverlays = <String>{};

  /// Returns `true` the first time the Rider-side Ride Accepted overlay is
  /// shown for [rideId] in this session, preventing duplicates on rebuilds.
  bool markRideAcceptedOverlayShown(String rideId) {
    return _shownRideAcceptedOverlays.add(rideId);
  }

  // Action IDs
  static const String actionAcceptRide = 'accept_ride';
  static const String actionRejectRide = 'reject_ride';
  static const String actionViewRide = 'view_ride';
  static const String actionTrackRide = 'track_ride';
  static const String actionCallCustomer = 'call_customer';
  static const String actionCallDriver = 'call_driver';
  static const String actionRateRide = 'rate_ride';
  static const String actionViewReceipt = 'view_receipt';
  static const String actionBookAgain = 'book_again';
  static const String actionCancelRide = 'cancel_ride';
  static const String actionViewEarnings = 'view_earnings';
  static const String actionDriverHome = 'driver_home';
  static const String actionFindRides = 'find_rides';
  static const String actionViewAlerts = 'view_alerts';
  static const String actionManageAlerts = 'manage_alerts';

  /// Attaches the Riverpod [ProviderContainer] for state mutation and routing.
  void setProviderContainer(ProviderContainer container) {
    _container = container;
  }

  /// Initializes the local notification plugin and configures Android notification channels.
  Future<void> initialize({
    void Function(NotificationResponse response)? onSelectNotification,
  }) async {
    if (_isInitialized) return;

    try {
      const AndroidInitializationSettings androidSettings =
          AndroidInitializationSettings('ic_stat_dharride');

      const DarwinInitializationSettings darwinSettings =
          DarwinInitializationSettings(
        requestAlertPermission: false,
        requestBadgePermission: false,
        requestSoundPermission: false,
      );

      const LinuxInitializationSettings linuxSettings =
          LinuxInitializationSettings(defaultActionName: 'Open notification');

      const InitializationSettings initSettings = InitializationSettings(
        android: androidSettings,
        iOS: darwinSettings,
        macOS: darwinSettings,
        linux: linuxSettings,
      );

      await _notificationsPlugin.initialize(
        settings: initSettings,
        onDidReceiveNotificationResponse: (NotificationResponse response) {
          if (onSelectNotification != null) {
            onSelectNotification(response);
          } else {
            handleNotificationResponse(response);
          }
        },
        onDidReceiveBackgroundNotificationResponse: notificationTapBackground,
      );

      // Create Android Notification Channels (Android 8.0+)
      final androidPlatform = _notificationsPlugin
          .resolvePlatformSpecificImplementation<
              AndroidFlutterLocalNotificationsPlugin>();

      if (androidPlatform != null) {
        // Remove legacy sound-enabled channels so Android Settings shows only silent channels
        for (final legacy in const [
          'dharride_rides',
          'dharride_alerts',
          'dharride_rides_v2',
          'dharride_alerts_v2',
          'dharride_rides_v3',
          'dharride_alerts_v3',
          'dharride_ride_accepted_v1',
        ]) {
          await androidPlatform.deleteNotificationChannel(channelId: legacy);
        }

        const AndroidNotificationChannel rideChannel = AndroidNotificationChannel(
          rideChannelId,
          rideChannelName,
          description: rideChannelDesc,
          importance: Importance.max,
          enableVibration: true,
          playSound: false,
          showBadge: true,
        );

        const AndroidNotificationChannel alertChannel = AndroidNotificationChannel(
          alertsChannelId,
          alertsChannelName,
          description: alertsChannelDesc,
          importance: Importance.defaultImportance,
          enableVibration: true,
          playSound: false,
          showBadge: true,
        );

        const AndroidNotificationChannel rideAcceptedChannel =
            AndroidNotificationChannel(
          rideAcceptedChannelId,
          rideAcceptedChannelName,
          description: rideAcceptedChannelDesc,
          importance: Importance.max,
          enableVibration: true,
          playSound: false,
          showBadge: true,
        );

        await androidPlatform.createNotificationChannel(rideChannel);
        await androidPlatform.createNotificationChannel(alertChannel);
        await androidPlatform.createNotificationChannel(rideAcceptedChannel);
      }

      // Listen for action/body taps from native RemoteViews notifications
      _nativeCustomChannel.setMethodCallHandler((call) async {
        if (call.method == 'onNotificationAction') {
          final args = Map<String, dynamic>.from(call.arguments as Map? ?? {});
          final actionId = args['actionId'] as String?;
          final payload = args['payload'] as String?;
          await handleNotificationResponse(
            NotificationResponse(
              notificationResponseType: actionId != null && actionId.isNotEmpty
                  ? NotificationResponseType.selectedNotificationAction
                  : NotificationResponseType.selectedNotification,
              actionId: actionId,
              payload: payload,
            ),
          );
        }
      });

      _isInitialized = true;
    } catch (e) {
      debugPrint('LocalNotificationService initialization error: $e');
    }
  }

  /// Checks if the app was launched by tapping a notification or notification action from a terminated state.
  Future<void> checkLaunchNotification() async {
    try {
      final NotificationAppLaunchDetails? launchDetails =
          await _notificationsPlugin.getNotificationAppLaunchDetails();
      if (launchDetails != null && launchDetails.didNotificationLaunchApp) {
        if (launchDetails.notificationResponse != null) {
          _pendingLaunchResponse = launchDetails.notificationResponse;
        }
      }
      if (!kIsWeb && Platform.isAndroid) {
        final nativeLaunch = await _nativeCustomChannel
            .invokeMapMethod<String, dynamic>('getInitialNotificationAction');
        if (nativeLaunch != null && nativeLaunch['payload'] != null) {
          final actionId = nativeLaunch['actionId'] as String?;
          _pendingLaunchResponse = NotificationResponse(
            notificationResponseType: actionId != null && actionId.isNotEmpty
                ? NotificationResponseType.selectedNotificationAction
                : NotificationResponseType.selectedNotification,
            actionId: actionId,
            payload: nativeLaunch['payload'] as String?,
          );
        }
      }
    } catch (e) {
      debugPrint('Error checking notification app launch: $e');
    }
  }

  /// Called after the UI is rendered to execute any pending notification launch action.
  void processPendingLaunch() {
    if (_pendingLaunchResponse != null) {
      final response = _pendingLaunchResponse!;
      _pendingLaunchResponse = null;
      handleNotificationResponse(response);
    } else if (_pendingRoute != null) {
      final route = _pendingRoute!;
      _pendingRoute = null;
      _navigateTo(route);
    }
  }

  /// Checks if notification permissions are granted on the device.
  Future<bool> areNotificationsEnabled() async {
    if (_permissionGrantedInSession) return true;
    await initialize();
    try {
      final androidPlatform = _notificationsPlugin
          .resolvePlatformSpecificImplementation<
              AndroidFlutterLocalNotificationsPlugin>();

      if (androidPlatform != null) {
        final bool? enabled = await androidPlatform.areNotificationsEnabled();
        if (enabled == true) {
          _permissionGrantedInSession = true;
        }
        return enabled ?? true;
      }
      return true;
    } catch (_) {
      return true;
    }
  }

  /// Requests the POST_NOTIFICATIONS permission on Android 13+ (API 33+).
  Future<bool> requestPermission() async {
    if (_permissionGrantedInSession) return true;
    await initialize();
    try {
      final androidPlatform = _notificationsPlugin
          .resolvePlatformSpecificImplementation<
              AndroidFlutterLocalNotificationsPlugin>();

      if (androidPlatform != null) {
        // First check if already enabled by OS
        final bool? alreadyEnabled = await androidPlatform.areNotificationsEnabled();
        if (alreadyEnabled == true) {
          _permissionGrantedInSession = true;
          return true;
        }
        if (_permissionRequestedOnce) {
          return alreadyEnabled ?? false;
        }
        _permissionRequestedOnce = true;
        final bool? granted =
            await androidPlatform.requestNotificationsPermission();
        if (granted == true) {
          _permissionGrantedInSession = true;
        }
        return granted ?? (await androidPlatform.areNotificationsEnabled() ?? false);
      }
      return true;
    } catch (e) {
      debugPrint('Error requesting notification permission: $e');
      return false;
    }
  }

  /// Opens the device application details / notification settings page.
  Future<bool> openNotificationSettings() async {
    try {
      return await Geolocator.openAppSettings();
    } catch (e) {
      debugPrint('Error opening app settings: $e');
      return false;
    }
  }

  /// Shows an Android local notification with context-appropriate action buttons.
  Future<bool> showNotificationForModel(
    NotificationModel notification, {
    UserRole? userRole,
    bool isMr = false,
    bool playSound = true,
    bool enableVibration = true,
  }) async {
    await initialize();

    // 1. Verify or request permission
    bool isEnabled = await areNotificationsEnabled();
    if (!isEnabled) {
      final bool granted = await requestPermission();
      isEnabled = granted || (await areNotificationsEnabled());
      if (!isEnabled) {
        return false;
      }
    }

    final int notificationId =
        _getStableNotificationId(notification.type, notification.id);
    final Color color = _getNotificationColor(notification.type);
    final String tag = _getNotificationTag(notification.type, isMr);

    // Determine target role for action buttons and content
    final UserRole role = userRole ??
        _container?.read(currentUserProvider)?.role ??
        (notification.type == NotificationType.newRideRequest
            ? UserRole.driver
            : UserRole.customer);

    final bool isCustomerRideAccepted =
        notification.type == NotificationType.rideAccepted &&
            role == UserRole.customer;

    final String channelId = isCustomerRideAccepted
        ? rideAcceptedChannelId
        : (notification.category == NotificationCategory.alerts
            ? alertsChannelId
            : rideChannelId);
    final String channelName = isCustomerRideAccepted
        ? rideAcceptedChannelName
        : (notification.category == NotificationCategory.alerts
            ? alertsChannelName
            : rideChannelName);
    final String channelDesc = isCustomerRideAccepted
        ? rideAcceptedChannelDesc
        : (notification.category == NotificationCategory.alerts
            ? alertsChannelDesc
            : rideChannelDesc);

    // Build role-appropriate title, body, and BigTextStyle content
    final content = _buildRoleNotificationContent(
      type: notification.type,
      role: role,
      isMr: isMr,
      notification: notification,
    );
    final String title = content['title']!;
    final String body = content['body']!;
    final String bigText = content['bigText']!;

    // Context-appropriate Android notification actions
    final List<AndroidNotificationAction> actions = getActionsForNotification(
      type: notification.type,
      role: role,
      isMr: isMr,
      notification: notification,
    );

    final AndroidNotificationDetails androidDetails = AndroidNotificationDetails(
      channelId,
      channelName,
      channelDescription: channelDesc,
      importance: Importance.max,
      priority: Priority.high,
      icon: 'ic_stat_dharride',
      largeIcon: const DrawableResourceAndroidBitmap('ic_dharride_logo'),
      color: color,
      groupKey: 'com.dharride.notifications.${notification.category.name}',
      playSound: false,
      silent: true,
      enableVibration: enableVibration,
      actions: actions.isNotEmpty ? actions : null,
      styleInformation: BigTextStyleInformation(
        bigText.replaceAll('\n', '<br>'),
        contentTitle: '<b>$title</b>',
        summaryText: tag,
        htmlFormatContent: true,
        htmlFormatContentTitle: true,
      ),
      ticker: title,
    );

    final NotificationDetails details = NotificationDetails(android: androidDetails);

    final activeUser = _container?.read(currentUserProvider);
    final activeDriver = _container?.read(currentDriverProvider);
    final Map<String, dynamic> payloadMap = {
      'id': notification.id,
      'type': notification.type.name,
      'role': role.name,
      'rideId': notification.rideId ?? '',
      'driverName': notification.driverName ?? activeDriver?.name ?? 'Driver',
      'driverPhone': notification.driverPhone ?? activeDriver?.phone ?? '',
      'customerPhone': activeUser?.phone ?? '',
      'autoNumber': notification.autoNumber ?? activeDriver?.autoNumber ?? '',
      'fare': notification.fare ?? 20.0,
      'pickup': notification.pickupAddress ?? 'Dharashiv Central Bus Stand',
      'destination': notification.destinationAddress ?? 'Government Civil Hospital',
    };
    final String encodedPayload = jsonEncode(payloadMap);

    // Try Native Android RemoteViews + DecoratedCustomViewStyle first
    if (!kIsWeb && Platform.isAndroid) {
      try {
        final structured = _buildStructuredCustomFields(
          type: notification.type,
          role: role,
          isMr: isMr,
          notification: notification,
        );
        final bool? shown = await _nativeCustomChannel.invokeMethod<bool>(
          'showBrandedNotification',
          {
            'id': notificationId,
            'channelId': channelId,
            'channelName': channelName,
            'channelDesc': channelDesc,
            'title': title,
            'body': body,
            'badge': structured['badge'] ?? (isMr ? 'DharRide' : 'DharRide'),
            'personText': structured['personText'] ?? '',
            'pickupText': structured['pickupText'] ?? '',
            'dropText': structured['dropText'] ?? '',
            'fareLabel': structured['fareLabel'] ?? '',
            'fareValue': structured['fareValue'] ?? '',
            'color': color.toARGB32(),
            'playSound': false,
            'enableVibration': enableVibration,
            'groupKey': 'com.dharride.notifications.${notification.category.name}',
            'payload': encodedPayload,
            'actions': actions
                .map((a) => {'id': a.id, 'title': a.title})
                .toList(),
          },
        );
        if (shown == true) return true;
      } catch (e) {
        debugPrint('Native RemoteViews notification fallback triggered: $e');
      }
    }

    try {
      await _notificationsPlugin.show(
        id: notificationId,
        title: title,
        body: body,
        notificationDetails: details,
        payload: encodedPayload,
      );
      return true;
    } catch (e) {
      debugPrint('LocalNotificationService.showNotificationForModel primary error: $e');
      // Fallback without largeIcon / HTML formatting in case an OEM device rejects bitmap/HTML
      try {
        final fallbackDetails = NotificationDetails(
          android: AndroidNotificationDetails(
            channelId,
            channelName,
            channelDescription: channelDesc,
            importance: Importance.max,
            priority: Priority.high,
            icon: 'ic_stat_dharride',
            color: color,
            playSound: false,
            silent: true,
            enableVibration: enableVibration,
            actions: actions.isNotEmpty ? actions : null,
            styleInformation: BigTextStyleInformation(bigText, contentTitle: title),
          ),
        );
        await _notificationsPlugin.show(
          id: notificationId,
          title: title,
          body: body,
          notificationDetails: fallbackDetails,
          payload: jsonEncode(payloadMap),
        );
        return true;
      } catch (fallbackErr) {
        debugPrint('LocalNotificationService.showNotificationForModel fallback error: $fallbackErr');
        return false;
      }
    }
  }

  /// Builds context-appropriate Android notification action buttons based on
  /// notification type, user role, and language.
  List<AndroidNotificationAction> getActionsForNotification({
    required NotificationType type,
    required UserRole role,
    required bool isMr,
    required NotificationModel notification,
  }) {
    switch (type) {
      case NotificationType.newRideRequest:
        if (role == UserRole.driver) {
          return [
            AndroidNotificationAction(
              actionAcceptRide,
              isMr ? 'स्वीकारा' : 'Accept',
              showsUserInterface: true,
              cancelNotification: true,
            ),
            AndroidNotificationAction(
              actionRejectRide,
              isMr ? 'नाकारा' : 'Decline',
              showsUserInterface: true,
              cancelNotification: true,
            ),
          ];
        } else if (role == UserRole.admin) {
          return [
            AndroidNotificationAction(
              actionViewRide,
              isMr ? 'थेट डिस्पॅच पहा' : 'View Dispatch',
              showsUserInterface: true,
              cancelNotification: true,
            ),
          ];
        } else {
          return [
            AndroidNotificationAction(
              actionViewRide,
              isMr ? 'राइड पहा' : 'View Ride',
              showsUserInterface: true,
              cancelNotification: true,
            ),
            AndroidNotificationAction(
              actionCancelRide,
              isMr ? 'रद्द करा' : 'Cancel Request',
              showsUserInterface: true,
              cancelNotification: true,
            ),
          ];
        }

      case NotificationType.rideAccepted:
        if (role == UserRole.driver) {
          return [
            AndroidNotificationAction(
              actionCallCustomer,
              isMr ? 'ग्राहकाला कॉल' : 'Call Customer',
              showsUserInterface: true,
              cancelNotification: true,
            ),
            AndroidNotificationAction(
              actionViewRide,
              isMr ? 'पिकअप मार्ग पहा' : 'View Pickup',
              showsUserInterface: true,
              cancelNotification: true,
            ),
          ];
        } else if (role == UserRole.admin) {
          return [
            AndroidNotificationAction(
              actionViewRide,
              isMr ? 'ऑडिट पहा' : 'View Ride',
              showsUserInterface: true,
              cancelNotification: true,
            ),
          ];
        } else {
          return [
            AndroidNotificationAction(
              actionCallDriver,
              isMr ? 'चालकाला कॉल' : 'Call Driver',
              showsUserInterface: true,
              cancelNotification: true,
            ),
            AndroidNotificationAction(
              actionViewRide,
              isMr ? 'राइड पहा' : 'View Ride',
              showsUserInterface: true,
              cancelNotification: true,
            ),
          ];
        }

      case NotificationType.driverArriving:
        if (role == UserRole.driver) {
          return [
            AndroidNotificationAction(
              actionCallCustomer,
              isMr ? 'ग्राहकाला कॉल' : 'Call Customer',
              showsUserInterface: true,
              cancelNotification: true,
            ),
            AndroidNotificationAction(
              actionViewRide,
              isMr ? 'पिकअप मार्ग' : 'View Route',
              showsUserInterface: true,
              cancelNotification: true,
            ),
          ];
        } else if (role == UserRole.admin) {
          return [
            AndroidNotificationAction(
              actionViewRide,
              isMr ? 'थेट नकाशा' : 'Live Map',
              showsUserInterface: true,
              cancelNotification: true,
            ),
          ];
        } else {
          return [
            AndroidNotificationAction(
              actionCallDriver,
              isMr ? 'चालकाला कॉल' : 'Call Driver',
              showsUserInterface: true,
              cancelNotification: true,
            ),
            AndroidNotificationAction(
              actionViewRide,
              isMr ? 'थेट पहा' : 'View Live',
              showsUserInterface: true,
              cancelNotification: true,
            ),
          ];
        }

      case NotificationType.driverArrived:
        if (role == UserRole.driver) {
          return [
            AndroidNotificationAction(
              actionCallCustomer,
              isMr ? 'ग्राहकाला कॉल' : 'Call Customer',
              showsUserInterface: true,
              cancelNotification: true,
            ),
            AndroidNotificationAction(
              actionViewRide,
              isMr ? 'प्रवास सुरू करा' : 'Start Ride',
              showsUserInterface: true,
              cancelNotification: true,
            ),
          ];
        } else if (role == UserRole.admin) {
          return [
            AndroidNotificationAction(
              actionViewRide,
              isMr ? 'तपशील पहा' : 'View Details',
              showsUserInterface: true,
              cancelNotification: true,
            ),
          ];
        } else {
          return [
            AndroidNotificationAction(
              actionCallDriver,
              isMr ? 'चालकाला कॉल' : 'Call Driver',
              showsUserInterface: true,
              cancelNotification: true,
            ),
            AndroidNotificationAction(
              actionViewRide,
              isMr ? 'राइड पहा' : 'View Ride',
              showsUserInterface: true,
              cancelNotification: true,
            ),
          ];
        }

      case NotificationType.rideStarted:
        if (role == UserRole.driver) {
          return [
            AndroidNotificationAction(
              actionCallCustomer,
              isMr ? 'ग्राहकाला कॉल' : 'Call Customer',
              showsUserInterface: true,
              cancelNotification: true,
            ),
            AndroidNotificationAction(
              actionViewRide,
              isMr ? 'ड्रॉप मार्ग पहा' : 'Drop Route',
              showsUserInterface: true,
              cancelNotification: true,
            ),
          ];
        } else if (role == UserRole.admin) {
          return [
            AndroidNotificationAction(
              actionViewRide,
              isMr ? 'थेट ट्रिप पहा' : 'Live Trip',
              showsUserInterface: true,
              cancelNotification: true,
            ),
          ];
        } else {
          return [
            AndroidNotificationAction(
              actionCallDriver,
              isMr ? 'चालकाला कॉल' : 'Call Driver',
              showsUserInterface: true,
              cancelNotification: true,
            ),
            AndroidNotificationAction(
              actionViewRide,
              isMr ? 'राइड पहा' : 'View Ride',
              showsUserInterface: true,
              cancelNotification: true,
            ),
          ];
        }

      case NotificationType.rideCompleted:
        if (role == UserRole.driver) {
          return [
            AndroidNotificationAction(
              actionViewEarnings,
              isMr ? 'कमाई पहा' : 'View Earnings',
              showsUserInterface: true,
              cancelNotification: true,
            ),
            AndroidNotificationAction(
              actionDriverHome,
              isMr ? 'डॅशबोर्ड' : 'Dashboard',
              showsUserInterface: true,
              cancelNotification: true,
            ),
          ];
        } else if (role == UserRole.admin) {
          return [
            AndroidNotificationAction(
              actionViewRide,
              isMr ? 'ऑडिट पहा' : 'View Audit',
              showsUserInterface: true,
              cancelNotification: true,
            ),
          ];
        } else {
          return [
            AndroidNotificationAction(
              actionViewReceipt,
              isMr ? 'तपशील पहा' : 'View Details',
              showsUserInterface: true,
              cancelNotification: true,
            ),
          ];
        }

      case NotificationType.rideCancelled:
        if (role == UserRole.driver) {
          return [
            AndroidNotificationAction(
              actionFindRides,
              isMr ? 'नवीन राइड शोधा' : 'Find Rides',
              showsUserInterface: true,
              cancelNotification: true,
            ),
          ];
        } else if (role == UserRole.admin) {
          return [
            AndroidNotificationAction(
              actionViewRide,
              isMr ? 'रद्द नोंदी पहा' : 'Cancel Log',
              showsUserInterface: true,
              cancelNotification: true,
            ),
          ];
        } else {
          return [
            AndroidNotificationAction(
              actionBookAgain,
              isMr ? 'ठीक आहे (OK)' : 'OK',
              showsUserInterface: true,
              cancelNotification: true,
            ),
          ];
        }

      case NotificationType.systemAlert:
      case NotificationType.announcement:
        if (role == UserRole.admin) {
          return [
            AndroidNotificationAction(
              actionManageAlerts,
              isMr ? 'व्यवस्थापित करा' : 'Manage Alerts',
              showsUserInterface: true,
              cancelNotification: true,
            ),
          ];
        } else {
          return [
            AndroidNotificationAction(
              actionViewAlerts,
              isMr ? 'सूचना पहा' : 'View Alerts',
              showsUserInterface: true,
              cancelNotification: true,
            ),
          ];
        }
    }
  }

  Map<String, String> _buildStructuredCustomFields({
    required NotificationType type,
    required UserRole role,
    required bool isMr,
    required NotificationModel notification,
  }) {
    if (type == NotificationType.systemAlert || type == NotificationType.announcement) {
      return {
        'badge': isMr ? 'सूचना' : 'Alert',
        'personText': '',
        'pickupText': '',
        'dropText': '',
        'fareLabel': '',
        'fareValue': '',
      };
    }

    final driverName = notification.driverName ?? (isMr ? 'चालक' : 'Driver');
    final autoNumber = notification.autoNumber ?? '';
    final customerName = _container?.read(currentUserProvider)?.name ??
        (isMr ? 'प्रवासी' : 'Passenger');
    final fare = (notification.fare ?? 20.0).toStringAsFixed(0);
    final pickup = notification.pickupAddress ?? 'Dharashiv Central Bus Stand';
    final drop = notification.destinationAddress ?? 'Government Civil Hospital';

    final String badge;
    switch (type) {
      case NotificationType.newRideRequest:
        badge = isMr ? 'नवीन राइड' : 'New Ride';
        break;
      case NotificationType.rideAccepted:
        badge = isMr ? 'स्वीकारली' : 'Accepted';
        break;
      case NotificationType.driverArriving:
        badge = isMr ? 'येत आहे' : 'Arriving';
        break;
      case NotificationType.driverArrived:
        badge = isMr ? 'पोहोचला' : 'Arrived';
        break;
      case NotificationType.rideStarted:
        badge = isMr ? 'सुरू आहे' : 'In Progress';
        break;
      case NotificationType.rideCompleted:
        badge = isMr ? 'पूर्ण' : 'Completed';
        break;
      case NotificationType.rideCancelled:
        badge = isMr ? 'रद्द' : 'Cancelled';
        break;
      case NotificationType.systemAlert:
      case NotificationType.announcement:
        badge = isMr ? 'सूचना' : 'Alert';
        break;
    }

    final personText = role == UserRole.driver
        ? (isMr ? '👤 प्रवासी: $customerName' : '👤 Passenger: $customerName')
        : (autoNumber.isNotEmpty
            ? (isMr ? '👤 चालक: $driverName ($autoNumber)' : '👤 Driver: $driverName ($autoNumber)')
            : (isMr ? '👤 चालक: $driverName' : '👤 Driver: $driverName'));

    final pickupText = isMr ? '📍 पिकअप: $pickup' : '📍 Pickup: $pickup';
    final dropText = isMr ? '🏁 ड्रॉप: $drop' : '🏁 Drop: $drop';
    final fareLabel = role == UserRole.driver
        ? (isMr ? 'ठरलेले भाडे (१००% थेट कमाई)' : 'Agreed Fare (0% Commission)')
        : (isMr ? 'ठरलेले भाडे (०% अतिरिक्त शुल्क)' : 'Agreed Fare (0% Surge)');
    final fareValue = '₹$fare';

    return {
      'badge': badge,
      'personText': personText,
      'pickupText': pickupText,
      'dropText': dropText,
      'fareLabel': fareLabel,
      'fareValue': fareValue,
    };
  }

  /// Builds context-appropriate notification titles, collapsed body, and expanded
  /// BigTextStyle content for all 7 DharRide notification types, supporting
  /// English and Marathi localization.
  Map<String, String> _buildRoleNotificationContent({
    required NotificationType type,
    required UserRole role,
    required bool isMr,
    required NotificationModel notification,
  }) {
    final driverName = notification.driverName ?? (isMr ? 'चालक' : 'Driver');
    final autoNumber = notification.autoNumber ?? '';
    final customerName = _container?.read(currentUserProvider)?.name ??
        (isMr ? 'प्रवासी' : 'Passenger');
    final fare = (notification.fare ?? 20.0).toStringAsFixed(0);
    final pickup = notification.pickupAddress ?? 'Dharashiv Central Bus Stand';
    final drop = notification.destinationAddress ?? 'Government Civil Hospital';
    final dist = notification.getDistanceText(isMr);
    final eta = notification.getEtaText(isMr);
    final pickupDist = notification.pickupDistance ?? '2.3 km';
    final dropDist = notification.dropDistance ?? '6.8 km';
    final cancelReason = notification.getCancelReason(isMr);
    final rideId = notification.rideId ?? 'RIDE-9021';

    String title = '';
    String body = '';
    String bigText = '';

    switch (type) {
      case NotificationType.newRideRequest:
        if (role == UserRole.driver) {
          title = isMr ? 'नवीन राइड विनंती (₹$fare)' : 'New Ride Request (₹$fare)';
          body = isMr
              ? 'नवीन प्रवासी ऑटो शोधत आहे ($pickupDist)'
              : 'New passenger requesting auto nearby ($pickupDist)';
          bigText = isMr
              ? 'नवीन प्रवासी ऑटो शोधत आहे.\n\n💰 ठरलेले भाडे: ₹$fare (०% कमिशन)\n📍 पिकअप स्थान: $pickup ($pickupDist)\n🏁 ड्रॉप स्थान: $drop ($dropDist)\n👤 प्रवासी: $customerName'
              : 'New passenger requesting auto nearby.\n\n💰 Agreed Fare: ₹$fare (0% Commission)\n📍 Pickup Spot: $pickup ($pickupDist)\n🏁 Destination: $drop ($dropDist)\n👤 Customer: $customerName';
        } else {
          title = isMr ? 'ऑटो शोधत आहे...' : 'Searching for Auto...';
          body = isMr
              ? 'धाराशिवमधील जवळच्या चालकांशी जोडत आहे...'
              : 'Connecting to nearby drivers in Dharashiv...';
          bigText = isMr
              ? 'धाराशिवमधील जवळच्या चालकांशी जोडत आहे...\n\n📍 पिकअप स्थान: $pickup\n🏁 ड्रॉप स्थान: $drop\n💰 अंदाजित भाडे: ₹$fare'
              : 'Connecting to nearby drivers in Dharashiv...\n\n📍 Pickup Spot: $pickup\n🏁 Destination: $drop\n💰 Estimated Fare: ₹$fare';
        }
        break;

      case NotificationType.rideAccepted:
        if (role == UserRole.driver) {
          title = isMr ? 'राइड स्वीकारली!' : 'Ride Accepted!';
          body = isMr ? 'ग्राहक पिकअप स्थानाकडे जा: $pickup' : 'Head to customer pickup: $pickup';
          bigText = isMr
              ? 'ग्राहक पिकअप स्थानाकडे निघा.\n\n👤 प्रवासी: $customerName\n📍 पिकअप स्थान: $pickup\n🏁 ड्रॉप स्थान: $drop\n💰 ठरलेले भाडे: ₹$fare (१००% थेट चालक कमाई)'
              : 'Head to customer pickup spot.\n\n👤 Passenger: $customerName\n📍 Pickup Spot: $pickup\n🏁 Destination: $drop\n💰 Agreed Fare: ₹$fare (100% Direct Driver Share)';
        } else {
          title = isMr ? 'राइड स्वीकारली!' : 'Ride Accepted!';
          body = isMr ? '$driverName पिकअपकडे येत आहेत • $autoNumber' : '$driverName is on the way • $autoNumber';
          bigText = isMr
              ? '$driverName पिकअपकडे येत आहेत.\n\n👤 चालक: $driverName\n🚗 वाहन: $autoNumber\n📍 पिकअप स्थान: $pickup\n💰 ठरलेले भाडे: ₹$fare (०% जादा दर)'
              : '$driverName is on the way.\n\n👤 Driver: $driverName\n🚗 Vehicle: $autoNumber\n📍 Pickup Spot: $pickup\n💰 Agreed Fare: ₹$fare (0% Surge)';
        }
        break;

      case NotificationType.driverArriving:
        if (role == UserRole.driver) {
          title = isMr ? 'पिकअपजवळ पोहोचत आहात' : 'Approaching Pickup';
          body = isMr ? 'पिकअप अंतर: $dist • $eta' : 'Approaching pickup spot: $dist • $eta';
          bigText = isMr
              ? 'ग्राहक पिकअप स्थानावर वाट पाहत आहे.\n\n👤 प्रवासी: $customerName\n📍 पिकअप स्थान: $pickup\n📏 अंतर: $dist\n⏱️ अंदाजित वेळ: $eta'
              : 'Customer is waiting at pickup location.\n\n👤 Passenger: $customerName\n📍 Pickup Spot: $pickup\n📏 Distance: $dist\n⏱️ ETA: $eta';
        } else {
          title = isMr ? 'चालक येत आहे' : 'Driver is Arriving';
          body = isMr ? '$driverName जवळ येत आहेत • $dist • $eta' : '$driverName is approaching • $dist • $eta';
          bigText = isMr
              ? '$driverName पिकअप स्थानाजवळ पोहोचत आहेत.\n\n👤 चालक: $driverName\n🚗 वाहन: $autoNumber\n📏 अंतर: $dist\n⏱️ अंदाजित वेळ: $eta\n📍 पिकअप स्थान: $pickup'
              : '$driverName is approaching your pickup spot.\n\n👤 Driver: $driverName\n🚗 Vehicle: $autoNumber\n📏 Distance: $dist\n⏱️ ETA: $eta\n📍 Pickup Spot: $pickup';
        }
        break;

      case NotificationType.driverArrived:
        if (role == UserRole.driver) {
          title = isMr ? 'पिकअप स्थानावर पोहोचला!' : 'Arrived at Pickup!';
          body = isMr ? 'तुम्ही $pickup येथे पोहोचला आहात.' : 'You have arrived at $pickup.';
          bigText = isMr
              ? 'तुम्ही ग्राहक पिकअप स्थानावर पोहोचला आहात.\n\n👤 प्रवासी: $customerName\n📍 पिकअप स्थान: $pickup\n🏁 ड्रॉप स्थान: $drop\n💰 ठरलेले भाडे: ₹$fare'
              : 'You have arrived at customer pickup spot.\n\n👤 Passenger: $customerName\n📍 Pickup Spot: $pickup\n🏁 Destination: $drop\n💰 Agreed Fare: ₹$fare';
        } else {
          title = isMr ? 'चालक पोहोचला!' : 'Driver Arrived!';
          body = isMr ? '$driverName ($autoNumber) पिकअप स्थानावर हजर आहेत.' : '$driverName ($autoNumber) is at pickup location.';
          bigText = isMr
              ? '$driverName पिकअप स्थानावर पोहोचले आहेत.\n\n👤 चालक: $driverName\n🚗 वाहन: $autoNumber\n📍 पिकअप स्थान: $pickup\n💰 ठरलेले भाडे: ₹$fare'
              : '$driverName has arrived at your pickup spot.\n\n👤 Driver: $driverName\n🚗 Vehicle: $autoNumber\n📍 Pickup Spot: $pickup\n💰 Agreed Fare: ₹$fare';
        }
        break;

      case NotificationType.rideStarted:
        if (role == UserRole.driver) {
          title = isMr ? 'प्रवास सुरू झाला' : 'Ride Started';
          body = isMr ? 'मार्ग: $drop कडे प्रवास सुरू.' : 'Trip in progress to $drop.';
          bigText = isMr
              ? 'मार्ग: $drop कडे प्रवास सुरू. सुरक्षित प्रवास.\n\n👤 प्रवासी: $customerName\n🏁 ड्रॉप स्थान: $drop\n💰 ठरलेले भाडे: ₹$fare (१००% थेट चालक कमाई)'
              : 'Trip in progress to $drop. Zero commission active.\n\n👤 Passenger: $customerName\n🏁 Destination: $drop\n💰 Agreed Fare: ₹$fare (100% Direct Share)';
        } else {
          title = isMr ? 'प्रवास सुरू झाला' : 'Ride Started';
          body = isMr ? 'ड्रॉप: $drop • भाडे: ₹$fare' : 'Destination: $drop • Fare: ₹$fare';
          bigText = isMr
              ? '$drop कडे प्रवास सुरू.\n\n👤 चालक: $driverName\n🚗 वाहन: $autoNumber\n🏁 ड्रॉप स्थान: $drop\n💰 ठरलेले भाडे: ₹$fare'
              : 'Trip in progress to $drop.\n\n👤 Driver: $driverName\n🚗 Vehicle: $autoNumber\n🏁 Destination: $drop\n💰 Agreed Fare: ₹$fare';
        }
        break;

      case NotificationType.rideCompleted:
        if (role == UserRole.driver) {
          title = isMr ? 'प्रवास पूर्ण झाला 🎉' : 'Ride Completed 🎉';
          body = isMr ? 'कमाई: ₹$fare (१००% थेट • ०% कमिशन)' : 'Trip completed! Fare: ₹$fare (100% Yours)';
          bigText = isMr
              ? 'प्रवास यशस्वीरीत्या पूर्ण झाला! उत्तम सेवेबद्दल धन्यवाद.\n\n💰 एकूण कमाई: ₹$fare (१००% थेट चालक)\n💼 प्लॅटफॉर्म फी: ₹०.०० (०% कमिशन)\n📏 एकूण अंतर: $dist\n✅ स्थिती: पूर्ण'
              : 'Trip completed successfully! Great job delivering a safe ride.\n\n💰 Driver Earnings: ₹$fare (100% Direct Share)\n💼 Platform Fee: ₹0.00 (0% Commission)\n📏 Total Distance: $dist\n✅ Status: Completed';
        } else {
          title = isMr ? 'प्रवास पूर्ण झाला 🎉' : 'Ride Completed 🎉';
          body = isMr ? 'एकूण भाडे: ₹$fare • अंतर: $dist' : 'Trip completed! Total Fare: ₹$fare • $dist';
          bigText = isMr
              ? 'प्रवास यशस्वीरीत्या पूर्ण झाला! DharRide वापरल्याबद्दल धन्यवाद.\n\n💰 एकूण भाडे: ₹$fare (०% अतिरिक्त शुल्क)\n📏 एकूण अंतर: $dist\n✅ स्थिती: पूर्ण\n👤 चालक: $driverName'
              : 'Trip completed successfully! Thank you for choosing DharRide.\n\n💰 Total Fare: ₹$fare (0% Platform Fee)\n📏 Total Distance: $dist\n✅ Status: Completed\n👤 Driver: $driverName';
        }
        break;

      case NotificationType.rideCancelled:
        if (role == UserRole.driver) {
          title = isMr ? 'प्रवास रद्द झाला' : 'Ride Cancelled';
          body = isMr ? 'कारण: $cancelReason' : 'Reason: $cancelReason';
          bigText = isMr
              ? 'राइड रद्द झाली आहे.\n\n❓ कारण: $cancelReason\n🆔 राइड आयडी: $rideId\n📍 पिकअप स्थान: $pickup\n\nतुम्ही नवीन राइड्स मिळवण्यासाठी ऑनलाइन आहात.'
              : 'Ride has been cancelled.\n\n❓ Reason: $cancelReason\n🆔 Ride ID: $rideId\n📍 Pickup Spot: $pickup\n\nYou are online to receive new requests.';
        } else {
          title = isMr ? 'प्रवास रद्द झाला' : 'Ride Cancelled';
          body = isMr ? 'कारण: $cancelReason' : 'Reason: $cancelReason';
          bigText = isMr
              ? 'तुमची राइड रद्द झाली आहे.\n\n❓ कारण: $cancelReason\n🆔 राइड आयडी: $rideId\n📍 पिकअप स्थान: $pickup\n\nनवीन ऑटो बुक करण्यासाठी खाली टॅप करा.'
              : 'Your ride has been cancelled.\n\n❓ Reason: $cancelReason\n🆔 Ride ID: $rideId\n📍 Pickup Spot: $pickup\n\nTap below to book another auto in Dharashiv.';
        }
        break;

      case NotificationType.systemAlert:
      case NotificationType.announcement:
        title = notification.getTitle(isMr);
        body = notification.getBody(isMr);
        bigText =
            '${notification.getTitle(isMr)}\n\n${notification.getBody(isMr)}\n\n${isMr ? "धाराशिवचे स्थानिक ऑटो नेटवर्क" : "Dharashiv's Local Auto Platform"}';
        break;
    }

    return {
      'title': title,
      'body': body,
      'bigText': bigText,
    };
  }

  /// Handles incoming notification response when user taps either:
  /// - An action button (`response.actionId` is present)
  /// - The notification body (`response.actionId` is null/empty)
  Future<void> handleNotificationResponse(NotificationResponse response) async {
    final String? payloadStr = response.payload;
    final String? actionId = response.actionId;

    Map<String, dynamic> data = {};
    if (payloadStr != null && payloadStr.isNotEmpty) {
      try {
        data = jsonDecode(payloadStr) as Map<String, dynamic>;
      } catch (e) {
        debugPrint('Error decoding notification payload: $e');
      }
    }

    final String notificationId = data['id'] as String? ?? 'notif';
    final String typeName = data['type'] as String? ?? '';
    final String roleName = data['role'] as String? ?? '';
    final String rideId = data['rideId'] as String? ?? '';
    final String driverPhone = data['driverPhone'] as String? ?? '';
    final String customerPhone = data['customerPhone'] as String? ?? '';

    // Mark as read in repository only when an authenticated session is active
    final activeUser = _container?.read(currentUserProvider);
    if (_container != null && activeUser != null) {
      _container!.read(notificationRepositoryProvider.notifier).markAsRead(notificationId);
    }

    // Do not route notification taps into protected screens when logged out
    if (_container != null && activeUser == null) {
      _navigateTo('/login');
      return;
    }

    // Determine role
    UserRole? currentRole = activeUser?.role;
    if (currentRole == null && roleName.isNotEmpty) {
      currentRole = UserRole.values.firstWhere(
        (r) => r.name == roleName,
        orElse: () => UserRole.customer,
      );
    }

    // 1. Phone Call Actions (Call Driver / Call Customer)
    if (actionId == actionCallDriver) {
      if (driverPhone.trim().isEmpty) {
        _showFeedbackSnackBar('Driver phone unavailable.');
        return;
      }
      await _makePhoneCall(driverPhone);
      _navigateTo('/customer/active-ride');
      _showFeedbackSnackBar('Calling driver ($driverPhone)...');
      return;
    } else if (actionId == actionCallCustomer) {
      if (customerPhone.trim().isEmpty) {
        _showFeedbackSnackBar('Customer phone unavailable.');
        return;
      }
      await _makePhoneCall(customerPhone);
      _navigateTo('/driver/active-ride');
      _showFeedbackSnackBar('Calling customer ($customerPhone)...');
      return;
    }

    // 2. Accept Ride Action (Driver)
    if (actionId == actionAcceptRide) {
      if (_container != null) {
        final driver = _container!.read(currentDriverProvider);
        if (driver == null || rideId.isEmpty) {
          _showFeedbackSnackBar('Driver session required to accept rides.');
          return;
        }
        _container!.read(rideRepositoryProvider.notifier).driverAcceptRide(rideId, driver);
      }
      _navigateTo('/driver/active-ride');
      _showFeedbackSnackBar('Ride $rideId Accepted! Heading to pickup.');
      return;
    }

    // 3. Reject Ride Action (Driver)
    if (actionId == actionRejectRide) {
      if (_container != null) {
        _container!.read(rideRepositoryProvider.notifier).cancelActiveRide('Driver declined');
      }
      _navigateTo('/driver/home');
      _showFeedbackSnackBar('Ride $rideId Declined.');
      return;
    }

    // 4. Cancel Ride Action (Customer)
    if (actionId == actionCancelRide) {
      if (_container != null) {
        _container!.read(rideRepositoryProvider.notifier).cancelActiveRide('Customer cancelled');
      }
      _navigateTo('/customer/home');
      _showFeedbackSnackBar('Ride request cancelled.');
      return;
    }

    // 5. Rate Ride Action (Customer)
    if (actionId == actionRateRide) {
      _navigateTo('/customer/rating');
      return;
    }

    // 6. View Receipt / Earnings
    if (actionId == actionViewReceipt || actionId == actionViewEarnings) {
      if (currentRole == UserRole.driver) {
        _navigateTo('/driver/rides');
      } else {
        _navigateTo('/customer/rides');
      }
      return;
    }

    // 7. Book Again
    if (actionId == actionBookAgain) {
      _navigateTo('/customer/home');
      return;
    }

    // 8. Return Home / Find Rides
    if (actionId == actionDriverHome || actionId == actionFindRides) {
      _navigateTo('/driver/home');
      return;
    }

    // 9. View Alerts / Manage Alerts
    if (actionId == actionViewAlerts) {
      if (currentRole == UserRole.driver) {
        _navigateTo('/driver/notifications');
      } else {
        _navigateTo('/customer/notifications');
      }
      return;
    }
    if (actionId == actionManageAlerts) {
      return;
    }

    // 10. View Ride / Track Trip or Default Notification Body Tap
    if (actionId == actionViewRide ||
        actionId == actionTrackRide ||
        actionId == null ||
        actionId.isEmpty) {
      if (currentRole == UserRole.driver) {
        if (typeName == NotificationType.newRideRequest.name) {
          _navigateTo('/driver/home');
        } else if (typeName == NotificationType.rideCompleted.name) {
          _navigateTo('/driver/rides');
        } else {
          _navigateTo('/driver/active-ride');
        }
      } else {
        // Customer default
        if (typeName == NotificationType.newRideRequest.name) {
          _navigateTo('/customer/searching');
        } else if (typeName == NotificationType.rideCompleted.name) {
          _navigateTo('/customer/rating');
        } else if (typeName == NotificationType.systemAlert.name ||
            typeName == NotificationType.announcement.name) {
          _navigateTo('/customer/notifications');
        } else {
          _navigateTo('/customer/active-ride');
        }
      }
    }
  }

  /// Triggers a test notification for the specified [NotificationType] and [UserRole].
  Future<bool> showTestNotificationForType(
    NotificationType type, {
    UserRole? role,
    bool isMr = false,
    bool playSound = true,
    bool enableVibration = true,
  }) async {
    final template = _getSampleNotificationForType(type);
    return showNotificationForModel(
      template,
      userRole: role,
      isMr: isMr,
      playSound: playSound,
      enableVibration: enableVibration,
    );
  }

  Future<void> _makePhoneCall(String phone) async {
    final cleanPhone = phone.replaceAll(RegExp(r'\s+'), '');
    final uri = Uri.parse('tel:$cleanPhone');
    try {
      if (await canLaunchUrl(uri)) {
        await launchUrl(uri);
      } else {
        debugPrint('Cannot launch phone dialer for: $cleanPhone');
      }
    } catch (e) {
      debugPrint('Error launching dialer: $e');
    }
  }

  void _navigateTo(String route) {
    if (_container != null) {
      final router = _container!.read(appRouterProvider);
      try {
        router.push(route);
        return;
      } catch (e) {
        try {
          router.go(route);
          return;
        } catch (_) {}
      }
    }
    _pendingRoute = route;
  }

  void _showFeedbackSnackBar(String message) {
    final context = rootNavigatorKey.currentContext;
    if (context != null && context.mounted) {
      ScaffoldMessenger.of(context).hideCurrentSnackBar();
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            message,
            style: const TextStyle(fontWeight: FontWeight.bold),
          ),
          backgroundColor: BrandConfig.textPrimaryBlack,
          behavior: SnackBarBehavior.floating,
          duration: const Duration(seconds: 3),
        ),
      );
    }
  }

  NotificationModel _getSampleNotificationForType(NotificationType type) {
    try {
      return DemoData.demoNotifications.firstWhere((n) => n.type == type);
    } catch (_) {
      return _createFallbackNotification(type);
    }
  }

  NotificationModel _createFallbackNotification(NotificationType type) {
    switch (type) {
      case NotificationType.newRideRequest:
        return const NotificationModel(
          id: 'test_new_request',
          type: NotificationType.newRideRequest,
          category: NotificationCategory.rides,
          titleEn: 'New Ride Request',
          titleMr: 'नवीन राइड विनंती',
          bodyEn: 'A new ride request is nearby.',
          bodyMr: 'जवळपास नवीन राइड विनंती आहे.',
          timestamp: 'Just now',
          isRead: false,
          rideId: 'RIDE-9021',
          pickupAddress: 'Dharashiv Central Bus Stand',
          destinationAddress: 'Government Civil Hospital',
          pickupDistance: '2.3 km',
          dropDistance: '6.8 km',
          fare: 120.0,
          actionLabelEn: 'Accept',
          actionLabelMr: 'स्वीकारा',
        );
      case NotificationType.rideAccepted:
        return const NotificationModel(
          id: 'test_ride_accepted',
          type: NotificationType.rideAccepted,
          category: NotificationCategory.rides,
          titleEn: 'Ride Accepted!',
          titleMr: 'राइड स्वीकारली!',
          bodyEn: 'Ramesh Shinde accepted your ride.',
          bodyMr: 'रमेश शिंदे यांनी तुमची राइड स्वीकारली.',
          timestamp: 'Just now',
          isRead: false,
          rideId: 'RIDE-9021',
          driverName: 'Ramesh Shinde',
          driverPhone: '9422054321',
          autoNumber: 'MH-25-AZ-4589',
          statusBadgeEn: 'Accepted',
          statusBadgeMr: 'स्वीकारले',
          fare: 120.0,
        );
      case NotificationType.driverArriving:
        return const NotificationModel(
          id: 'test_driver_arriving',
          type: NotificationType.driverArriving,
          category: NotificationCategory.rides,
          titleEn: 'Driver is Arriving',
          titleMr: 'चालक येत आहे',
          bodyEn: 'Ramesh Shinde is on the way.',
          bodyMr: 'रमेश शिंदे पिकअपकडे येत आहेत.',
          timestamp: 'Just now',
          isRead: false,
          rideId: 'RIDE-9021',
          driverName: 'Ramesh Shinde',
          driverPhone: '9422054321',
          autoNumber: 'MH-25-AZ-4589',
          distance: '0.5 km away',
          eta: 'ETA: 2 min',
          fare: 120.0,
        );
      case NotificationType.driverArrived:
        return const NotificationModel(
          id: 'test_driver_arrived',
          type: NotificationType.driverArrived,
          category: NotificationCategory.rides,
          titleEn: 'Driver Arrived!',
          titleMr: 'चालक पोहोचला!',
          bodyEn: 'Ramesh Shinde has arrived at your location.',
          bodyMr: 'रमेश शिंदे तुमच्या स्थानावर पोहोचले आहेत.',
          timestamp: 'Just now',
          isRead: false,
          rideId: 'RIDE-9021',
          driverName: 'Ramesh Shinde',
          driverPhone: '9422054321',
          autoNumber: 'MH-25-AZ-4589',
          fare: 120.0,
        );
      case NotificationType.rideStarted:
        return const NotificationModel(
          id: 'test_ride_started',
          type: NotificationType.rideStarted,
          category: NotificationCategory.rides,
          titleEn: 'Ride Started',
          titleMr: 'प्रवास सुरू झाला',
          bodyEn: 'Your ride has started.\nEnjoy the ride!',
          bodyMr: 'तुमचा प्रवास सुरू झाला आहे.\nसुखकर प्रवासाच्या शुभेच्छा!',
          timestamp: 'Just now',
          isRead: false,
          rideId: 'RIDE-9021',
          driverName: 'Ramesh Shinde',
          driverPhone: '9422054321',
          autoNumber: 'MH-25-AZ-4589',
          fare: 120.0,
        );
      case NotificationType.rideCompleted:
        return const NotificationModel(
          id: 'test_ride_completed',
          type: NotificationType.rideCompleted,
          category: NotificationCategory.rides,
          titleEn: 'Ride Completed 🎉',
          titleMr: 'प्रवास पूर्ण झाला 🎉',
          bodyEn: 'Trip completed successfully!',
          bodyMr: 'प्रवास यशस्वीरीत्या पूर्ण झाला!',
          timestamp: 'Just now',
          isRead: false,
          rideId: 'RIDE-9021',
          fare: 120.0,
          distance: '14 km',
          statusBadgeEn: 'Done',
          statusBadgeMr: 'पूर्ण',
        );
      case NotificationType.rideCancelled:
        return const NotificationModel(
          id: 'test_ride_cancelled',
          type: NotificationType.rideCancelled,
          category: NotificationCategory.rides,
          titleEn: 'Ride Cancelled',
          titleMr: 'प्रवास रद्द झाला',
          bodyEn: 'Your ride has been cancelled.',
          bodyMr: 'तुमची राइड रद्द करण्यात आली आहे.',
          timestamp: 'Just now',
          isRead: false,
          rideId: 'RIDE-9021',
          cancelReason: 'Driver unavailable',
          cancelReasonMr: 'चालक अनुपलब्ध',
        );
      case NotificationType.systemAlert:
      case NotificationType.announcement:
        return const NotificationModel(
          id: 'test_alert',
          type: NotificationType.systemAlert,
          category: NotificationCategory.alerts,
          titleEn: 'High Demand Area Alert',
          titleMr: 'जास्त मागणीचा परिसर सूचना',
          bodyEn: 'Peak travel demand detected around Dharashiv Central Bus Stand today.',
          bodyMr: 'मध्यवर्ती बस स्थानक परिसरात आज प्रवाशांची जास्त मागणी आहे.',
          timestamp: 'Just now',
          isRead: false,
        );
    }
  }

  Color _getNotificationColor(NotificationType type) {
    switch (type) {
      case NotificationType.newRideRequest:
      case NotificationType.rideAccepted:
      case NotificationType.driverArriving:
      case NotificationType.driverArrived:
      case NotificationType.rideStarted:
      case NotificationType.rideCompleted:
      case NotificationType.announcement:
      case NotificationType.systemAlert:
        return BrandConfig.accentYellow;
      case NotificationType.rideCancelled:
        return AppColors.error;
    }
  }

  String _getNotificationTag(NotificationType type, bool isMr) {
    switch (type) {
      case NotificationType.newRideRequest:
        return isMr ? 'नवीन विनंती • आता' : 'New Request • Now';
      case NotificationType.rideAccepted:
        return isMr ? 'राइड स्वीकारली • आता' : 'Ride Accepted • Now';
      case NotificationType.driverArriving:
        return isMr ? 'चालक येत आहे • आता' : 'Driver Arriving • Now';
      case NotificationType.driverArrived:
        return isMr ? 'चालक पोहोचला • आता' : 'Driver Arrived • Now';
      case NotificationType.rideStarted:
        return isMr ? 'प्रवास सुरू • आता' : 'Ride Started • Now';
      case NotificationType.rideCompleted:
        return isMr ? 'प्रवास पूर्ण • आता' : 'Trip Completed • Now';
      case NotificationType.rideCancelled:
        return isMr ? 'राइड रद्द • आता' : 'Ride Cancelled • Now';
      case NotificationType.announcement:
        return isMr ? 'महत्त्वाची सूचना • आता' : 'Announcement • Now';
      case NotificationType.systemAlert:
        return isMr ? 'प्रणाली सूचना • आता' : 'Alert • Now';
    }
  }

  int _getStableNotificationId(NotificationType type, String rawId) {
    final base = (type.index + 1) * 1000;
    final idOffset = rawId.isNotEmpty
        ? rawId.hashCode.abs() % 1000
        : DateTime.now().millisecondsSinceEpoch % 1000;
    return base + idOffset;
  }
}

/// Riverpod provider for accessing [LocalNotificationService].
final localNotificationServiceProvider = Provider<LocalNotificationService>((ref) {
  final service = LocalNotificationService();
  service.initialize();
  return service;
});
