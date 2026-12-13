import 'enums.dart';
import 'location_model.dart';
import 'ride_rating_model.dart';

class RideModel {
  final String id;
  final String customerId;
  final String customerName;
  final String customerPhone;
  final String? driverId;
  final String? driverName;
  final String? driverPhone;
  final String? autoNumber;
  final double driverRating;
  final String? driverUpiId;
  final LocationPointModel pickup;
  final LocationPointModel destination;
  final double suggestedFare;
  final double? finalFare;
  final RideStatus status;
  final PaymentMethod paymentMethod;
  final PaymentStatus paymentStatus;
  final String? transactionId;
  final int passengerCount;
  final String? cancelReason;
  final String? cancelledByUserId;
  final UserRole? cancelledByRole;
  final String? cancelledByName;
  final String? cancelledByPhone;
  final String? cancellationReasonCode;
  final String? cancellationReason;
  final String? cancellationNote;
  final String? cancelledAt;
  final RideStatus? previousStatusBeforeCancel;
  final String? ratingId;
  final int? ratingGiven;
  final String? ratingComment;
  final String? ratingCreatedAt;
  final bool ratingPromptDismissed;
  final ReviewModerationStatus? reviewModerationStatus;
  final String? reviewModerationNote;
  final String? reviewModeratedAt;
  final String? reviewModeratedBy;
  final String createdAt;
  final String? acceptedAt;
  final String? completedAt;
  final String? arrivalVerificationCode;
  final String? arrivalCodeExpiresAt;
  final bool arrivalCodeVerified;

  const RideModel({
    required this.id,
    required this.customerId,
    required this.customerName,
    required this.customerPhone,
    this.driverId,
    this.driverName,
    this.driverPhone,
    this.autoNumber,
    this.driverRating = 4.8,
    this.driverUpiId,
    required this.pickup,
    required this.destination,
    this.suggestedFare = 20.0,
    this.finalFare = 20.0,
    this.status = RideStatus.searching,
    this.paymentMethod = PaymentMethod.cash,
    this.paymentStatus = PaymentStatus.pending,
    this.transactionId,
    this.passengerCount = 1,
    this.cancelReason,
    this.cancelledByUserId,
    this.cancelledByRole,
    this.cancelledByName,
    this.cancelledByPhone,
    this.cancellationReasonCode,
    this.cancellationReason,
    this.cancellationNote,
    this.cancelledAt,
    this.previousStatusBeforeCancel,
    this.ratingId,
    this.ratingGiven,
    this.ratingComment,
    this.ratingCreatedAt,
    this.ratingPromptDismissed = false,
    this.reviewModerationStatus,
    this.reviewModerationNote,
    this.reviewModeratedAt,
    this.reviewModeratedBy,
    this.createdAt = 'Just now',
    this.acceptedAt,
    this.completedAt,
    this.arrivalVerificationCode,
    this.arrivalCodeExpiresAt,
    this.arrivalCodeVerified = false,
  });

  RideRatingStatus get ratingStatus =>
      ratingGiven != null ? RideRatingStatus.submitted : RideRatingStatus.pending;

