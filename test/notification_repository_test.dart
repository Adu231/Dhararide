import 'dart:convert';
import 'dart:io';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:dharride/core/config/api_config.dart';
import 'package:dharride/core/network/api_client.dart';
import 'package:dharride/core/network/api_exception.dart';
import 'package:dharride/data/models/enums.dart';
import 'package:dharride/data/models/notification_model.dart';
import 'package:dharride/data/models/notification_settings_model.dart';
import 'package:dharride/data/repositories/api_repository_support.dart';
import 'package:dharride/data/repositories/notification_repository.dart';

void main() {
  group('NotificationRepository tests', () {
    late ProviderContainer container;

    setUp(() {
      container = ProviderContainer();
    });

    tearDown(() {
      container.dispose();
    });

    test('Initial repository state contains mock notifications with unread count', () {
      final state = container.read(notificationRepositoryProvider);
      expect(state.notifications.isNotEmpty, true);
      expect(state.unreadCount, greaterThan(0));
      expect(state.activeFilter, NotificationCategory.all);
    });

    test('Category filtering works correctly', () {
      final notifier = container.read(notificationRepositoryProvider.notifier);

      notifier.setFilter(NotificationCategory.rides);
      var state = container.read(notificationRepositoryProvider);
      expect(state.activeFilter, NotificationCategory.rides);
      for (final n in state.filteredNotifications) {
        expect(n.category, NotificationCategory.rides);
      }

      notifier.setFilter(NotificationCategory.alerts);
      state = container.read(notificationRepositoryProvider);
      expect(state.activeFilter, NotificationCategory.alerts);
      for (final n in state.filteredNotifications) {
        expect(n.category, NotificationCategory.alerts);
      }

      notifier.setFilter(NotificationCategory.all);
      state = container.read(notificationRepositoryProvider);
      expect(state.filteredNotifications.length, state.allCount);
    });

    test('markAsRead marks specific notification as read', () {
      final notifier = container.read(notificationRepositoryProvider.notifier);
      final initialUnread = container.read(notificationRepositoryProvider).unreadCount;

      notifier.markAsRead('notif_new_request');
      final updated = container.read(notificationRepositoryProvider);
      final item = updated.notifications.firstWhere((n) => n.id == 'notif_new_request');
      expect(item.isRead, true);
      expect(updated.unreadCount, initialUnread - 1);
    });

    test('markAllAsRead marks every notification as read', () {
      final notifier = container.read(notificationRepositoryProvider.notifier);
      notifier.markAllAsRead();

      final state = container.read(notificationRepositoryProvider);
      expect(state.unreadCount, 0);
      expect(state.notifications.every((n) => n.isRead), true);
    });

    test('clearNotification removes single notification', () {
      final notifier = container.read(notificationRepositoryProvider.notifier);
      final initialCount = container.read(notificationRepositoryProvider).allCount;

      notifier.clearNotification('notif_new_request');
      final state = container.read(notificationRepositoryProvider);
      expect(state.allCount, initialCount - 1);
      expect(state.notifications.any((n) => n.id == 'notif_new_request'), false);
    });

    test('clearAll removes all notifications and resetToMockData restores them', () {
      final notifier = container.read(notificationRepositoryProvider.notifier);

      notifier.clearAll();
      var state = container.read(notificationRepositoryProvider);
      expect(state.allCount, 0);
      expect(state.filteredNotifications.isEmpty, true);

      notifier.resetToMockData();
      state = container.read(notificationRepositoryProvider);
      expect(state.allCount, greaterThan(0));
    });

    test('addNotification adds item to the beginning of the list', () {
      final notifier = container.read(notificationRepositoryProvider.notifier);
      const testItem = NotificationModel(
        id: 'custom_test_1',
        type: NotificationType.driverArrived,
        titleEn: 'Driver Arrived',
        titleMr: 'चालक आला',
        bodyEn: 'Test body',
        bodyMr: 'टेस्ट मजकूर',
      );

      notifier.addNotification(testItem);
      final state = container.read(notificationRepositoryProvider);
      expect(state.notifications.first.id, 'custom_test_1');
    });
  });

  group('NotificationSettingsNotifier tests', () {
    late ProviderContainer container;

    setUp(() {
      container = ProviderContainer();
    });

    tearDown(() {
      container.dispose();
    });

    test('Initial settings default to true', () {
      final settings = container.read(notificationSettingsProvider);
      expect(settings.rideUpdates, true);
      expect(settings.bookingAlerts, true);
      expect(settings.notificationSounds, true);
      expect(settings.vibration, true);
      expect(settings.promotionalAlerts, true);
    });

    test('Toggles update settings properly', () {
      final notifier = container.read(notificationSettingsProvider.notifier);

      notifier.toggleRideUpdates(false);
      expect(container.read(notificationSettingsProvider).rideUpdates, false);

      notifier.toggleBookingAlerts(false);
      expect(container.read(notificationSettingsProvider).bookingAlerts, false);

      notifier.toggleNotificationSounds(false);
      expect(container.read(notificationSettingsProvider).notificationSounds, false);

      notifier.toggleVibration(false);
      expect(container.read(notificationSettingsProvider).vibration, false);

      notifier.togglePromotionalAlerts(false);
      expect(container.read(notificationSettingsProvider).promotionalAlerts, false);
    });

    test('NotificationSettingsModel serializes and deserializes safely with ISO-8601 UTC updatedAt', () {
      final updatedAt = DateTime.utc(2026, 12, 1, 8, 45);
      final settings = NotificationSettingsModel(
        rideUpdates: true,
        bookingAlerts: false,
        notificationSounds: false,
        vibration: true,
        promotionalAlerts: false,
        updatedAt: updatedAt,
      );

      final json = settings.toJson();
      expect(json['bookingAlerts'], isFalse);
      expect(json['updatedAt'], '2026-12-01T08:45:00.000Z');

      final parsed = NotificationSettingsModel.fromJson(json);
      expect(parsed.rideUpdates, isTrue);
      expect(parsed.bookingAlerts, isFalse);
      expect(parsed.notificationSounds, isFalse);
      expect(parsed.vibration, isTrue);
      expect(parsed.promotionalAlerts, isFalse);
      expect(parsed.updatedAt, updatedAt);

      final defaults = NotificationSettingsModel.fromJson(const {});
      expect(defaults.rideUpdates, isTrue);
      expect(defaults.updatedAt, isNull);
    });
  });

  group('NotificationRepository API Mode Readiness', () {
    test('starts empty in api mode, rejects unconfigured contract cleanly, and propagates offline/API errors', () async {
      final unconfiguredContainer = ProviderContainer(
        overrides: [
          repositoryDataSourceModeProvider.overrideWithValue(RepositoryDataSourceMode.api),
        ],
      );
      addTearDown(unconfiguredContainer.dispose);

      expect(unconfiguredContainer.read(notificationRepositoryProvider).notifications, isEmpty);
      unconfiguredContainer.read(notificationRepositoryProvider.notifier).resetToMockData();
      expect(unconfiguredContainer.read(notificationRepositoryProvider).notifications, isEmpty);

      await expectLater(
        () => unconfiguredContainer
            .read(notificationRepositoryProvider.notifier)
            .fetchNotificationsRemote(),
        throwsA(isA<ApiException>().having((e) => e.isBackendNotConfigured, 'isBackendNotConfigured', isTrue)),
      );
      final errState = unconfiguredContainer.read(notificationRepositoryProvider);
      expect(errState.errorMessage, isNotNull);
      expect(errState.isLoading, isFalse);

      // Network failure sets isOffline: true without falling back to DemoData
      final offlineContainer = ProviderContainer(
        overrides: [
          apiConfigProvider.overrideWithValue(
            const ApiConfig(
              environment: ApiEnvironment.development,
              developmentBaseUrl: 'https://dev-api.dharride.test',
            ),
          ),
          apiClientProvider.overrideWithValue(
            ApiClient(
              config: const ApiConfig(
                environment: ApiEnvironment.development,
                developmentBaseUrl: 'https://dev-api.dharride.test',
              ),
              httpClient: MockClient((_) async => throw const SocketException('Offline')),
            ),
          ),
        ],
      );
      addTearDown(offlineContainer.dispose);

      await expectLater(
        () => offlineContainer
            .read(notificationRepositoryProvider.notifier)
            .fetchNotificationsRemote(endpointPath: '/notifications'),
        throwsA(isA<ApiException>().having((e) => e.isNetworkFailure, 'isNetworkFailure', isTrue)),
      );
      final offlineState = offlineContainer.read(notificationRepositoryProvider);
      expect(offlineState.isOffline, isTrue);
      expect(offlineState.notifications, isEmpty);
    });

    test('hydrates notifications and syncs NotificationSettingsModel via centralized ApiClient', () async {
      final mockHttp = MockClient((request) async {
        if (request.method == 'GET') {
          return http.Response(
            jsonEncode([
              {
                'id': 'remote_n_1',
                'title': 'Service Update',
                'message': 'Zero commission active.',
                'notificationType': 'general_announcement',
                'targetAudience': 'allUsers',
                'createdAt': '2026-12-12T00:00:00.000Z',
                'isRead': false,
              }
            ]),
            200,
          );
        }
        return http.Response(
          jsonEncode({
            'rideUpdates': true,
            'bookingAlerts': false,
            'notificationSounds': true,
            'vibration': true,
            'promotionalAlerts': false,
            'updatedAt': '2026-12-12T01:00:00.000Z',
          }),
          200,
        );
      });

      final container = ProviderContainer(
        overrides: [
          apiConfigProvider.overrideWithValue(
            const ApiConfig(
              environment: ApiEnvironment.development,
              developmentBaseUrl: 'https://dev-api.dharride.test',
            ),
          ),
          apiClientProvider.overrideWithValue(
            ApiClient(
              config: const ApiConfig(
                environment: ApiEnvironment.development,
                developmentBaseUrl: 'https://dev-api.dharride.test',
              ),
              httpClient: mockHttp,
            ),
          ),
        ],
      );
      addTearDown(container.dispose);

      final list = await container
          .read(notificationRepositoryProvider.notifier)
          .fetchNotificationsRemote(endpointPath: '/notifications');
      expect(list.length, 1);
      expect(list.first.id, 'remote_n_1');
      expect(container.read(notificationRepositoryProvider).notifications.length, 1);

      final settingsNotifier = container.read(notificationSettingsProvider.notifier);
      settingsNotifier.toggleBookingAlerts(false);
      final synced = await settingsNotifier.syncSettingsRemote(
        endpointPath: '/notification-settings',
      );
      expect(synced.bookingAlerts, isFalse);
      expect(container.read(notificationSettingsProvider).updatedAt, isNotNull);
    });
  });
}
