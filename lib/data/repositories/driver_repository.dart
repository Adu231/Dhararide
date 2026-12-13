import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/network/api_client.dart';
import '../../core/network/auth_token_refresher.dart';
import '../../core/services/h3_service.dart';
import '../models/driver_model.dart';
import '../models/enums.dart';
import '../demo/demo_data.dart';
import 'api_repository_support.dart';

final h3ServiceProvider = Provider<H3Service>((ref) {
  return H3Service();
});

class DriverRepositoryNotifier extends Notifier<List<DriverModel>> {
  @override
  List<DriverModel> build() {
    final mode = ref.watch(repositoryDataSourceModeProvider);
    if (mode == RepositoryDataSourceMode.api) {
      return const [];
    }

    final h3 = ref.watch(h3ServiceProvider);
    final initialDrivers = [
      DemoData.demoDriver,
      DemoData.demoDriver2,
      DemoData.demoDriver3,
      DemoData.demoPendingDriver,
    ];

    // Compute initial H3 cell index for drivers with coordinates
    return initialDrivers.map((d) {
      if (d.currentLatitude != null && d.currentLongitude != null) {
        final cell = h3.geoToCell(d.currentLatitude!, d.currentLongitude!);
        return d.copyWith(h3Index: cell);
      }
      return d;
    }).toList();
  }

  /// Fetches the authenticated driver profile via centralized [ApiClient].
  Future<DriverModel> fetchDriverProfileRemote({
    String? endpointPath,
    ApiCancelToken? cancelToken,
  }) async {
    final apiClient = ref.read(apiClientProvider);
    return executeApiContractCall<DriverModel>(
      apiClient: apiClient,
      endpointPath: endpointPath,
      call: (path) async {
        final response = await apiClient.get<DriverModel>(
          path,
          authPolicy: ApiAuthPolicy.authenticated,
          cancelToken: cancelToken,
          decoder: (json) => decodeJsonModelObject(json, DriverModel.fromJson),
        );
        final fetched = response.data!;
        state = [fetched, ...state.where((d) => d.id != fetched.id)];
        return fetched;
      },
    );
  }

  /// Syncs driver online/offline status with backend when contract is configured.
  Future<DriverModel> updateAvailabilityRemote({
    required DriverAvailability availability,
    String? endpointPath,
    ApiCancelToken? cancelToken,
  }) async {
    final apiClient = ref.read(apiClientProvider);
    return executeApiContractCall<DriverModel>(
      apiClient: apiClient,
      endpointPath: endpointPath,
      call: (path) async {
        final response = await apiClient.patch<DriverModel>(
          path,
          body: {'availability': availability.name},
          authPolicy: ApiAuthPolicy.authenticated,
          cancelToken: cancelToken,
          decoder: (json) => decodeJsonModelObject(json, DriverModel.fromJson),
        );
        final updated = response.data!;
        state = [updated, ...state.where((d) => d.id != updated.id)];
        return updated;
      },
    );
  }

  /// Fetches the authenticated driver's KYC verification status only.
  ///
  /// Strictly omits private KYC document URLs, filenames, or storage paths so
  /// drivers can inspect only approval status (`approved`, `pending`,
  /// `rejected`, `suspended`).
  Future<DriverVerificationStatus> fetchKycStatusRemote({
    String? driverId,
    String? endpointPath,
    ApiCancelToken? cancelToken,
  }) async {
    final apiClient = ref.read(apiClientProvider);
    return executeApiContractCall<DriverVerificationStatus>(
      apiClient: apiClient,
      endpointPath: endpointPath,
      call: (path) async {
        final response = await apiClient.get<Map<String, dynamic>>(
          path,
          authPolicy: ApiAuthPolicy.authenticated,
          cancelToken: cancelToken,
          decoder: (json) => decodeJsonModelObject(json, (m) => m),
        );
        final payload = response.data ?? const <String, dynamic>{};
        final rawStatus = payload['verificationStatus'] ?? payload['kycStatus'];
        final resolvedStatus = DriverVerificationStatus.fromJson(
          rawStatus?.toString(),
        );
        final isSuspended = payload['isSuspended'] as bool?;
        final rejectionReason = payload['rejectionReason'] as String?;

        if (driverId != null && driverId.isNotEmpty) {
          state = state.map((d) {
            if (d.id != driverId) return d;
            return d.copyWith(
              verificationStatus: resolvedStatus,
              isSuspended: isSuspended ?? d.isSuspended,
              rejectionReason: rejectionReason ?? d.rejectionReason,
            );
          }).toList();
        }
        return resolvedStatus;
      },
    );
  }

