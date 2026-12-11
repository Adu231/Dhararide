import 'dart:typed_data';
import 'enums.dart';

enum DocumentType {
  aadhaarFront,
  aadhaarBack,
  drivingLicenceFront,
  drivingLicenceBack,
  rcBook,
  driverProfilePhoto;

  static DocumentType fromJson(String? value) {
    switch (value?.trim()) {
      case 'aadhaarFront':
        return DocumentType.aadhaarFront;
      case 'aadhaarBack':
        return DocumentType.aadhaarBack;
      case 'drivingLicenceFront':
        return DocumentType.drivingLicenceFront;
      case 'drivingLicenceBack':
        return DocumentType.drivingLicenceBack;
      case 'rcBook':
        return DocumentType.rcBook;
      case 'driverProfilePhoto':
      case 'driverPhoto': // consistent storage slot key alias
        return DocumentType.driverProfilePhoto;
      default:
        return DocumentType.aadhaarFront;
    }
  }
}

extension DocumentTypeExtension on DocumentType {
  String get titleEn {
    switch (this) {
      case DocumentType.aadhaarFront:
        return 'Aadhaar Card – Front Side';
      case DocumentType.aadhaarBack:
        return 'Aadhaar Card – Back Side';
      case DocumentType.drivingLicenceFront:
        return 'Driving Licence – Front Side';
      case DocumentType.drivingLicenceBack:
        return 'Driving Licence – Back Side';
      case DocumentType.rcBook:
        return 'Vehicle RC Book';
      case DocumentType.driverProfilePhoto:
        return 'Driver Profile Photo';
    }
  }

  String get titleMr {
    switch (this) {
      case DocumentType.aadhaarFront:
        return 'आधार कार्ड – पुढील बाजू';
      case DocumentType.aadhaarBack:
        return 'आधार कार्ड – मागील बाजू';
      case DocumentType.drivingLicenceFront:
        return 'ड्रायव्हिंग लायसन्स – पुढील बाजू';
      case DocumentType.drivingLicenceBack:
        return 'ड्रायव्हिंग लायसन्स – मागील बाजू';
      case DocumentType.rcBook:
        return 'वाहन आरसी बुक (RC Book)';
      case DocumentType.driverProfilePhoto:
        return 'चालकाचा प्रोफाइल फोटो';
    }
  }

  String get subtitleEn {
    switch (this) {
      case DocumentType.aadhaarFront:
        return 'Clear photo showing Name, Photo & DOB (Masked Aadhaar accepted)';
      case DocumentType.aadhaarBack:
        return 'Clear photo showing Address & QR code';
      case DocumentType.drivingLicenceFront:
        return 'Valid commercial or auto licence';
      case DocumentType.drivingLicenceBack:
        return 'Authorisation class & expiry details';
      case DocumentType.rcBook:
        return 'Registration certificate of Dharashiv auto-rickshaw';
      case DocumentType.driverProfilePhoto:
        return 'Front-facing portrait without cap or sunglasses';
    }
  }

  String get subtitleMr {
    switch (this) {
      case DocumentType.aadhaarFront:
        return 'नाव, फोटो व जन्मतारीख स्पष्ट दिसणारा फोटो (मास्क केलेले आधार चालेल)';
      case DocumentType.aadhaarBack:
        return 'पत्ता व क्यूआर कोड स्पष्ट दिसणारा फोटो';
      case DocumentType.drivingLicenceFront:
        return 'वैध व्यावसायिक किंवा वाहतूक ऑटो लायसन्स';
      case DocumentType.drivingLicenceBack:
        return 'वाहन वर्ग व मुदत तपशील';
      case DocumentType.rcBook:
        return 'धाराशिव ऑटो-रिक्षा नोंदणी प्रमाणपत्र';
      case DocumentType.driverProfilePhoto:
        return 'समोरून काढलेला स्पष्ट सेल्फी / फोटो (विना टोपी/चष्मा)';
    }
  }
}

class DriverDocumentItem {
  final DocumentType type;
  final String fileName;
  final int fileSizeBytes;
  final String? localPath;
  final Uint8List? bytes;
  final DateTime uploadedAt;
  final bool isMasked;
  final String secureStorageKey;
  final String? mimeType;
  final String? signedPreviewUrl;

  const DriverDocumentItem({
    required this.type,
    required this.fileName,
    required this.fileSizeBytes,
    this.localPath,
    this.bytes,
    required this.uploadedAt,
    this.isMasked = false,
    required this.secureStorageKey,
    this.mimeType,
    this.signedPreviewUrl,
  });