  RideModel copyWith({
    String? id,
    String? customerId,
    String? customerName,
    String? customerPhone,
    String? driverId,
    String? driverName,
    String? driverPhone,
    String? autoNumber,
    double? driverRating,
    String? driverUpiId,
    LocationPointModel? pickup,
    LocationPointModel? destination,
    double? suggestedFare,
    double? finalFare,
    RideStatus? status,
    PaymentMethod? paymentMethod,
    PaymentStatus? paymentStatus,
    String? transactionId,
    int? passengerCount,
    String? cancelReason,
    String? cancelledByUserId,
    UserRole? cancelledByRole,
    String? cancelledByName,
    String? cancelledByPhone,
    String? cancellationReasonCode,
    String? cancellationReason,
    String? cancellationNote,
    String? cancelledAt,
    RideStatus? previousStatusBeforeCancel,
    String? ratingId,
    int? ratingGiven,
    String? ratingComment,
    String? ratingCreatedAt,
    bool? ratingPromptDismissed,
    ReviewModerationStatus? reviewModerationStatus,
    String? reviewModerationNote,
    String? reviewModeratedAt,
    String? reviewModeratedBy,
    String? createdAt,
    String? acceptedAt,
    String? completedAt,
    String? arrivalVerificationCode,
    String? arrivalCodeExpiresAt,
    bool? arrivalCodeVerified,
  }) {
    return RideModel(
      id: id ?? this.id,
      customerId: customerId ?? this.customerId,
      customerName: customerName ?? this.customerName,
      customerPhone: customerPhone ?? this.customerPhone,
      driverId: driverId ?? this.driverId,
      driverName: driverName ?? this.driverName,
      driverPhone: driverPhone ?? this.driverPhone,
      autoNumber: autoNumber ?? this.autoNumber,
      driverRating: driverRating ?? this.driverRating,
      driverUpiId: driverUpiId ?? this.driverUpiId,
      pickup: pickup ?? this.pickup,
      destination: destination ?? this.destination,
      suggestedFare: suggestedFare ?? this.suggestedFare,
      finalFare: finalFare ?? this.finalFare,
      status: status ?? this.status,
      paymentMethod: paymentMethod ?? this.paymentMethod,
      paymentStatus: paymentStatus ?? this.paymentStatus,
      transactionId: transactionId ?? this.transactionId,
      passengerCount: passengerCount ?? this.passengerCount,
      cancelReason: cancelReason ?? this.cancelReason,
      cancelledByUserId: cancelledByUserId ?? this.cancelledByUserId,
      cancelledByRole: cancelledByRole ?? this.cancelledByRole,
      cancelledByName: cancelledByName ?? this.cancelledByName,
      cancelledByPhone: cancelledByPhone ?? this.cancelledByPhone,
      cancellationReasonCode:
          cancellationReasonCode ?? this.cancellationReasonCode,
      cancellationReason: cancellationReason ?? this.cancellationReason,
      cancellationNote: cancellationNote ?? this.cancellationNote,
      cancelledAt: cancelledAt ?? this.cancelledAt,
      previousStatusBeforeCancel:
          previousStatusBeforeCancel ?? this.previousStatusBeforeCancel,
      ratingId: ratingId ?? this.ratingId,
      ratingGiven: ratingGiven ?? this.ratingGiven,
      ratingComment: ratingComment ?? this.ratingComment,
      ratingCreatedAt: ratingCreatedAt ?? this.ratingCreatedAt,
      ratingPromptDismissed:
          ratingPromptDismissed ?? this.ratingPromptDismissed,
      reviewModerationStatus:
          reviewModerationStatus ?? this.reviewModerationStatus,
      reviewModerationNote: reviewModerationNote ?? this.reviewModerationNote,
      reviewModeratedAt: reviewModeratedAt ?? this.reviewModeratedAt,
      reviewModeratedBy: reviewModeratedBy ?? this.reviewModeratedBy,
      createdAt: createdAt ?? this.createdAt,
      acceptedAt: acceptedAt ?? this.acceptedAt,
      completedAt: completedAt ?? this.completedAt,
      arrivalVerificationCode:
          arrivalVerificationCode ?? this.arrivalVerificationCode,
      arrivalCodeExpiresAt: arrivalCodeExpiresAt ?? this.arrivalCodeExpiresAt,
      arrivalCodeVerified: arrivalCodeVerified ?? this.arrivalCodeVerified,
    );
  }

  Map<String, dynamic> toJson() {
    final normCancelledAt = normalizeNullableIsoUtcTimestamp(cancelledAt);
    final normRatingCreatedAt =
        normalizeNullableIsoUtcTimestamp(ratingCreatedAt);
    final normModeratedAt =
        normalizeNullableIsoUtcTimestamp(reviewModeratedAt);
    final normAcceptedAt = normalizeNullableIsoUtcTimestamp(acceptedAt);
    final normCompletedAt = normalizeNullableIsoUtcTimestamp(completedAt);

    return {
      'id': id,
      'customerId': customerId,
      'customerName': customerName,
      'customerPhone': customerPhone,
      if (driverId != null) 'driverId': driverId,
      if (driverName != null) 'driverName': driverName,
      if (driverPhone != null) 'driverPhone': driverPhone,
      if (autoNumber != null) 'autoNumber': autoNumber,
      'driverRating': driverRating,
      if (driverUpiId != null) 'driverUpiId': driverUpiId,
      'pickup': pickup.toJson(),
      'destination': destination.toJson(),
      'suggestedFare': suggestedFare,
      if (finalFare != null) 'finalFare': finalFare,
      'status': status.name,
      'paymentMethod': paymentMethod.name,
      'paymentStatus': paymentStatus.name,
      if (transactionId != null) 'transactionId': transactionId,
      'passengerCount': passengerCount,
      if (cancelReason != null) 'cancelReason': cancelReason,
      if (cancelledByUserId != null) 'cancelledByUserId': cancelledByUserId,
      if (cancelledByRole != null) 'cancelledByRole': cancelledByRole!.name,
      if (cancelledByName != null) 'cancelledByName': cancelledByName,
      if (cancelledByPhone != null) 'cancelledByPhone': cancelledByPhone,
      if (cancellationReasonCode != null)
        'cancellationReasonCode': cancellationReasonCode,
      if (cancellationReason != null) 'cancellationReason': cancellationReason,
      if (cancellationNote != null) 'cancellationNote': cancellationNote,
      'cancelledAt': ?normCancelledAt,
      if (previousStatusBeforeCancel != null)
        'previousStatusBeforeCancel': previousStatusBeforeCancel!.name,
      if (ratingId != null) 'ratingId': ratingId,
      if (ratingGiven != null) 'ratingGiven': ratingGiven,
      if (ratingComment != null) 'ratingComment': ratingComment,
      'ratingCreatedAt': ?normRatingCreatedAt,
      'ratingPromptDismissed': ratingPromptDismissed,
      if (reviewModerationStatus != null)
        'reviewModerationStatus': reviewModerationStatus!.name,
      if (reviewModerationNote != null)
        'reviewModerationNote': reviewModerationNote,
      'reviewModeratedAt': ?normModeratedAt,
      if (reviewModeratedBy != null) 'reviewModeratedBy': reviewModeratedBy,
      'createdAt': normalizeIsoUtcTimestamp(createdAt, fallbackToNow: true),
      'acceptedAt': ?normAcceptedAt,
      'completedAt': ?normCompletedAt,
      if (arrivalVerificationCode != null)
        'arrivalVerificationCode': arrivalVerificationCode,
      if (arrivalCodeExpiresAt != null)
        'arrivalCodeExpiresAt':
            normalizeNullableIsoUtcTimestamp(arrivalCodeExpiresAt),
      if (arrivalCodeVerified) 'arrivalCodeVerified': true,
    };
  }

