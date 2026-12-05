import 'enums.dart';

class NotificationModel {
  final String id;
  final String titleEn;
  final String titleMr;
  final String bodyEn;
  final String bodyMr;
  final String timestamp;
  final bool isRead;
  final NotificationType type;
  final NotificationCategory category;
  final String? rideId;
  final String? pickupAddress;
  final String? destinationAddress;
  final String? driverName;
  final String? driverPhone;
  final String? autoNumber;
  final double? fare;
  final String? actionLabelEn;
  final String? actionLabelMr;
  // Rich visual metadata matching DharRide notification designs
  final String? distance; // e.g., '0.5 km away' or '14 km'
  final String? eta; // e.g., 'ETA: 2 min'
  final String? cancelReason; // e.g., 'Driver unavailable'
  final String? cancelReasonMr; // e.g., 'चालक अनुपलब्ध'
  final String? pickupDistance; // e.g., '2.3 km'
  final String? dropDistance; // e.g., '6.8 km'
  final String? statusBadgeEn; // e.g., 'Accepted' or 'Done'
  final String? statusBadgeMr; // e.g., 'स्वीकारले' or 'पूर्ण'
  // Role-based push notification compatibility fields
  final NotificationTargetRole? targetRole;
  final String? targetUserId;
  final String? deepLink;
  final PushNotificationKind? pushKind;
  final DateTime? createdAt;

  const NotificationModel({
    required this.id,
    required this.titleEn,
    required this.titleMr,
    required this.bodyEn,
    required this.bodyMr,
    this.timestamp = 'Just now',
    this.isRead = false,
    this.type = NotificationType.systemAlert,
    NotificationCategory? category,
    this.rideId,
    this.pickupAddress,
    this.destinationAddress,
    this.driverName,
    this.driverPhone,
    this.autoNumber,
    this.fare,
    this.actionLabelEn,
    this.actionLabelMr,
    this.distance,
    this.eta,
    this.cancelReason,
    this.cancelReasonMr,
    this.pickupDistance,
    this.dropDistance,
    this.statusBadgeEn,
    this.statusBadgeMr,
    this.targetRole,
    this.targetUserId,
    this.deepLink,
    this.pushKind,
    this.createdAt,
  }) : category = category ??
            (type == NotificationType.systemAlert || type == NotificationType.announcement
                ? NotificationCategory.alerts
                : NotificationCategory.rides);

  String getTitle(bool isMr) => isMr ? titleMr : titleEn;
  String getBody(bool isMr) => isMr ? bodyMr : bodyEn;
  String? getActionLabel(bool isMr) => isMr ? actionLabelMr : actionLabelEn;

  String getCancelReason(bool isMr) {
    if (isMr) {
      return cancelReasonMr ?? cancelReason ?? 'चालक अनुपलब्ध';
    }
    return cancelReason ?? 'Driver unavailable';
  }

  String getDistanceText(bool isMr) {
    if (distance != null && distance!.isNotEmpty) return distance!;
    if (type == NotificationType.rideCompleted) return '14 km';
    if (type == NotificationType.driverArriving) return isMr ? '०.५ किमी अंतरावर' : '0.5 km away';
    return isMr ? '२.३ किमी' : '2.3 km';
  }

  String getEtaText(bool isMr) {
    if (eta != null && eta!.isNotEmpty) return eta!;
    return isMr ? 'अंदाजित वेळ: २ मिनिटे' : 'ETA: 2 min';
  }

  String getStatusBadge(bool isMr) {
    if (isMr) {
      return statusBadgeMr ?? (type == NotificationType.rideCompleted ? 'पूर्ण' : 'स्वीकारले');
    }
    return statusBadgeEn ?? (type == NotificationType.rideCompleted ? 'Done' : 'Accepted');
  }

