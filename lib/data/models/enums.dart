/// Normalizes flexible local/display/ISO timestamps into ISO-8601 UTC strings
/// for backend JSON serialization without altering UI display strings stored on models.
String normalizeIsoUtcTimestamp(
  String? raw, {
  bool fallbackToNow = false,
  DateTime? referenceNow,
}) {
  final trimmed = raw?.trim() ?? '';
  final ref = (referenceNow ?? DateTime.now()).toUtc();
  if (trimmed.isEmpty) {
    return fallbackToNow ? ref.toIso8601String() : '';
  }

  final parsed = DateTime.tryParse(trimmed);
  if (parsed != null) {
    return parsed.toUtc().toIso8601String();
  }

  final lower = trimmed.toLowerCase();
  if (lower == 'just now') {
    return ref.toIso8601String();
  }

  final relativeMatch = RegExp(
    r'^(today|yesterday),\s*(\d{1,2}):(\d{2})\s*(am|pm)$',
    caseSensitive: false,
  ).firstMatch(lower);
  if (relativeMatch != null) {
    final dayKeyword = relativeMatch.group(1)!;
    var hour = int.parse(relativeMatch.group(2)!);
    final minute = int.parse(relativeMatch.group(3)!);
    final period = relativeMatch.group(4)!;
    if (period == 'pm' && hour < 12) hour += 12;
    if (period == 'am' && hour == 12) hour = 0;

    final localNow = (referenceNow ?? DateTime.now()).toLocal();
    final baseDate = dayKeyword == 'yesterday'
        ? localNow.subtract(const Duration(days: 1))
        : localNow;
    final dt = DateTime(baseDate.year, baseDate.month, baseDate.day, hour, minute);
    return dt.toUtc().toIso8601String();
  }

  return trimmed;
}

String? normalizeNullableIsoUtcTimestamp(String? raw, {DateTime? referenceNow}) {
  final trimmed = raw?.trim();
  if (trimmed == null || trimmed.isEmpty) return null;
  final normalized = normalizeIsoUtcTimestamp(trimmed, referenceNow: referenceNow);
  return normalized.isEmpty ? null : normalized;
}

enum UserRole {
  customer,
  driver,
  admin;

  String get displayName {
    switch (this) {
      case UserRole.customer:
        return 'Customer';
      case UserRole.driver:
        return 'Auto Driver';
      case UserRole.admin:
        return 'Administrator';
    }
  }

  static UserRole fromJson(String? value) {
    switch (value?.trim()) {
      case 'driver':
        return UserRole.driver;
      case 'admin':
        return UserRole.admin;
      case 'customer':
      default:
        return UserRole.customer;
    }
  }
}

enum DriverVerificationStatus {
  pending,
  approved,
  rejected,
  suspended;

  String get label {
    switch (this) {
      case DriverVerificationStatus.pending:
        return 'Pending Verification';
      case DriverVerificationStatus.approved:
        return 'Approved';
      case DriverVerificationStatus.rejected:
        return 'Rejected';
      case DriverVerificationStatus.suspended:
        return 'Suspended';
    }
  }

  static DriverVerificationStatus fromJson(String? value) {
    switch (value?.trim()) {
      case 'approved':
        return DriverVerificationStatus.approved;
      case 'rejected':
        return DriverVerificationStatus.rejected;
      case 'suspended':
        return DriverVerificationStatus.suspended;
      case 'pending':
      default:
        return DriverVerificationStatus.pending;
    }
  }
}

enum DriverAvailability {
  online,
  offline;

  bool get isOnline => this == DriverAvailability.online;

  static DriverAvailability fromJson(String? value) {
    return value?.trim() == 'online'
        ? DriverAvailability.online
        : DriverAvailability.offline;
  }
}

enum RideStatus {
  searching,
  driverAccepted,
  driverArriving,
  driverArrived,
  rideStarted,
  rideCompleted,
  cancelled;

