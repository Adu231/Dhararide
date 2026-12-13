import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/network/api_client.dart';
import '../../core/network/auth_token_refresher.dart';
import '../demo/demo_data.dart';
import '../models/complaint_model.dart';
import '../models/enums.dart';
import 'api_repository_support.dart';

/// Complaint repository supporting local mock state for development and explicit
/// centralized [ApiClient] execution once backend complaint contracts are connected.
class ComplaintRepositoryNotifier extends Notifier<List<ComplaintModel>> {
  int _seq = 102;

  @override
  List<ComplaintModel> build() {
    final mode = ref.watch(repositoryDataSourceModeProvider);
    if (mode == RepositoryDataSourceMode.api) {
      return const [];
    }
    return List<ComplaintModel>.from(DemoData.demoComplaints);
  }

  List<ComplaintModel> getComplaintsForUser(String userId) {
    return state.where((c) => c.userId == userId).toList();
  }

  ComplaintModel submitComplaint({
    required String userId,
    required String userName,
    required UserRole userRole,
    String? rideId,
    required String category,
    required String description,
  }) {
    _seq++;
    final now = DateTime.now().toIso8601String().substring(0, 10);
    final complaint = ComplaintModel(
      id: 'CMP-$_seq',
      userId: userId,
      userName: userName,
      userRole: userRole,
      rideId: (rideId != null && rideId.trim().isNotEmpty) ? rideId.trim() : null,
      category: category,
      description: description.trim(),
      status: ComplaintStatus.open,
      createdAt: now,
    );
    state = [complaint, ...state];
    return complaint;
  }

  /// Fetches user complaints via centralized [ApiClient]; fails explicitly when unconfigured.
  Future<List<ComplaintModel>> fetchComplaintsRemote({
    String? endpointPath,
    ApiCancelToken? cancelToken,
  }) async {
    final apiClient = ref.read(apiClientProvider);
    return executeApiContractCall<List<ComplaintModel>>(
      apiClient: apiClient,
      endpointPath: endpointPath,
      call: (path) async {
        final response = await apiClient.get<List<ComplaintModel>>(
          path,
          authPolicy: ApiAuthPolicy.authenticated,
          cancelToken: cancelToken,
          decoder: (json) => decodeJsonModelList(json, ComplaintModel.fromJson),
        );
        final fetched = response.data ?? const [];
        state = fetched;
        return fetched;
      },
    );
  }

  /// Submits a complaint to the backend via centralized [ApiClient] without
  /// auto-retrying non-idempotent POST requests.
  Future<ComplaintModel> submitComplaintRemote({
    required ComplaintModel draft,
    String? endpointPath,
    ApiCancelToken? cancelToken,
  }) async {
    final apiClient = ref.read(apiClientProvider);
    return executeApiContractCall<ComplaintModel>(
      apiClient: apiClient,
      endpointPath: endpointPath,
      call: (path) async {
        final response = await apiClient.post<ComplaintModel>(
          path,
          body: draft.toJson(),
          authPolicy: ApiAuthPolicy.authenticated,
          cancelToken: cancelToken,
          decoder: (json) => decodeJsonModelObject(json, ComplaintModel.fromJson),
        );
        final created = response.data!;
        state = [created, ...state];
        return created;
      },
    );
  }
}

final complaintRepositoryProvider =
    NotifierProvider<ComplaintRepositoryNotifier, List<ComplaintModel>>(
  ComplaintRepositoryNotifier.new,
);

