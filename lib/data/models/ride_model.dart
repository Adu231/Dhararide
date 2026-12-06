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
  final String createdAt;
  final String? acceptedAt;
  final String? completedAt;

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
    this.createdAt = 'Just now',
    this.acceptedAt,
    this.completedAt,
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
    String? createdAt,
    String? acceptedAt,
    String? completedAt,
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
      createdAt: createdAt ?? this.createdAt,
      acceptedAt: acceptedAt ?? this.acceptedAt,
      completedAt: completedAt ?? this.completedAt,
    );
  }
}
