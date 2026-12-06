enum RideRatingStatus {
  pending,
  submitted,
}

class RideRatingModel {
  final String ratingId;
  final String rideId;
  final String customerId;
  final String driverId;
  final int ratingValue; // 1 to 5
  final String? reviewText;
  final String ratingCreatedAt;

  const RideRatingModel({
    required this.ratingId,
    required this.rideId,
    required this.customerId,
    required this.driverId,
    required this.ratingValue,
    this.reviewText,
    required this.ratingCreatedAt,
  });

  Map<String, dynamic> toJson() => {
        'ratingId': ratingId,
        'rideId': rideId,
        'customerId': customerId,
        'driverId': driverId,
        'ratingValue': ratingValue,
        'reviewText': reviewText,
        'ratingCreatedAt': ratingCreatedAt,
      };

  factory RideRatingModel.fromJson(Map<String, dynamic> json) {
    return RideRatingModel(
      ratingId: json['ratingId'] as String? ?? '',
      rideId: json['rideId'] as String? ?? '',
      customerId: json['customerId'] as String? ?? '',
      driverId: json['driverId'] as String? ?? '',
      ratingValue: (json['ratingValue'] as num?)?.toInt() ?? 5,
      reviewText: json['reviewText'] as String?,
      ratingCreatedAt: json['ratingCreatedAt'] as String? ?? '',
    );
  }

  static String labelForStars(int stars, {bool isMr = false}) {
    switch (stars) {
      case 1:
        return isMr ? 'खूपच खराब' : 'Very Poor';
      case 2:
        return isMr ? 'खराब' : 'Poor';
      case 3:
        return isMr ? 'ठीकठाक' : 'Average';
      case 4:
        return isMr ? 'चांगले' : 'Good';
      case 5:
        return isMr ? 'उत्कृष्ट' : 'Excellent';
      default:
        return isMr ? 'स्टार निवडा' : 'Tap a star to rate';
    }
  }
}

