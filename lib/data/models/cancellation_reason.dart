import 'enums.dart';

class CancellationReasonOption {
  final String code;
  final String labelEn;
  final String labelMr;
  final bool isOther;

  const CancellationReasonOption({
    required this.code,
    required this.labelEn,
    required this.labelMr,
    this.isOther = false,
  });

  String getLabel(bool isMr) => isMr ? labelMr : labelEn;
}

class CancellationReasons {
  static const List<CancellationReasonOption> customerReasons = [
    CancellationReasonOption(
      code: 'driver_asked_more_money',
      labelEn: 'Driver asked for more money.',
      labelMr: 'चालकाने जास्त पैशांची मागणी केली.',
    ),
    CancellationReasonOption(
      code: 'driver_late',
      labelEn: 'Driver did not arrive on time.',
      labelMr: 'चालक वेळेवर पोहोचला नाही.',
    ),
    CancellationReasonOption(
      code: 'driver_not_answering',
      labelEn: 'Driver is not answering calls.',
      labelMr: 'चालक कॉल उचलत नाहीये.',
    ),
    CancellationReasonOption(
      code: 'driver_not_responding',
      labelEn: 'Driver accepted but did not respond.',
      labelMr: 'चालकाने राइड स्वीकारली पण प्रतिसाद दिला नाही.',
    ),
    CancellationReasonOption(
      code: 'found_another_vehicle',
      labelEn: 'Found another vehicle.',
      labelMr: 'दुसरे वाहन मिळाले.',
    ),
    CancellationReasonOption(
      code: 'travel_plan_changed',
      labelEn: 'Travel plan changed.',
      labelMr: 'प्रवासाचा बेत बदलला.',
    ),
    CancellationReasonOption(
      code: 'incorrect_location',
      labelEn: 'Incorrect pickup or drop location.',
      labelMr: 'पिकअप किंवा ड्रॉप ठिकाण चुकीचे आहे.',
    ),
    CancellationReasonOption(
      code: 'other',
      labelEn: 'Other reason.',
      labelMr: 'इतर कारण.',
      isOther: true,
    ),
  ];

  static const List<CancellationReasonOption> driverReasons = [
    CancellationReasonOption(
      code: 'customer_unavailable',
      labelEn: 'Customer is unavailable.',
      labelMr: 'ग्राहक उपलब्ध नाही.',
    ),
    CancellationReasonOption(
      code: 'customer_not_answering',
      labelEn: 'Customer is not answering calls.',
      labelMr: 'ग्राहक कॉल उचलत नाहीये.',
    ),
    CancellationReasonOption(
      code: 'unable_to_locate_pickup',
      labelEn: 'Unable to locate pickup location.',
      labelMr: 'पिकअप ठिकाण सापडत नाहीये.',
    ),
    CancellationReasonOption(
      code: 'longer_distance_requested',
      labelEn: 'Customer requested a longer distance.',
      labelMr: 'ग्राहकाने जास्त अंतराची विनंती केली.',
    ),
    CancellationReasonOption(
      code: 'fare_agreement_failed',
      labelEn: 'Fare agreement could not be reached.',
      labelMr: 'भाड्याबाबत एकमत झाले नाही.',
    ),
    CancellationReasonOption(
      code: 'vehicle_technical_problem',
      labelEn: 'Vehicle has a technical problem.',
      labelMr: 'वाहनात तांत्रिक बिघाड झाला आहे.',
    ),
    CancellationReasonOption(
      code: 'emergency_personal',
      labelEn: 'Emergency / Personal reason.',
      labelMr: 'आपत्कालीन / वैयक्तिक कारण.',
    ),
    CancellationReasonOption(
      code: 'other',
      labelEn: 'Other reason.',
      labelMr: 'इतर कारण.',
      isOther: true,
    ),
  ];

  static List<CancellationReasonOption> forRole(UserRole role) {
    if (role == UserRole.driver) {
      return driverReasons;
    }
    return customerReasons;
  }
}

