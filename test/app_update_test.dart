import 'dart:convert';
import 'package:dharride/core/config/api_config.dart';
import 'package:dharride/core/network/api_client.dart';
import 'package:dharride/core/network/api_exception.dart';
import 'package:dharride/data/repositories/api_repository_support.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

import 'package:dharride/core/services/app_update_service.dart';
import 'package:dharride/core/widgets/app_update_dialog.dart';
import 'package:dharride/data/models/app_update_config.dart';

void main() {
  const service = AppUpdateService();
  const installedV1 = InstalledAppVersion(versionName: '1.0.0', versionCode: 1);
  const installedV3 = InstalledAppVersion(versionName: '1.0.2', versionCode: 3);

  group('AppUpdateService.evaluateUpdate', () {
    test('returns none when update is disabled', () {
      const config = AppUpdateConfig(
        latestVersionName: '1.1.0',
        latestVersionCode: 5,
        minSupportedVersionCode: 4,
        updateType: AppUpdateType.mandatory,
        title: 'New Update Available',
        description: 'Desc',
        releaseNotes: 'Notes',
        enabled: false,
      );
      final result = service.evaluateUpdate(installedV1, config);
      expect(result.requirement, AppUpdateRequirement.none);
      expect(result.shouldPrompt, isFalse);
    });

    test('forces mandatory when installed versionCode is below minSupportedVersionCode', () {
      const config = AppUpdateConfig(
        latestVersionName: '1.1.0',
        latestVersionCode: 5,
        minSupportedVersionCode: 2,
        updateType: AppUpdateType.optional,
        title: 'New Update Available',
        description: 'Desc',
        releaseNotes: 'Notes',
        enabled: true,
      );
      final result = service.evaluateUpdate(installedV1, config);
      expect(result.requirement, AppUpdateRequirement.mandatory);
      expect(result.isMandatory, isTrue);
    });

    test('returns optional when below latestVersionCode and >= minSupportedVersionCode', () {
      const config = AppUpdateConfig(
        latestVersionName: '1.0.2',
        latestVersionCode: 3,
        minSupportedVersionCode: 1,
        updateType: AppUpdateType.optional,
        title: 'New Update Available',
        description: 'Desc',
        releaseNotes: 'Notes',
        enabled: true,
      );
      final result = service.evaluateUpdate(installedV1, config);
      expect(result.requirement, AppUpdateRequirement.optional);
      expect(result.isOptional, isTrue);
    });

    test('returns none when installed versionCode >= latestVersionCode', () {
      const config = AppUpdateConfig(
        latestVersionName: '1.0.2',
        latestVersionCode: 3,
        minSupportedVersionCode: 1,
        updateType: AppUpdateType.mandatory,
        title: 'New Update Available',
        description: 'Desc',
        releaseNotes: 'Notes',
        enabled: true,
      );
      final result = service.evaluateUpdate(installedV3, config);
      expect(result.requirement, AppUpdateRequirement.none);
      expect(result.shouldPrompt, isFalse);
    });

    test('Google Play update hook reports integrationPending without faking success', () async {
      final status = await service.triggerGooglePlayUpdate(
        AppUpdateService.sampleOptionalPreviewConfig(),
      );
      expect(status, PlayUpdateTriggerStatus.integrationPending);
    });
  });

  group('AppUpdateDialog UI', () {
    testWidgets('Mandatory update dialog shows Update Now and hides Later button', (tester) async {
      final config = AppUpdateService.sampleMandatoryPreviewConfig();
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AppUpdateDialog(
              config: config,
              effectiveType: AppUpdateType.mandatory,
              onUpdateNow: () {},
            ),
          ),
        ),
      );

      expect(find.text('New Update Available'), findsOneWidget);
      expect(find.text('Version 1.1.0 (Build 5)'), findsOneWidget);
      expect(find.text("What's New"), findsOneWidget);
      expect(find.text('Update Now'), findsOneWidget);
      expect(find.text('Later'), findsNothing);
    });

    testWidgets('Optional update dialog shows Update Now and Later and dismisses on Later', (tester) async {
      final config = AppUpdateService.sampleOptionalPreviewConfig();
      await tester.pumpWidget(
        MaterialApp(
          home: Builder(
            builder: (context) => Scaffold(
              body: ElevatedButton(
                onPressed: () {
                  AppUpdateDialog.show(
                    context,
                    config: config,
                    effectiveType: AppUpdateType.optional,
                    updateService: service,
                  );
                },
                child: const Text('Open'),
              ),
            ),
          ),
        ),
      );

      await tester.tap(find.text('Open'));
      await tester.pumpAndSettle();

      expect(find.text('Update Now'), findsOneWidget);
      expect(find.text('Later'), findsOneWidget);

      await tester.tap(find.text('Later'));
      await tester.pumpAndSettle();

      expect(find.text('Update Now'), findsNothing);
    });
  });

  group('AppUpdateConfigSource API Readiness', () {
    test('appUpdateConfigSourceProvider switches cleanly between mock LocalNoOp and ApiAppUpdateConfigSource', () {
      final mockContainer = ProviderContainer();
      addTearDown(mockContainer.dispose);
      expect(mockContainer.read(repositoryDataSourceModeProvider), RepositoryDataSourceMode.mock);
      expect(mockContainer.read(appUpdateConfigSourceProvider), isA<LocalNoOpAppUpdateSource>());

      final apiContainer = ProviderContainer(
        overrides: [
          apiConfigProvider.overrideWithValue(
            const ApiConfig(
              environment: ApiEnvironment.development,
              developmentBaseUrl: 'https://dev-api.dharride.test',
            ),
          ),
        ],
      );
      addTearDown(apiContainer.dispose);
      expect(apiContainer.read(repositoryDataSourceModeProvider), RepositoryDataSourceMode.api);
      expect(apiContainer.read(appUpdateConfigSourceProvider), isA<ApiAppUpdateConfigSource>());
    });

    test('ApiAppUpdateConfigSource fails explicitly when unconfigured and parses remote config when endpoint is supplied', () async {
      final unconfiguredSource = ApiAppUpdateConfigSource(
        apiClient: ApiClient(
          config: const ApiConfig(environment: ApiEnvironment.development),
          httpClient: MockClient((_) async => http.Response('{}', 200)),
        ),
      );
      await expectLater(
        unconfiguredSource.fetchUpdateConfig,
        throwsA(isA<ApiException>().having((e) => e.isBackendNotConfigured, 'isBackendNotConfigured', isTrue)),
      );

      final configuredSource = ApiAppUpdateConfigSource(
        apiClient: ApiClient(
          config: const ApiConfig(
            environment: ApiEnvironment.development,
            developmentBaseUrl: 'https://dev-api.dharride.test',
          ),
          httpClient: MockClient((request) async {
            expect(request.headers['Authorization'], isNull);
            return http.Response(
              jsonEncode({
                'latestVersionName': '1.0.5',
                'latestVersionCode': 8,
                'minSupportedVersionCode': 3,
                'updateType': 'mandatory',
                'title': 'Critical Update',
                'description': 'Upgrade required',
                'releaseNotes': 'Security patch',
                'enabled': true,
              }),
              200,
            );
          }),
        ),
        endpointPath: '/app-update-config',
      );
      final cfg = await configuredSource.fetchUpdateConfig();
      expect(cfg, isNotNull);
      expect(cfg!.latestVersionCode, 8);
      expect(cfg.updateType, AppUpdateType.mandatory);
      expect(cfg.enabled, isTrue);
    });
  });
}