  String get formattedSize {
    if (fileSizeBytes < 1024) return '$fileSizeBytes B';
    if (fileSizeBytes < 1024 * 1024) return '${(fileSizeBytes / 1024).toStringAsFixed(1)} KB';
    return '${(fileSizeBytes / (1024 * 1024)).toStringAsFixed(2)} MB';
  }

  Map<String, dynamic> toJson() => {
        'type': type.name,
        'fileName': fileName,
        'fileSizeBytes': fileSizeBytes,
        if (localPath != null) 'localPath': localPath,
        if (mimeType != null) 'mimeType': mimeType,
        'uploadedAt': uploadedAt.toUtc().toIso8601String(),
        'isMasked': isMasked,
        'secureStorageKey': secureStorageKey,
        if (signedPreviewUrl != null) 'signedPreviewUrl': signedPreviewUrl,
      };

  factory DriverDocumentItem.fromJson(
    Map<String, dynamic> json, {
    DocumentType? fallbackType,
  }) {
    final parsedDate = DateTime.tryParse(
          (json['uploadedAt'] as String?)?.trim() ?? '',
        ) ??
        DateTime.fromMillisecondsSinceEpoch(0, isUtc: true);
    return DriverDocumentItem(
      type: json['type'] is String
          ? DocumentType.fromJson(json['type'] as String)
          : (fallbackType ?? DocumentType.aadhaarFront),
      fileName: (json['fileName'] as String?) ?? '',
      fileSizeBytes: (json['fileSizeBytes'] as num?)?.toInt() ?? 0,
      localPath: json['localPath'] as String?,
      mimeType: json['mimeType'] as String?,
      uploadedAt: parsedDate.toUtc(),
      isMasked: json['isMasked'] as bool? ?? false,
      secureStorageKey: (json['secureStorageKey'] as String?) ?? '',
      signedPreviewUrl: json['signedPreviewUrl'] as String?,
    );
  }
}

class DriverDocuments {
  final DriverDocumentItem? aadhaarFront;
  final DriverDocumentItem? aadhaarBack;
  final DriverDocumentItem? drivingLicenceFront;
  final DriverDocumentItem? drivingLicenceBack;
  final DriverDocumentItem? rcBook;
  final DriverDocumentItem? driverPhoto;
  final bool documentConsentGiven;
  final DateTime? consentTimestamp;
  final String? maskedAadhaarLast4;

  const DriverDocuments({
    this.aadhaarFront,
    this.aadhaarBack,
    this.drivingLicenceFront,
    this.drivingLicenceBack,
    this.rcBook,
    this.driverPhoto,
    bool documentConsentGiven = false,
    bool? aadhaarConsentGiven,
    this.consentTimestamp,
    this.maskedAadhaarLast4,
  }) : documentConsentGiven = documentConsentGiven || (aadhaarConsentGiven ?? false);

  // Backward-compatible alias
  bool get aadhaarConsentGiven => documentConsentGiven;

  int get uploadedCount {
    int count = 0;
    if (aadhaarFront != null) count++;
    if (aadhaarBack != null) count++;
    if (drivingLicenceFront != null) count++;
    if (drivingLicenceBack != null) count++;
    if (rcBook != null) count++;
    if (driverPhoto != null) count++;
    return count;
  }

  bool get isComplete => uploadedCount == 6 && documentConsentGiven;

  DriverDocuments copyWith({
    DriverDocumentItem? aadhaarFront,
    DriverDocumentItem? aadhaarBack,
    DriverDocumentItem? drivingLicenceFront,
    DriverDocumentItem? drivingLicenceBack,
    DriverDocumentItem? rcBook,
    DriverDocumentItem? driverPhoto,
    bool? documentConsentGiven,
    bool? aadhaarConsentGiven,
    DateTime? consentTimestamp,
    String? maskedAadhaarLast4,
  }) {
    return DriverDocuments(
      aadhaarFront: aadhaarFront ?? this.aadhaarFront,
      aadhaarBack: aadhaarBack ?? this.aadhaarBack,
      drivingLicenceFront: drivingLicenceFront ?? this.drivingLicenceFront,
      drivingLicenceBack: drivingLicenceBack ?? this.drivingLicenceBack,
      rcBook: rcBook ?? this.rcBook,
      driverPhoto: driverPhoto ?? this.driverPhoto,
      documentConsentGiven: documentConsentGiven ?? aadhaarConsentGiven ?? this.documentConsentGiven,
      consentTimestamp: consentTimestamp ?? this.consentTimestamp,
      maskedAadhaarLast4: maskedAadhaarLast4 ?? this.maskedAadhaarLast4,
    );
  }