  String get label {
    switch (this) {
      case RideStatus.searching:
        return 'Searching Driver';
      case RideStatus.driverAccepted:
        return 'Driver Assigned';
      case RideStatus.driverArriving:
        return 'Driver Arriving';
      case RideStatus.driverArrived:
        return 'Driver Arrived';
      case RideStatus.rideStarted:
        return 'Ride Started';
      case RideStatus.rideCompleted:
        return 'Ride Completed';
      case RideStatus.cancelled:
        return 'Cancelled';
    }
  }

  static RideStatus fromJson(String? value) {
    switch (value?.trim()) {
      case 'driverAccepted':
      case 'driver_accepted':
        return RideStatus.driverAccepted;
      case 'driverArriving':
      case 'driver_arriving':
        return RideStatus.driverArriving;
      case 'driverArrived':
      case 'driver_arrived':
        return RideStatus.driverArrived;
      case 'rideStarted':
      case 'ride_started':
        return RideStatus.rideStarted;
      case 'rideCompleted':
      case 'ride_completed':
      case 'completed':
        return RideStatus.rideCompleted;
      case 'cancelled':
      case 'canceled':
        return RideStatus.cancelled;
      case 'searching':
      default:
        return RideStatus.searching;
    }
  }
}

enum PaymentMethod {
  cash,
  onlineUpi;

  String get label => this == PaymentMethod.cash ? 'Cash' : 'Online UPI';

  static PaymentMethod fromJson(String? value) {
    switch (value?.trim()) {
      case 'onlineUpi':
      case 'online_upi':
      case 'upi':
        return PaymentMethod.onlineUpi;
      case 'cash':
      default:
        return PaymentMethod.cash;
    }
  }
}

enum PaymentStatus {
  pending,
  markedPaid,
  confirmed;

  String get label {
    switch (this) {
      case PaymentStatus.pending:
        return 'Pending';
      case PaymentStatus.markedPaid:
        return 'Marked Paid';
      case PaymentStatus.confirmed:
        return 'Confirmed';
    }
  }

  static PaymentStatus fromJson(String? value) {
    switch (value?.trim()) {
      case 'markedPaid':
      case 'marked_paid':
        return PaymentStatus.markedPaid;
      case 'confirmed':
      case 'completed': // backward-compatible alias
        return PaymentStatus.confirmed;
      case 'pending':
      default:
        return PaymentStatus.pending;
    }
  }
}

enum ComplaintStatus {
  open,
  inReview,
  resolved,
  closed;

  String get label {
    switch (this) {
      case ComplaintStatus.open:
        return 'Open';
      case ComplaintStatus.inReview:
        return 'In Review';
      case ComplaintStatus.resolved:
        return 'Resolved';
      case ComplaintStatus.closed:
        return 'Closed';
    }
  }

  static ComplaintStatus fromJson(String? value) {
    switch (value?.trim()) {
      case 'inReview':
      case 'in_review':
      case 'inProgress': // backward-compatible Admin alias
      case 'in_progress':
        return ComplaintStatus.inReview;
      case 'resolved':
        return ComplaintStatus.resolved;
      case 'closed':
        return ComplaintStatus.closed;
      case 'open':
      default:
        return ComplaintStatus.open;
    }
  }
}

enum ReviewModerationStatus {
  visible,
  flagged,
  hidden;

  static ReviewModerationStatus? fromJson(String? value) {
    switch (value?.trim()) {
      case 'visible':
        return ReviewModerationStatus.visible;
      case 'flagged':
        return ReviewModerationStatus.flagged;
      case 'hidden':
        return ReviewModerationStatus.hidden;
      default:
        return null;
    }
  }
}

enum AppLanguage {
  english('en', 'English'),
  marathi('mr', 'मराठी');

  final String code;
  final String displayName;
  const AppLanguage(this.code, this.displayName);

  static AppLanguage fromCode(String code) {
    return AppLanguage.values.firstWhere(
      (lang) => lang.code == code,
      orElse: () => AppLanguage.english,
    );
  }
}