  /// Submits driver registration metadata and server-confirmed document refs.
  ///
  /// Expects documents to have already been uploaded via
  /// `KycDocumentUploadService`. Never transmits raw file bytes or fabricated
  /// `secure_storage://` URIs.
  Future<DriverModel> submitDriverKycRegistrationRemote({
    required String name,
    required String phone,
    required String autoNumber,
    required String upiId,
    required DriverDocuments documents,
    Map<DocumentType, String>? serverDocumentIds,
    String? endpointPath,
    ApiCancelToken? cancelToken,
  }) async {
    final apiClient = ref.read(apiClientProvider);
    return executeApiContractCall<DriverModel>(
      apiClient: apiClient,
      endpointPath: endpointPath,
      call: (path) async {
        final docSummary = <String, dynamic>{
          'documentConsentGiven': documents.documentConsentGiven,
          'consentTimestamp': documents.consentTimestamp?.toUtc().toIso8601String(),
          'documents': {
            if (serverDocumentIds != null)
              for (final entry in serverDocumentIds.entries)
                entry.key.name: {'documentId': entry.value},
          },
        };
        final response = await apiClient.post<DriverModel>(
          path,
          body: {
            'name': name.trim(),
            'phone': phone.trim(),
            'autoNumber': autoNumber.trim().toUpperCase(),
            if (upiId.trim().isNotEmpty) 'upiId': upiId.trim(),
            'kyc': docSummary,
          },
          authPolicy: ApiAuthPolicy.authenticated,
          allowAuthRetry: false,
          cancelToken: cancelToken,
          decoder: (json) => decodeJsonModelObject(json, DriverModel.fromJson),
        );
        final registered = response.data!;
        state = [
          registered,
          ...state.where(
            (d) => d.userId != registered.userId && d.phone != registered.phone,
          ),
        ];
        return registered;
      },
    );
  }

  void toggleOnlineStatus(String driverId, bool isOnline) {
    state = state.map((d) {
      if (d.id == driverId) {
        return d.copyWith(
          availability: isOnline ? DriverAvailability.online : DriverAvailability.offline,
        );
      }
      return d;
    }).toList();
  }

  void updateDriverLocation(String driverId, double lat, double lon) {
    final h3 = ref.read(h3ServiceProvider);
    final cell = h3.geoToCell(lat, lon);

    state = state.map((d) {
      if (d.id == driverId) {
        return d.copyWith(
          currentLatitude: lat,
          currentLongitude: lon,
          lastLocationUpdate: DateTime.now(),
          h3Index: cell,
        );
      }
      return d;
    }).toList();
  }

  void updateVerificationStatus(String driverId, DriverVerificationStatus status) {
    state = state.map((d) {
      if (d.id == driverId) {
        return d.copyWith(verificationStatus: status);
      }
      return d;
    }).toList();
  }

  /// Updates ONLY the driver's display name; phone, vehicle, and KYC fields are immutable here.
  void updateDriverName(String driverId, String trimmedName) {
    final cleanName = trimmedName.trim();
    if (cleanName.isEmpty) return;
    state = state.map((d) {
      if (d.id == driverId) {
        return d.copyWith(name: cleanName);
      }
      return d;
    }).toList();
  }

  DriverModel? getDriverByUserId(String userId) {
    try {
      return state.firstWhere((d) => d.userId == userId);
    } catch (_) {
      return null;
    }
  }

  DriverModel? getDriverById(String driverId) {
    try {
      return state.firstWhere((d) => d.id == driverId);
    } catch (_) {
      return null;
    }
  }

  DriverModel registerDriver({
    required String userId,
    required String name,
    required String phone,
    required String autoNumber,
    required String upiId,
    DriverDocuments? documents,
  }) {
    final newDriver = DriverModel(
      id: 'drv_${DateTime.now().millisecondsSinceEpoch}',
      userId: userId,
      name: name.trim(),
      phone: phone.trim(),
      autoNumber: autoNumber.trim().toUpperCase(),
      upiId: upiId.trim(),
      verificationStatus: DriverVerificationStatus.pending,
      documents: documents,
    );
    // Remove any previous pending registration for this user/phone to avoid duplicates
    state = [newDriver, ...state.where((d) => d.userId != userId && d.phone != phone)];
    return newDriver;
  }
}

final driverRepositoryProvider = NotifierProvider<DriverRepositoryNotifier, List<DriverModel>>(DriverRepositoryNotifier.new);