  Map<String, dynamic> toJson() => {
        if (aadhaarFront != null) 'aadhaarFront': aadhaarFront!.toJson(),
        if (aadhaarBack != null) 'aadhaarBack': aadhaarBack!.toJson(),
        if (drivingLicenceFront != null)
          'drivingLicenceFront': drivingLicenceFront!.toJson(),
        if (drivingLicenceBack != null)
          'drivingLicenceBack': drivingLicenceBack!.toJson(),
        if (rcBook != null) 'rcBook': rcBook!.toJson(),
        if (driverPhoto != null) 'driverPhoto': driverPhoto!.toJson(),
        'documentConsentGiven': documentConsentGiven,
        if (consentTimestamp != null)
          'consentTimestamp': consentTimestamp!.toUtc().toIso8601String(),
        if (maskedAadhaarLast4 != null)
          'maskedAadhaarLast4': maskedAadhaarLast4,
      };

  factory DriverDocuments.fromJson(Map<String, dynamic> json) {
    DriverDocumentItem? parseItem(String key, DocumentType docType) {
      final raw = json[key];
      if (raw is Map<String, dynamic>) {
        return DriverDocumentItem.fromJson(raw, fallbackType: docType);
      }
      if (raw is Map) {
        return DriverDocumentItem.fromJson(
          Map<String, dynamic>.from(raw),
          fallbackType: docType,
        );
      }
      return null;
    }

    final driverPhotoRaw =
        parseItem('driverPhoto', DocumentType.driverProfilePhoto) ??
            parseItem('driverProfilePhoto', DocumentType.driverProfilePhoto);
    final rawConsentTs = json['consentTimestamp'] as String?;

    return DriverDocuments(
      aadhaarFront: parseItem('aadhaarFront', DocumentType.aadhaarFront),
      aadhaarBack: parseItem('aadhaarBack', DocumentType.aadhaarBack),
      drivingLicenceFront:
          parseItem('drivingLicenceFront', DocumentType.drivingLicenceFront),
      drivingLicenceBack:
          parseItem('drivingLicenceBack', DocumentType.drivingLicenceBack),
      rcBook: parseItem('rcBook', DocumentType.rcBook),
      driverPhoto: driverPhotoRaw,
      documentConsentGiven: json['documentConsentGiven'] as bool? ??
          json['aadhaarConsentGiven'] as bool? ??
          false,
      consentTimestamp:
          rawConsentTs != null ? DateTime.tryParse(rawConsentTs)?.toUtc() : null,
      maskedAadhaarLast4: json['maskedAadhaarLast4'] as String?,
    );
  }
}

class DriverModel {
  final String id;
  final String userId;
  final String name;
  final String phone;
  final String autoNumber;
  final String upiId;
  final String? upiQrUrl;
  final DriverVerificationStatus verificationStatus;
  final String? rejectionReason;
  final bool isSuspended;
  final DriverAvailability availability;
  final double rating;
  final int totalRides;
  final double totalEarnings;
  final String? profileImage;
  final double? currentLatitude;
  final double? currentLongitude;
  final DateTime? lastLocationUpdate;
  final String? h3Index;
  final String createdAt;
  final DriverDocuments? documents;

  const DriverModel({
    required this.id,
    required this.userId,
    required this.name,
    required this.phone,
    required this.autoNumber,
    required this.upiId,
    this.upiQrUrl,
    this.verificationStatus = DriverVerificationStatus.pending,
    this.rejectionReason,
    this.isSuspended = false,
    this.availability = DriverAvailability.offline,
    this.rating = 4.8,
    this.totalRides = 0,
    this.totalEarnings = 0.0,
    this.profileImage,
    this.currentLatitude,
    this.currentLongitude,
    this.lastLocationUpdate,
    this.h3Index,
    this.createdAt = '2026-09-25',
    this.documents,
  });

  /// Logical suspension helper separating account suspension from KYC approval.
  bool get isAccountSuspended =>
      isSuspended || verificationStatus == DriverVerificationStatus.suspended;

  bool get isKycApproved =>
      verificationStatus == DriverVerificationStatus.approved && !isSuspended;

