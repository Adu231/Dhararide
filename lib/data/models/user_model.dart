import 'enums.dart';

class UserModel {
  final String id;
  final String name;
  final String phone;
  final String? email;
  final UserRole role;
  final AppLanguage language;
  final String? profileImage;
  final bool isSuspended;
  final int totalRides;
  final String createdAt;

  const UserModel({
    required this.id,
    required this.name,
    required this.phone,
    this.email,
    required this.role,
    this.language = AppLanguage.english,
    this.profileImage,
    this.isSuspended = false,
    this.totalRides = 0,
    this.createdAt = '2026-09-25',
  });

  UserModel copyWith({
    String? id,
    String? name,
    String? phone,
    String? email,
    UserRole? role,
    AppLanguage? language,
    String? profileImage,
    bool? isSuspended,
    int? totalRides,
    String? createdAt,
  }) {
    return UserModel(
      id: id ?? this.id,
      name: name ?? this.name,
      phone: phone ?? this.phone,
      email: email ?? this.email,
      role: role ?? this.role,
      language: language ?? this.language,
      profileImage: profileImage ?? this.profileImage,
      isSuspended: isSuspended ?? this.isSuspended,
      totalRides: totalRides ?? this.totalRides,
      createdAt: createdAt ?? this.createdAt,
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'name': name,
        'phone': phone,
        if (email != null) 'email': email,
        'role': role.name,
        'language': language.code,
        if (profileImage != null) 'profileImage': profileImage,
        'isSuspended': isSuspended,
        'totalRides': totalRides,
        'createdAt': normalizeIsoUtcTimestamp(createdAt, fallbackToNow: true),
      };

  factory UserModel.fromJson(Map<String, dynamic> json) => UserModel(
        id: (json['id'] as String?) ?? '',
        name: (json['name'] as String?) ?? '',
        phone: (json['phone'] as String?) ?? '',
        email: json['email'] as String?,
        role: UserRole.fromJson(json['role'] as String?),
        language: AppLanguage.fromCode(json['language'] as String? ?? 'en'),
        profileImage: json['profileImage'] as String?,
        isSuspended: json['isSuspended'] as bool? ?? false,
        totalRides: (json['totalRides'] as num?)?.toInt() ?? 0,
        createdAt: normalizeIsoUtcTimestamp(json['createdAt'] as String?),
      );
}
