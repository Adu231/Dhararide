class NotificationSettingsModel {
  final bool rideUpdates;
  final bool bookingAlerts;
  final bool notificationSounds;
  final bool vibration;
  final bool promotionalAlerts;
  final DateTime? updatedAt;

  const NotificationSettingsModel({
    this.rideUpdates = true,
    this.bookingAlerts = true,
    this.notificationSounds = true,
    this.vibration = true,
    this.promotionalAlerts = true,
    this.updatedAt,
  });

  NotificationSettingsModel copyWith({
    bool? rideUpdates,
    bool? bookingAlerts,
    bool? notificationSounds,
    bool? vibration,
    bool? promotionalAlerts,
    DateTime? updatedAt,
  }) {
    return NotificationSettingsModel(
      rideUpdates: rideUpdates ?? this.rideUpdates,
      bookingAlerts: bookingAlerts ?? this.bookingAlerts,
      notificationSounds: notificationSounds ?? this.notificationSounds,
      vibration: vibration ?? this.vibration,
      promotionalAlerts: promotionalAlerts ?? this.promotionalAlerts,
      updatedAt: updatedAt ?? this.updatedAt,
    );
  }

  Map<String, dynamic> toJson() => {
        'rideUpdates': rideUpdates,
        'bookingAlerts': bookingAlerts,
        'notificationSounds': notificationSounds,
        'vibration': vibration,
        'promotionalAlerts': promotionalAlerts,
        if (updatedAt != null) 'updatedAt': updatedAt!.toUtc().toIso8601String(),
      };

  factory NotificationSettingsModel.fromJson(Map<String, dynamic> json) {
    final rawUpdatedAt = json['updatedAt'] as String?;
    return NotificationSettingsModel(
      rideUpdates: json['rideUpdates'] as bool? ?? true,
      bookingAlerts: json['bookingAlerts'] as bool? ?? true,
      notificationSounds: json['notificationSounds'] as bool? ?? true,
      vibration: json['vibration'] as bool? ?? true,
      promotionalAlerts: json['promotionalAlerts'] as bool? ?? true,
      updatedAt:
          rawUpdatedAt != null ? DateTime.tryParse(rawUpdatedAt)?.toUtc() : null,
    );
  }
}
