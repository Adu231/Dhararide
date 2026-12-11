import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/services/h3_service.dart';
import '../models/driver_model.dart';
import '../models/enums.dart';
import '../demo/demo_data.dart';

final h3ServiceProvider = Provider<H3Service>((ref) {
  return H3Service();
});

class DriverRepositoryNotifier extends Notifier<List<DriverModel>> {
  @override
  List<DriverModel> build() {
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
      name: name,
      phone: phone,
      autoNumber: autoNumber.isNotEmpty ? autoNumber : 'MH-25-AB-1234',
      upiId: upiId.isNotEmpty ? upiId : 'driver@upi',
      verificationStatus: DriverVerificationStatus.pending,
      documents: documents,
    );
    // Remove any previous pending registration for this user/phone to avoid duplicates
    state = [newDriver, ...state.where((d) => d.userId != userId && d.phone != phone)];
    return newDriver;
  }
}

final driverRepositoryProvider = NotifierProvider<DriverRepositoryNotifier, List<DriverModel>>(DriverRepositoryNotifier.new);