enum NotificationCategory {
  all,
  rides,
  alerts;

  String get label {
    switch (this) {
      case NotificationCategory.all:
        return 'All';
      case NotificationCategory.rides:
        return 'Rides';
      case NotificationCategory.alerts:
        return 'Alerts';
    }
  }

  String labelLocalized(bool isMr) {
    switch (this) {
      case NotificationCategory.all:
        return isMr ? 'सर्व' : 'All';
      case NotificationCategory.rides:
        return isMr ? 'राइड्स' : 'Rides';
      case NotificationCategory.alerts:
        return isMr ? 'सूचना' : 'Alerts';
    }
  }
}

enum NotificationType {
  newRideRequest,
  rideAccepted,
  driverArriving,
  driverArrived,
  rideStarted,
  rideCompleted,
  rideCancelled,
  systemAlert,
  announcement;

  NotificationCategory get category {
    switch (this) {
      case NotificationType.newRideRequest:
      case NotificationType.rideAccepted:
      case NotificationType.driverArriving:
      case NotificationType.driverArrived:
      case NotificationType.rideStarted:
      case NotificationType.rideCompleted:
      case NotificationType.rideCancelled:
        return NotificationCategory.rides;
      case NotificationType.systemAlert:
      case NotificationType.announcement:
        return NotificationCategory.alerts;
    }
  }

  bool get isRideEvent => category == NotificationCategory.rides;
}

/// Target audience role for Admin-composed push notifications.
enum NotificationTargetRole {
  allUsers,
  customers,
  drivers,
  specificUser;

  String get wireValue {
    switch (this) {
      case NotificationTargetRole.allUsers:
        return 'all_users';
      case NotificationTargetRole.customers:
        return 'customers';
      case NotificationTargetRole.drivers:
        return 'drivers';
      case NotificationTargetRole.specificUser:
        return 'specific_user';
    }
  }

  static NotificationTargetRole fromString(String? value) {
    switch (value?.toLowerCase().trim()) {
      case 'customers':
      case 'customer':
        return NotificationTargetRole.customers;
      case 'drivers':
      case 'driver':
        return NotificationTargetRole.drivers;
      case 'specific_user':
      case 'specificuser':
        return NotificationTargetRole.specificUser;
      case 'all_users':
      case 'allusers':
      case 'all':
      default:
        return NotificationTargetRole.allUsers;
    }
  }
}

/// Predefined Admin push notification categories.
enum PushNotificationKind {
  generalAnnouncement,
  rideBookingReminder,
  importantNotice,
  serviceUpdate,
  promotional,
  maintenanceAlert,
  custom;

  String get wireValue {
    switch (this) {
      case PushNotificationKind.generalAnnouncement:
        return 'general_announcement';
      case PushNotificationKind.rideBookingReminder:
        return 'ride_booking_reminder';
      case PushNotificationKind.importantNotice:
        return 'important_notice';
      case PushNotificationKind.serviceUpdate:
        return 'service_update';
      case PushNotificationKind.promotional:
        return 'promotional';
      case PushNotificationKind.maintenanceAlert:
        return 'maintenance_alert';
      case PushNotificationKind.custom:
        return 'custom';
    }
  }

  static PushNotificationKind fromString(String? value) {
    switch (value?.toLowerCase().trim()) {
      case 'ride_booking_reminder':
      case 'ridebookingreminder':
        return PushNotificationKind.rideBookingReminder;
      case 'important_notice':
      case 'importantnotice':
        return PushNotificationKind.importantNotice;
      case 'service_update':
      case 'serviceupdate':
        return PushNotificationKind.serviceUpdate;
      case 'promotional':
        return PushNotificationKind.promotional;
      case 'maintenance_alert':
      case 'maintenancealert':
        return PushNotificationKind.maintenanceAlert;
      case 'custom':
        return PushNotificationKind.custom;
      case 'general_announcement':
      case 'generalannouncement':
      default:
        return PushNotificationKind.generalAnnouncement;
    }
  }
}