  factory RideModel.fromJson(Map<String, dynamic> json) {
    LocationPointModel parseLocation(dynamic raw) {
      if (raw is Map<String, dynamic>) {
        return LocationPointModel.fromJson(raw);
      }
      if (raw is Map) {
        return LocationPointModel.fromJson(Map<String, dynamic>.from(raw));
      }
      return const LocationPointModel(address: '', placeName: '');
    }

    final rawCancelledRole = json['cancelledByRole'] as String?;
    final rawPrevStatus = json['previousStatusBeforeCancel'] as String?;

    return RideModel(
      id: (json['id'] as String?) ?? '',
      customerId: (json['customerId'] as String?) ?? '',
      customerName: (json['customerName'] as String?) ?? '',
      customerPhone: (json['customerPhone'] as String?) ?? '',
      driverId: json['driverId'] as String?,
      driverName: json['driverName'] as String?,
      driverPhone: json['driverPhone'] as String?,
      autoNumber: json['autoNumber'] as String?,
      driverRating: (json['driverRating'] as num?)?.toDouble() ?? 4.8,
      driverUpiId: json['driverUpiId'] as String?,
      pickup: parseLocation(json['pickup']),
      destination: parseLocation(json['destination']),
      suggestedFare: (json['suggestedFare'] as num?)?.toDouble() ?? 20.0,
      finalFare: (json['finalFare'] as num?)?.toDouble(),
      status: RideStatus.fromJson(json['status'] as String?),
      paymentMethod: PaymentMethod.fromJson(json['paymentMethod'] as String?),
      paymentStatus: PaymentStatus.fromJson(json['paymentStatus'] as String?),
      transactionId: json['transactionId'] as String?,
      passengerCount: (json['passengerCount'] as num?)?.toInt() ?? 1,
      cancelReason: json['cancelReason'] as String?,
      cancelledByUserId: json['cancelledByUserId'] as String?,
      cancelledByRole: rawCancelledRole != null
          ? UserRole.fromJson(rawCancelledRole)
          : null,
      cancelledByName: json['cancelledByName'] as String?,
      cancelledByPhone: json['cancelledByPhone'] as String?,
      cancellationReasonCode: json['cancellationReasonCode'] as String?,
      cancellationReason: json['cancellationReason'] as String?,
      cancellationNote: json['cancellationNote'] as String?,
      cancelledAt:
          normalizeNullableIsoUtcTimestamp(json['cancelledAt'] as String?),
      previousStatusBeforeCancel:
          rawPrevStatus != null ? RideStatus.fromJson(rawPrevStatus) : null,
      ratingId: json['ratingId'] as String?,
      ratingGiven: (json['ratingGiven'] as num?)?.toInt(),
      ratingComment: json['ratingComment'] as String?,
      ratingCreatedAt: normalizeNullableIsoUtcTimestamp(
        json['ratingCreatedAt'] as String?,
      ),
      ratingPromptDismissed: json['ratingPromptDismissed'] as bool? ?? false,
      reviewModerationStatus: ReviewModerationStatus.fromJson(
        json['reviewModerationStatus'] as String?,
      ),
      reviewModerationNote: json['reviewModerationNote'] as String?,
      reviewModeratedAt: normalizeNullableIsoUtcTimestamp(
        json['reviewModeratedAt'] as String?,
      ),
      reviewModeratedBy: json['reviewModeratedBy'] as String?,
      createdAt: normalizeIsoUtcTimestamp(json['createdAt'] as String?),
      acceptedAt:
          normalizeNullableIsoUtcTimestamp(json['acceptedAt'] as String?),
      completedAt:
          normalizeNullableIsoUtcTimestamp(json['completedAt'] as String?),
      arrivalVerificationCode: json['arrivalVerificationCode'] as String?,
      arrivalCodeExpiresAt: normalizeNullableIsoUtcTimestamp(
        json['arrivalCodeExpiresAt'] as String?,
      ),
      arrivalCodeVerified: json['arrivalCodeVerified'] as bool? ?? false,
    );
  }
}