  NotificationModel copyWith({
    String? id,
    String? titleEn,
    String? titleMr,
    String? bodyEn,
    String? bodyMr,
    String? timestamp,
    bool? isRead,
    NotificationType? type,
    NotificationCategory? category,
    String? rideId,
    String? pickupAddress,
    String? destinationAddress,
    String? driverName,
    String? driverPhone,
    String? autoNumber,
    double? fare,
    String? actionLabelEn,
    String? actionLabelMr,
    String? distance,
    String? eta,
    String? cancelReason,
    String? cancelReasonMr,
    String? pickupDistance,
    String? dropDistance,
    String? statusBadgeEn,
    String? statusBadgeMr,
    NotificationTargetRole? targetRole,
    String? targetUserId,
    String? deepLink,
    PushNotificationKind? pushKind,
    DateTime? createdAt,
  }) {
    return NotificationModel(
      id: id ?? this.id,
      titleEn: titleEn ?? this.titleEn,
      titleMr: titleMr ?? this.titleMr,
      bodyEn: bodyEn ?? this.bodyEn,
      bodyMr: bodyMr ?? this.bodyMr,
      timestamp: timestamp ?? this.timestamp,
      isRead: isRead ?? this.isRead,
      type: type ?? this.type,
      category: category ?? this.category,
      rideId: rideId ?? this.rideId,
      pickupAddress: pickupAddress ?? this.pickupAddress,
      destinationAddress: destinationAddress ?? this.destinationAddress,
      driverName: driverName ?? this.driverName,
      driverPhone: driverPhone ?? this.driverPhone,
      autoNumber: autoNumber ?? this.autoNumber,
      fare: fare ?? this.fare,
      actionLabelEn: actionLabelEn ?? this.actionLabelEn,
      actionLabelMr: actionLabelMr ?? this.actionLabelMr,
      distance: distance ?? this.distance,
      eta: eta ?? this.eta,
      cancelReason: cancelReason ?? this.cancelReason,
      cancelReasonMr: cancelReasonMr ?? this.cancelReasonMr,
      pickupDistance: pickupDistance ?? this.pickupDistance,
      dropDistance: dropDistance ?? this.dropDistance,
      statusBadgeEn: statusBadgeEn ?? this.statusBadgeEn,
      statusBadgeMr: statusBadgeMr ?? this.statusBadgeMr,
      targetRole: targetRole ?? this.targetRole,
      targetUserId: targetUserId ?? this.targetUserId,
      deepLink: deepLink ?? this.deepLink,
      pushKind: pushKind ?? this.pushKind,
      createdAt: createdAt ?? this.createdAt,
    );
  }

  /// Parses an Admin-composed / future FCM payload into a [NotificationModel].
  factory NotificationModel.fromPushPayload(Map<String, dynamic> json) {
    final kind = PushNotificationKind.fromString(
      json['notificationType'] as String? ?? json['pushKind'] as String?,
    );
    final role = NotificationTargetRole.fromString(
      json['targetAudience'] as String? ?? json['targetRole'] as String?,
    );
    final rawCreatedAt = json['createdAt'] as String?;
    final parsedDate =
        rawCreatedAt != null ? DateTime.tryParse(rawCreatedAt) : null;
    final title = (json['title'] as String?)?.trim() ?? 'DharRide';
    final message = (json['message'] as String?)?.trim() ?? '';

    return NotificationModel(
      id: (json['id'] as String?) ?? 'push_${DateTime.now().millisecondsSinceEpoch}',
      titleEn: (json['titleEn'] as String?) ?? title,
      titleMr: (json['titleMr'] as String?) ?? title,
      bodyEn: (json['bodyEn'] as String?) ?? message,
      bodyMr: (json['bodyMr'] as String?) ?? message,
      timestamp: (json['timestamp'] as String?) ?? 'Just now',
      isRead: json['isRead'] as bool? ?? false,
      type: NotificationType.announcement,
      category: NotificationCategory.alerts,
      rideId: json['rideId'] as String?,
      targetRole: role,
      targetUserId: json['targetUserId'] as String?,
      deepLink: (json['deepLink'] as String?)?.trim(),
      pushKind: kind,
      createdAt: parsedDate,
    );
  }

  Map<String, dynamic> toPushJson() {
    return {
      'id': id,
      'title': titleEn,
      'message': bodyEn,
      'notificationType': pushKind?.name ?? 'general_announcement',
      'targetAudience': targetRole?.name ?? 'allUsers',
      if (targetUserId != null) 'targetUserId': targetUserId,
      if (deepLink != null) 'deepLink': deepLink,
      'createdAt': (createdAt ?? DateTime.now()).toIso8601String(),
      'isRead': isRead,
    };
  }

  /// Checks whether this notification is targeted at the active user role/ID.
  bool isTargetedForUser({required UserRole role, String? userId}) {
    final target = targetRole ?? NotificationTargetRole.allUsers;
    switch (target) {
      case NotificationTargetRole.allUsers:
        return true;
      case NotificationTargetRole.customers:
        return role == UserRole.customer;
      case NotificationTargetRole.drivers:
        return role == UserRole.driver;
      case NotificationTargetRole.specificUser:
        return userId != null && userId.isNotEmpty && targetUserId == userId;
    }
  }

  /// Resolves the destination app route for this notification.
  String resolveNavigationRoute(UserRole currentRole) {
    if (deepLink != null && deepLink!.isNotEmpty) {
      return deepLink!;
    }
    if (pushKind == PushNotificationKind.rideBookingReminder) {
      return currentRole == UserRole.driver ? '/driver/home' : '/customer/home';
    }
    if (type.isRideEvent || rideId != null) {
      return '/ride-detail';
    }
    return currentRole == UserRole.driver
        ? '/driver/notifications'
        : '/customer/notifications';
  }
}
