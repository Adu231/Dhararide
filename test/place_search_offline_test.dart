import 'dart:convert';
import 'package:dharride/core/services/place_search_service.dart';
import 'package:dharride/core/theme/app_colors.dart';
import 'package:dharride/core/theme/app_theme.dart';
import 'package:dharride/data/models/enums.dart';
import 'package:dharride/data/session/session_manager.dart';
import 'package:dharride/features/customer/customer_home_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;

class _MockHttpClient extends http.BaseClient {
  final Future<http.Response> Function(http.Request request) handler;

  _MockHttpClient(this.handler);

  @override
  Future<http.StreamedResponse> send(http.BaseRequest request) async {
    final httpRequest = request as http.Request;
    final response = await handler(httpRequest);
    return http.StreamedResponse(
      Stream.value(response.bodyBytes),
      response.statusCode,
      headers: response.headers,
    );
  }
}

void main() {
  test(
      'PlaceSearchService.searchPlacesWithStatus sets isOfflineFallback cleanly and retries online after failure',
      () async {
    bool shouldFail = true;
    int httpCalls = 0;

    final mockClient = _MockHttpClient((request) async {
      httpCalls++;
      if (shouldFail) {
        return http.Response('Service Unavailable', 503);
      }
      final photonJson = {
        'features': [
          {
            'geometry': {
              'coordinates': [76.0450, 18.1920],
            },
            'properties': {
              'osm_id': 9988,
              'name': 'Bus Stand Shopping Complex',
              'street': 'Station Road',
              'city': 'Dharashiv',
              'state': 'Maharashtra',
              'osm_value': 'marketplace',
            },
          }
        ],
      };
      return http.Response(
        jsonEncode(photonJson),
        200,
        headers: {'content-type': 'application/json'},
      );
    });

    final service = PlaceSearchService(client: mockClient);

    // 1. Offline failure falls back to matched Dharashiv landmarks and flags isOfflineFallback
    final offlineOutcome = await service.searchPlacesWithStatus('bus stand');
    expect(offlineOutcome.isOfflineFallback, isTrue);
    expect(
      offlineOutcome.results.any((r) => r.name.toLowerCase().contains('bus stand')),
      isTrue,
    );
    final callsAfterFailure = httpCalls;
    expect(callsAfterFailure, greaterThan(0));

    // 2. Retry succeeds online (was not cached when failed) and clears offline flag
    shouldFail = false;
    final retryOutcome = await service.searchPlacesWithStatus(
      'bus stand',
      forceRefresh: true,
    );
    expect(httpCalls, greaterThan(callsAfterFailure));
    expect(retryOutcome.isOfflineFallback, isFalse);
    expect(
      retryOutcome.results.any((r) => r.name == 'Bus Stand Shopping Complex'),
      isTrue,
    );
  });

  testWidgets(
      'CustomerHomeScreen location picker shows offline banner with Retry on failure and hides it once retry succeeds (Light/Dark & EN/MR)',
      (WidgetTester tester) async {
    bool shouldFail = true;
    int calls = 0;

    final mockClient = _MockHttpClient((request) async {
      calls++;
      if (shouldFail) {
        return http.Response('Gateway Timeout', 504);
      }
      final photonJson = {
        'features': [
          {
            'geometry': {
              'coordinates': [76.0442, 18.1901],
            },
            'properties': {
              'osm_id': 7711,
              'name': 'Central Bus Depot Online',
              'street': 'Main Road',
              'city': 'Dharashiv',
              'state': 'Maharashtra',
              'osm_value': 'bus_station',
            },
          }
        ],
      };
      return http.Response(
        jsonEncode(photonJson),
        200,
        headers: {'content-type': 'application/json'},
      );
    });

    final container = ProviderContainer(
      overrides: [
        placeSearchServiceProvider.overrideWithValue(
          PlaceSearchService(client: mockClient),
        ),
      ],
    );
    addTearDown(container.dispose);

    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          darkTheme: AppTheme.darkTheme,
          themeMode: ThemeMode.dark,
          home: const CustomerHomeScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    // Open Pickup place picker
    await tester.tap(find.text('Dharashiv Central Bus Stand').first);
    await tester.pumpAndSettle();

    // Enter query -> triggers 350ms debounce and offline fallback
    await tester.enterText(find.byType(TextField).last, 'bus stand');
    await tester.pump(const Duration(milliseconds: 400));
    await tester.pumpAndSettle();

    expect(
      find.text('Online search unavailable — showing local Dharashiv landmarks.'),
      findsOneWidget,
    );
    expect(find.text('Retry'), findsWidgets);
    // Preserves instant local landmark suggestion
    expect(find.text('Dharashiv Central Bus Stand'), findsWidgets);

    // Check Dark Mode contrast on the offline banner text
    final bannerText = tester.widget<Text>(
      find.text('Online search unavailable — showing local Dharashiv landmarks.'),
    );
    expect(bannerText.style?.color, equals(AppColors.darkTextPrimary));

    // Verify Marathi label works too
    container.read(languageProvider.notifier).setLanguage(AppLanguage.marathi);
    await tester.pumpAndSettle();
    expect(
      find.text('ऑनलाइन शोध उपलब्ध नाही — ऑफलाइन स्थानिक ठिकाणे दाखवत आहे.'),
      findsOneWidget,
    );
    expect(find.text('पुन्हा प्रयत्न करा'), findsWidgets);

    // Switch back to EN and tap Retry inside the place search sheet after network recovers
    container.read(languageProvider.notifier).setLanguage(AppLanguage.english);
    await tester.pumpAndSettle();
    shouldFail = false;
    final callsBeforeRetry = calls;

    await tester.tap(find.text('Retry').last);
    await tester.pumpAndSettle();

    expect(calls, greaterThan(callsBeforeRetry));
    expect(
      find.text('Online search unavailable — showing local Dharashiv landmarks.'),
      findsNothing,
    );
    expect(find.text('Central Bus Depot Online'), findsOneWidget);
  });

  testWidgets(
      'CustomerHomeScreen location picker offline banner maintains readable Light Mode contrast',
      (WidgetTester tester) async {
    final mockClient = _MockHttpClient((request) async {
      return http.Response('Offline', 503);
    });

    final container = ProviderContainer(
      overrides: [
        placeSearchServiceProvider.overrideWithValue(
          PlaceSearchService(client: mockClient),
        ),
      ],
    );
    addTearDown(container.dispose);

    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          darkTheme: AppTheme.darkTheme,
          themeMode: ThemeMode.light,
          home: const CustomerHomeScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    await tester.tap(find.text('Dharashiv Central Bus Stand').first);
    await tester.pumpAndSettle();

    await tester.enterText(find.byType(TextField).last, 'bus stand');
    await tester.pump(const Duration(milliseconds: 400));
    await tester.pumpAndSettle();

    final bannerText = tester.widget<Text>(
      find.text('Online search unavailable — showing local Dharashiv landmarks.'),
    );
    expect(bannerText.style?.color, equals(AppColors.textPrimary));
  });
}
