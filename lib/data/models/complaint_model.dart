import 'enums.dart';

class ComplaintModel {
  final String id;
  final String userId;
  final String userName;
  final UserRole userRole;
  final String? rideId;
  final String category;
  final String description;
  final ComplaintStatus status;
  final String? adminNotes;
  final String createdAt;

  const ComplaintModel({
    required this.id,
    required this.userId,
    required this.userName,
    required this.userRole,
    this.rideId,
    required this.category,
    required this.description,
    this.status = ComplaintStatus.open,
    this.adminNotes,
    this.createdAt = '2026-09-25',
  });

  ComplaintModel copyWith({
    String? id,
    String? userId,
    String? userName,
    UserRole? userRole,
    String? rideId,
    String? category,
    String? description,
    ComplaintStatus? status,
    String? adminNotes,
    String? createdAt,
  }) {
    return ComplaintModel(
      id: id ?? this.id,
      userId: userId ?? this.userId,
      userName: userName ?? this.userName,
      userRole: userRole ?? this.userRole,
      rideId: rideId ?? this.rideId,
      category: category ?? this.category,
      description: description ?? this.description,
      status: status ?? this.status,
      adminNotes: adminNotes ?? this.adminNotes,
      createdAt: createdAt ?? this.createdAt,
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'userId': userId,
        'userName': userName,
        'userRole': userRole.name,
        if (rideId != null) 'rideId': rideId,
        'category': category,
        'description': description,
        'status': status.name,
        if (adminNotes != null) 'adminNotes': adminNotes,
        'createdAt': normalizeIsoUtcTimestamp(createdAt, fallbackToNow: true),
      };

  factory ComplaintModel.fromJson(Map<String, dynamic> json) {
    return ComplaintModel(
      id: (json['id'] as String?) ?? '',
      userId: (json['userId'] as String?) ?? '',
      userName: (json['userName'] as String?) ?? '',
      userRole: UserRole.fromJson(json['userRole'] as String?),
      rideId: json['rideId'] as String?,
      category: (json['category'] as String?) ?? '',
      description: (json['description'] as String?) ?? '',
      status: ComplaintStatus.fromJson(json['status'] as String?),
      adminNotes: json['adminNotes'] as String?,
      createdAt: normalizeIsoUtcTimestamp(json['createdAt'] as String?),
    );
  }
}
