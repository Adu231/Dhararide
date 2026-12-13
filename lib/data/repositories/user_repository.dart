import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/network/api_client.dart';
import '../../core/network/auth_token_refresher.dart';
import '../models/user_model.dart';
import '../models/enums.dart';
import '../demo/demo_data.dart';
import 'api_repository_support.dart';

class UserRepositoryNotifier extends Notifier<List<UserModel>> {
  @override
  List<UserModel> build() {
    final mode = ref.watch(repositoryDataSourceModeProvider);
    if (mode == RepositoryDataSourceMode.api) {
      return const [];
    }
    return [
      DemoData.demoCustomer,
      DemoData.demoCustomer2,
      DemoData.demoDriverUser,
      DemoData.demoDriverUser2,
      DemoData.demoAdmin,
    ];
  }

  bool get _isApiMode =>
      ref.read(repositoryDataSourceModeProvider) == RepositoryDataSourceMode.api;

  /// Fetches the authenticated user profile from the centralized [ApiClient]
  /// once the backend endpoint contract is supplied; fails explicitly otherwise.
  Future<UserModel> fetchCurrentUserRemote({
    String? endpointPath,
    ApiCancelToken? cancelToken,
  }) async {
    final apiClient = ref.read(apiClientProvider);
    return executeApiContractCall<UserModel>(
      apiClient: apiClient,
      endpointPath: endpointPath,
      call: (path) async {
        final response = await apiClient.get<UserModel>(
          path,
          authPolicy: ApiAuthPolicy.authenticated,
          cancelToken: cancelToken,
          decoder: (json) => decodeJsonModelObject(json, UserModel.fromJson),
        );
        final fetched = response.data!;
        state = [fetched, ...state.where((u) => u.id != fetched.id)];
        return fetched;
      },
    );
  }

  /// Updates display name on the backend when API mode & endpoint contract are ready.
  Future<UserModel> updateDisplayNameRemote({
    required String name,
    String? endpointPath,
    ApiCancelToken? cancelToken,
  }) async {
    final cleanName = name.trim();
    if (!_isApiMode && (endpointPath == null || endpointPath.trim().isEmpty)) {
      final first = state.isNotEmpty ? state.first : null;
      if (first != null && cleanName.isNotEmpty) {
        final updated = first.copyWith(name: cleanName);
        state = [updated, ...state.skip(1)];
        return updated;
      }
    }
    final apiClient = ref.read(apiClientProvider);
    return executeApiContractCall<UserModel>(
      apiClient: apiClient,
      endpointPath: endpointPath,
      call: (path) async {
        final response = await apiClient.patch<UserModel>(
          path,
          body: {'name': cleanName},
          authPolicy: ApiAuthPolicy.authenticated,
          cancelToken: cancelToken,
          decoder: (json) => decodeJsonModelObject(json, UserModel.fromJson),
        );
        final updated = response.data!;
        state = [updated, ...state.where((u) => u.id != updated.id)];
        return updated;
      },
    );
  }

  UserModel? login(String emailOrPhone, UserRole role) {
    final clean = emailOrPhone.trim();
    if (clean.isNotEmpty) {
      for (final u in state) {
        if ((u.phone == clean || u.email == clean) && u.role == role) {
          return u;
        }
      }
    }
    // Fallback: first user matching role
    try {
      return state.firstWhere((u) => u.role == role);
    } catch (_) {
      return null;
    }
  }

  /// Lookup an existing user strictly by mobile phone number without client-supplied role.
  UserModel? getUserByPhone(String phone) {
    final clean = phone.trim().replaceAll('+91', '').replaceAll(' ', '').replaceAll('-', '');
    if (clean.isEmpty) return null;
    for (final u in state) {
      final userPhone = u.phone.trim().replaceAll('+91', '').replaceAll(' ', '').replaceAll('-', '');
      if (userPhone == clean) {
        return u;
      }
    }
    return null;
  }

  /// Register a new customer with minimal required fields (Name + Language preference).
  UserModel registerCustomer({
    required String name,
    required String phone,
    AppLanguage language = AppLanguage.english,
  }) {
    final cleanPhone = phone.trim().replaceAll('+91', '').replaceAll(' ', '').replaceAll('-', '');
    final newUser = UserModel(
      id: 'usr_cust_${DateTime.now().millisecondsSinceEpoch}',
      name: name.trim().isNotEmpty ? name.trim() : 'Customer',
      phone: cleanPhone.isNotEmpty ? cleanPhone : '9800000000',
      role: UserRole.customer,
      language: language,
    );
    state = [newUser, ...state];
    return newUser;
  }

  UserModel register({
    required String name,
    required String phone,
    String? email,
    required UserRole role,
  }) {
    final newUser = UserModel(
      id: 'usr_${DateTime.now().millisecondsSinceEpoch}',
      name: name.isNotEmpty ? name : 'New User',
      phone: phone.isNotEmpty ? phone : '9800000000',
      email: email,
      role: role,
    );
    state = [newUser, ...state];
    return newUser;
  }

  void toggleSuspension(String userId) {
    state = state.map((u) {
      if (u.id == userId) {
        return u.copyWith(isSuspended: !u.isSuspended);
      }
      return u;
    }).toList();
  }

  /// Updates a customer's display name in local state without altering phone or role.
  void updateCustomerName(String userId, String trimmedName) {
    final cleanName = trimmedName.trim();
    if (cleanName.isEmpty) return;
    state = state.map((u) {
      if (u.id == userId && u.role == UserRole.customer) {
        return u.copyWith(name: cleanName);
      }
      return u;
    }).toList();
  }

  /// Updates a driver user's display name in local state without altering phone or role.
  void updateDriverUserName(String userId, String trimmedName) {
    final cleanName = trimmedName.trim();
    if (cleanName.isEmpty) return;
    state = state.map((u) {
      if (u.id == userId && u.role == UserRole.driver) {
        return u.copyWith(name: cleanName);
      }
      return u;
    }).toList();
  }
}

final userRepositoryProvider = NotifierProvider<UserRepositoryNotifier, List<UserModel>>(UserRepositoryNotifier.new);