  DriverModel copyWith({
    String? id,
    String? userId,
    String? name,
    String? phone,
    String? autoNumber,
    String? upiId,
    String? upiQrUrl,
    DriverVerificationStatus? verificationStatus,
    String? rejectionReason,
    bool? isSuspended,
    DriverAvailability? availability,
    double? rating,
    int? totalRides,
    double? totalEarnings,
    String? profileImage,
    double? currentLatitude,
    double? currentLongitude,
    DateTime? lastLocationUpdate,
    String? h3Index,
    String? createdAt,
    DriverDocuments? documents,
  }) {
    return DriverModel(
      id: id ?? this.id,
      userId: userId ?? this.userId,
      name: name ?? this.name,
      phone: phone ?? this.phone,
      autoNumber: autoNumber ?? this.autoNumber,
      upiId: upiId ?? this.upiId,
      upiQrUrl: upiQrUrl ?? this.upiQrUrl,
      verificationStatus: verificationStatus ?? this.verificationStatus,
      rejectionReason: rejectionReason ?? this.rejectionReason,
      isSuspended: isSuspended ?? this.isSuspended,
      availability: availability ?? this.availability,
      rating: rating ?? this.rating,
      totalRides: totalRides ?? this.totalRides,
      totalEarnings: totalEarnings ?? this.totalEarnings,
      profileImage: profileImage ?? this.profileImage,
      currentLatitude: currentLatitude ?? this.currentLatitude,
      currentLongitude: currentLongitude ?? this.currentLongitude,
      lastLocationUpdate: lastLocationUpdate ?? this.lastLocationUpdate,
      h3Index: h3Index ?? this.h3Index,
      createdAt: createdAt ?? this.createdAt,
      documents: documents ?? this.documents,
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'userId': userId,
        'name': name,
        'phone': phone,
        'autoNumber': autoNumber,
        if (upiId.isNotEmpty) 'upiId': upiId,
        if (upiQrUrl != null) 'upiQrUrl': upiQrUrl,
        'verificationStatus': verificationStatus.name,
        if (rejectionReason != null) 'rejectionReason': rejectionReason,
        'isSuspended': isSuspended,
        'availability': availability.name,
        'rating': rating,
        'totalRides': totalRides,
        'totalEarnings': totalEarnings,
        if (profileImage != null) 'profileImage': profileImage,
        if (currentLatitude != null) 'currentLatitude': currentLatitude,
        if (currentLongitude != null) 'currentLongitude': currentLongitude,
        if (lastLocationUpdate != null)
          'lastLocationUpdate': lastLocationUpdate!.toUtc().toIso8601String(),
        if (h3Index != null) 'h3Index': h3Index,
        'createdAt': normalizeIsoUtcTimestamp(createdAt, fallbackToNow: true),
        if (documents != null) 'documents': documents!.toJson(),
      };

  factory DriverModel.fromJson(Map<String, dynamic> json) {
    final status =
        DriverVerificationStatus.fromJson(json['verificationStatus'] as String?);
    final rawLastLoc = json['lastLocationUpdate'] as String?;
    final rawDocs = json['documents'];
    return DriverModel(
      id: (json['id'] as String?) ?? '',
      userId: (json['userId'] as String?) ?? '',
      name: (json['name'] as String?) ?? '',
      phone: (json['phone'] as String?) ?? '',
      autoNumber: (json['autoNumber'] as String?) ?? '',
      upiId: (json['upiId'] as String?) ?? '',
      upiQrUrl: json['upiQrUrl'] as String?,
      verificationStatus: status,
      rejectionReason: json['rejectionReason'] as String?,
      isSuspended: json['isSuspended'] as bool? ??
          (status == DriverVerificationStatus.suspended),
      availability:
          DriverAvailability.fromJson(json['availability'] as String?),
      rating: (json['rating'] as num?)?.toDouble() ?? 4.8,
      totalRides: (json['totalRides'] as num?)?.toInt() ?? 0,
      totalEarnings: (json['totalEarnings'] as num?)?.toDouble() ?? 0.0,
      profileImage: json['profileImage'] as String?,
      currentLatitude: (json['currentLatitude'] as num?)?.toDouble(),
      currentLongitude: (json['currentLongitude'] as num?)?.toDouble(),
      lastLocationUpdate:
          rawLastLoc != null ? DateTime.tryParse(rawLastLoc)?.toUtc() : null,
      h3Index: json['h3Index'] as String?,
      createdAt: normalizeIsoUtcTimestamp(json['createdAt'] as String?),
      documents: rawDocs is Map
          ? DriverDocuments.fromJson(Map<String, dynamic>.from(rawDocs))
          : null,
    );
  }
}
