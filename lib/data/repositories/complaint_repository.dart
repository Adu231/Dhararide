import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../demo/demo_data.dart';
import '../models/complaint_model.dart';
import '../models/enums.dart';

/// Frontend-only local state repository for Complaints & Issue Reports.
/// Ready for future backend API integration (`POST /api/complaints`, `GET /api/complaints`).
class ComplaintRepositoryNotifier extends Notifier<List<ComplaintModel>> {
  int _seq = 102;

  @override
  List<ComplaintModel> build() {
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
}

final complaintRepositoryProvider =
    NotifierProvider<ComplaintRepositoryNotifier, List<ComplaintModel>>(
  ComplaintRepositoryNotifier.new,
);

