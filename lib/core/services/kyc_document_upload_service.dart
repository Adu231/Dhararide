import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:http/http.dart' as http;

import '../../data/models/driver_model.dart';
import '../../data/repositories/api_repository_support.dart';
import '../network/api_client.dart';
import '../network/api_exception.dart';
import '../network/auth_token_refresher.dart';

/// Upload lifecycle states for each driver KYC document slot.
enum KycUploadStatus {
  notSelected,
  selected,
  uploading,
  uploaded,
  failed,
  retryAvailable,
}

/// Typed validation and transport failures for KYC document uploads.
enum KycUploadErrorType {
  invalidSelection,
  unsupportedFileType,
  emptyFile,
  fileTooLarge,
  unreadableFile,
  network,
  timeout,
  unauthorized,
  forbidden,
  cancelled,
  serverError,
  invalidResponse,
  backendNotConfigured,
}

/// Typed failure thrown during KYC document validation or upload.
class KycUploadException implements Exception {
  final KycUploadErrorType type;
  final String message;
  final int? statusCode;
  final ApiErrorType? apiErrorType;
  final bool canRetry;

  const KycUploadException({
    required this.type,
    required this.message,
    this.statusCode,
    this.apiErrorType,
    this.canRetry = true,
  });

  @override
  String toString() => 'KycUploadException($type, status: $statusCode): $message';
}

/// Client-side pre-validation rules for KYC document uploads.
///
/// NOTE: [maxFileSizeBytes] is a configurable client-side pre-check default (5 MB)
/// pending final backend upload policy confirmation. It is NOT a hardcoded
/// backend limit and can be overridden cleanly once the backend contract ships.
@immutable
class KycValidationConfig {
  static const int defaultMaxFileSizeBytes = 5 * 1024 * 1024;
  static const List<String> defaultAllowedExtensions = ['jpg', 'jpeg', 'png', 'webp'];
  static const List<String> defaultAllowedMimeTypes = [
    'image/jpeg',
    'image/png',
    'image/webp',
  ];

  final int maxFileSizeBytes;
  final List<String> allowedExtensions;
  final List<String> allowedMimeTypes;

  const KycValidationConfig({
    this.maxFileSizeBytes = defaultMaxFileSizeBytes,
    this.allowedExtensions = defaultAllowedExtensions,
    this.allowedMimeTypes = defaultAllowedMimeTypes,
  });

  String get maxFileSizeMbLabel =>
      (maxFileSizeBytes / (1024 * 1024)).toStringAsFixed(1);
}

/// Endpoint contract configuration for authenticated KYC document uploads.
///
/// Path defaults remain empty until finalized backend endpoint contracts are
/// supplied via `--dart-define=DHARRIDE_KYC_UPLOAD_PATH` and
/// `--dart-define=DHARRIDE_DRIVER_KYC_STATUS_PATH` (or injected explicitly).
@immutable
class KycUploadEndpointConfig {
  static const String _envUploadPath = String.fromEnvironment('DHARRIDE_KYC_UPLOAD_PATH');
  static const String _envKycStatusPath = String.fromEnvironment('DHARRIDE_DRIVER_KYC_STATUS_PATH');

  final String uploadEndpointPath;
  final String kycStatusEndpointPath;
  final String fileFieldName;

  const KycUploadEndpointConfig({
    this.uploadEndpointPath = '',
    this.kycStatusEndpointPath = '',
    this.fileFieldName = 'file',
  });

  factory KycUploadEndpointConfig.fromEnvironment() {
    return KycUploadEndpointConfig(
      uploadEndpointPath: _envUploadPath.trim(),
      kycStatusEndpointPath: _envKycStatusPath.trim(),
    );
  }

  bool get hasUploadEndpoint => uploadEndpointPath.trim().isNotEmpty;
  bool get hasKycStatusEndpoint => kycStatusEndpointPath.trim().isNotEmpty;
}

/// Validated KYC file payload ready for multipart upload.
///
/// Never exposes file bytes or local paths in [toString].
@immutable
class KycSelectedDocument {
  final DocumentType type;
  final String fileName;
  final Uint8List bytes;
  final String mimeType;
  final String? localPath;

  const KycSelectedDocument({
    required this.type,
    required this.fileName,
    required this.bytes,
    required this.mimeType,
    this.localPath,
  });

  int get fileSizeBytes => bytes.length;

  @override
  String toString() =>
      'KycSelectedDocument(type: ${type.name}, mimeType: $mimeType, bytes: ${bytes.length})';
}

/// Server-confirmed (or mock-staged in development) KYC upload result.
@immutable
class KycUploadResult {
  final DriverDocumentItem document;
  final bool isServerConfirmed;
  final String? serverDocumentId;
  final String verificationStatus;

  const KycUploadResult({
    required this.document,
    required this.isServerConfirmed,
    this.serverDocumentId,
    this.verificationStatus = 'awaitingVerification',
  });
}

/// UI-ready state holder for a single required KYC document slot.
@immutable
class KycDocumentUploadState {
  final DocumentType type;
  final KycUploadStatus status;
  final double progress;
  final KycSelectedDocument? selectedFile;
  final DriverDocumentItem? uploadedDocument;
  final String? errorMessage;
  final KycUploadErrorType? errorType;
  final bool isServerConfirmed;

  const KycDocumentUploadState({
    required this.type,
    this.status = KycUploadStatus.notSelected,
    this.progress = 0.0,
    this.selectedFile,
    this.uploadedDocument,
    this.errorMessage,
    this.errorType,
    this.isServerConfirmed = false,
  });

  bool get hasLocalPreview =>
      selectedFile != null || uploadedDocument?.bytes != null;
  bool get isUploading => status == KycUploadStatus.uploading;
  bool get isUploaded =>
      status == KycUploadStatus.uploaded && uploadedDocument != null;
  bool get hasError =>
      status == KycUploadStatus.failed ||
      status == KycUploadStatus.retryAvailable;
  bool get canRetry =>
      (status == KycUploadStatus.retryAvailable ||
          status == KycUploadStatus.failed) &&
      selectedFile != null;

  KycDocumentUploadState copyWith({
    KycUploadStatus? status,
    double? progress,
    KycSelectedDocument? selectedFile,
    bool clearSelectedFile = false,
    DriverDocumentItem? uploadedDocument,
    bool clearUploadedDocument = false,
    String? errorMessage,
    bool clearError = false,
    KycUploadErrorType? errorType,
    bool? isServerConfirmed,
  }) {
    return KycDocumentUploadState(
      type: type,
      status: status ?? this.status,
      progress: progress ?? this.progress,
      selectedFile:
          clearSelectedFile ? null : (selectedFile ?? this.selectedFile),
      uploadedDocument: clearUploadedDocument
          ? null
          : (uploadedDocument ?? this.uploadedDocument),
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
      errorType: clearError ? null : (errorType ?? this.errorType),
      isServerConfirmed: isServerConfirmed ?? this.isServerConfirmed,
    );
  }
}

/// Centralized reusable KYC document validation & multipart upload service.
///
/// Enforces:
/// - Single shared [ApiClient] with [ApiAuthPolicy.authenticated] (no duplicate HTTP clients).
/// - Strict driver privacy: driver upload results strip private URLs and storage paths.
/// - Explicit `backendNotConfigured` errors in `api` mode when backend contracts are unset.
/// - Zero token, byte, private path, or signed URL logging.
class KycDocumentUploadService {
  final ApiClient apiClient;
  final RepositoryDataSourceMode mode;
  final KycUploadEndpointConfig endpointConfig;
  final KycValidationConfig validationConfig;

  const KycDocumentUploadService({
    required this.apiClient,
    required this.mode,
    this.endpointConfig = const KycUploadEndpointConfig(),
    this.validationConfig = const KycValidationConfig(),
  });

  /// Validates file selection, extension, MIME type, readability, non-empty bytes, and size.
  KycSelectedDocument validateDocumentSelection({
    required DocumentType? docType,
    required String? fileName,
    required Uint8List? bytes,
    String? localPath,
    String? mimeType,
    bool isMarathi = false,
  }) {
    if (docType == null) {
      throw KycUploadException(
        type: KycUploadErrorType.invalidSelection,
        message: isMarathi
            ? 'अवैध कागदपत्र प्रकार निवडला आहे.'
            : 'Invalid document type selected.',
        canRetry: false,
      );
    }

    final cleanName = _sanitizeFileName(fileName);
    if (cleanName.isEmpty) {
      throw KycUploadException(
        type: KycUploadErrorType.invalidSelection,
        message: isMarathi
            ? 'कृपया वैध कागदपत्र फाइल निवडा.'
            : 'Please select a valid document file.',
        canRetry: false,
      );
    }

    if (bytes == null) {
      throw KycUploadException(
        type: KycUploadErrorType.unreadableFile,
        message: isMarathi
            ? 'निवडलेली फाइल वाचता आली नाही. कृपया पुन्हा प्रयत्न करा.'
            : 'Selected file could not be read. Please choose another image.',
        canRetry: false,
      );
    }

    if (bytes.isEmpty) {
      throw KycUploadException(
        type: KycUploadErrorType.emptyFile,
        message: isMarathi
            ? 'निवडलेली फाइल रिकामी (0 बाइट्स) आहे. कृपया वैध फोटो अपलोड करा.'
            : 'Selected file is empty (0 bytes). Please upload a valid image.',
        canRetry: false,
      );
    }

    final ext = _extractExtension(cleanName);
    final allowedExts = validationConfig.allowedExtensions
        .map((e) => e.toLowerCase().trim())
        .toSet();
    if (ext.isEmpty || !allowedExts.contains(ext)) {
      throw KycUploadException(
        type: KycUploadErrorType.unsupportedFileType,
        message: isMarathi
            ? 'असमर्थित फाइल स्वरूप (${ext.isEmpty ? "अज्ञात" : ".$ext"}). कृपया JPG, PNG, किंवा WEBP अपलोड करा.'
            : 'Unsupported file format (${ext.isEmpty ? "unknown" : ".$ext"}). Please upload JPG, PNG, or WEBP.',
        canRetry: false,
      );
    }

    final resolvedMime = _resolveMimeType(ext, explicitMime: mimeType);
    final allowedMimes = validationConfig.allowedMimeTypes
        .map((m) => m.toLowerCase().trim())
        .toSet();
    if (resolvedMime == null || !allowedMimes.contains(resolvedMime)) {
      throw KycUploadException(
        type: KycUploadErrorType.unsupportedFileType,
        message: isMarathi
            ? 'असमर्थित इमेज फाइल प्रकार. कृपया JPG, PNG, किंवा WEBP निवडा.'
            : 'Unsupported image MIME type. Please choose a JPG, PNG, or WEBP file.',
        canRetry: false,
      );
    }

    if (bytes.length > validationConfig.maxFileSizeBytes) {
      final sizeMb = (bytes.length / (1024 * 1024)).toStringAsFixed(1);
      throw KycUploadException(
        type: KycUploadErrorType.fileTooLarge,
        message: isMarathi
            ? 'फाइलचा आकार ($sizeMb MB) ${validationConfig.maxFileSizeMbLabel} MB मर्यादेपेक्षा जास्त आहे.'
            : 'File size ($sizeMb MB) exceeds the ${validationConfig.maxFileSizeMbLabel} MB limit.',
        canRetry: false,
      );
    }

    return KycSelectedDocument(
      type: docType,
      fileName: cleanName,
      bytes: bytes,
      mimeType: resolvedMime,
      localPath: localPath,
    );
  }

  /// Uploads a validated KYC document using the active data-source mode.
  ///
  /// - In [RepositoryDataSourceMode.api]: requires valid [ApiConfig] and configured
  ///   [KycUploadEndpointConfig.uploadEndpointPath]; never fakes upload success or
  ///   fabricates `secure_storage://` keys.
  /// - In [RepositoryDataSourceMode.mock]: dev/staging preview only (`isServerConfirmed: false`).
  Future<KycUploadResult> uploadDocument({
    required KycSelectedDocument document,
    Map<String, String>? metadata,
    ApiCancelToken? cancelToken,
    void Function(double progress)? onProgress,
    bool isMarathi = false,
  }) async {
    _throwIfCancelled(cancelToken, isMarathi: isMarathi);

    // Re-validate before network dispatch so direct callers cannot bypass validation.
    final validated = validateDocumentSelection(
      docType: document.type,
      fileName: document.fileName,
      bytes: document.bytes,
      localPath: document.localPath,
      mimeType: document.mimeType,
      isMarathi: isMarathi,
    );

    final isMasked = validated.type == DocumentType.aadhaarFront ||
        validated.type == DocumentType.aadhaarBack;

    if (mode == RepositoryDataSourceMode.mock) {
      onProgress?.call(0.25);
      await Future<void>.delayed(Duration.zero);
      _throwIfCancelled(cancelToken, isMarathi: isMarathi);
      onProgress?.call(0.75);
      await Future<void>.delayed(Duration.zero);
      _throwIfCancelled(cancelToken, isMarathi: isMarathi);
      onProgress?.call(1.0);

      final stagedItem = DriverDocumentItem(
        type: validated.type,
        fileName: validated.fileName,
        fileSizeBytes: validated.fileSizeBytes,
        localPath: validated.localPath,
        bytes: validated.bytes,
        uploadedAt: DateTime.now().toUtc(),
        isMasked: isMasked,
        mimeType: validated.mimeType,
        secureStorageKey: '',
        signedPreviewUrl: null,
      );

      return KycUploadResult(
        document: stagedItem,
        isServerConfirmed: false,
        verificationStatus: 'localPreviewStaged',
      );
    }

    if (!endpointConfig.hasUploadEndpoint) {
      throw KycUploadException(
        type: KycUploadErrorType.backendNotConfigured,
        apiErrorType: ApiErrorType.backendNotConfigured,
        message: isMarathi
            ? 'KYC अपलोड बॅकएंड अद्याप कॉन्फिगर केलेला नाही.'
            : 'KYC upload service is not yet connected to the backend.',
        canRetry: true,
      );
    }

    onProgress?.call(0.2);
    _throwIfCancelled(cancelToken, isMarathi: isMarathi);

    final fields = <String, String>{
      'documentType': validated.type.name,
      'mimeType': validated.mimeType,
      'fileSizeBytes': validated.fileSizeBytes.toString(),
      'isMasked': isMasked.toString(),
      if (metadata != null) ..._sanitizeMetadata(metadata),
    };

    final multipartFile = http.MultipartFile.fromBytes(
      endpointConfig.fileFieldName,
      validated.bytes,
      filename: validated.fileName,
    );

    onProgress?.call(0.6);

    try {
      final payload = await executeApiContractCall<Map<String, dynamic>>(
        apiClient: apiClient,
        endpointPath: endpointConfig.uploadEndpointPath,
        call: (path) async {
          final response = await apiClient.postMultipart<Map<String, dynamic>>(
            path,
            fields: fields,
            files: [multipartFile],
            authPolicy: ApiAuthPolicy.authenticated,
            allowAuthRetry: false,
            cancelToken: cancelToken,
            decoder: (raw) => decodeJsonModelObject(raw, (m) => m),
          );
          final data = response.data;
          if (data == null || data.isEmpty) {
            throw const ApiException(
              type: ApiErrorType.invalidResponse,
              message: 'Empty server confirmation response.',
            );
          }
          return data;
        },
      );

      onProgress?.call(0.95);
      final parsedResult = _parseServerUploadResponse(
        payload,
        validated: validated,
        isMasked: isMasked,
        isMarathi: isMarathi,
      );
      onProgress?.call(1.0);
      return parsedResult;
    } on KycUploadException {
      rethrow;
    } on ApiException catch (e) {
      throw mapApiException(e, isMarathi: isMarathi);
    } on Exception {
      throw KycUploadException(
        type: KycUploadErrorType.serverError,
        message: isMarathi
            ? 'कागदपत्र अपलोड करताना अनपेक्षित त्रुटी आली. कृपया पुन्हा प्रयत्न करा.'
            : 'Unexpected error while uploading document. Please try again.',
        canRetry: true,
      );
    }
  }

  /// Strips private storage paths and signed URLs from Driver-facing document records.
  DriverDocumentItem sanitizeForDriver(DriverDocumentItem item) {
    return DriverDocumentItem(
      type: item.type,
      fileName: item.fileName,
      fileSizeBytes: item.fileSizeBytes,
      localPath: item.localPath,
      bytes: item.bytes,
      uploadedAt: item.uploadedAt,
      isMasked: item.isMasked,
      mimeType: item.mimeType,
      secureStorageKey: '',
      signedPreviewUrl: null,
    );
  }

  /// Maps centralized [ApiException] into typed [KycUploadException].
  KycUploadException mapApiException(
    ApiException exception, {
    bool isMarathi = false,
  }) {
    switch (exception.type) {
      case ApiErrorType.backendNotConfigured:
        return KycUploadException(
          type: KycUploadErrorType.backendNotConfigured,
          apiErrorType: exception.type,
          statusCode: exception.statusCode,
          message: isMarathi
              ? 'KYC अपलोड बॅकएंड अद्याप कॉन्फिगर केलेला नाही.'
              : 'KYC upload service is not yet connected to the backend.',
          canRetry: true,
        );
      case ApiErrorType.networkFailure:
        return KycUploadException(
          type: KycUploadErrorType.network,
          apiErrorType: exception.type,
          statusCode: exception.statusCode,
          message: isMarathi
              ? 'इंटरनेट कनेक्शन उपलब्ध नाही. कृपया नेटवर्क तपासून पुन्हा प्रयत्न करा.'
              : 'No internet connection. Check your network and retry upload.',
          canRetry: true,
        );
      case ApiErrorType.timeout:
        return KycUploadException(
          type: KycUploadErrorType.timeout,
          apiErrorType: exception.type,
          statusCode: exception.statusCode,
          message: isMarathi
              ? 'अपलोड वेळ संपली. कृपया पुन्हा प्रयत्न करा.'
              : 'Upload timed out. Please retry.',
          canRetry: true,
        );
      case ApiErrorType.cancelled:
        return KycUploadException(
          type: KycUploadErrorType.cancelled,
          apiErrorType: exception.type,
          statusCode: exception.statusCode,
          message: isMarathi
              ? 'कागदपत्र अपलोड रद्द केला.'
              : 'Document upload was cancelled.',
          canRetry: true,
        );
      case ApiErrorType.unauthorized:
        return KycUploadException(
          type: KycUploadErrorType.unauthorized,
          apiErrorType: exception.type,
          statusCode: exception.statusCode,
          message: isMarathi
              ? 'तुमचे सत्र कालबाह्य झाले आहे. कृपया पुन्हा लॉगिन करा.'
              : 'Your session expired. Please verify your login and retry.',
          canRetry: true,
        );
      case ApiErrorType.forbidden:
        return KycUploadException(
          type: KycUploadErrorType.forbidden,
          apiErrorType: exception.type,
          statusCode: exception.statusCode,
          message: isMarathi
              ? 'या कागदपत्रासाठी अपलोड परवानगी नाकारली आहे.'
              : 'Permission denied for document upload.',
          canRetry: false,
        );
      case ApiErrorType.invalidResponse:
        return KycUploadException(
          type: KycUploadErrorType.invalidResponse,
          apiErrorType: exception.type,
          statusCode: exception.statusCode,
          message: isMarathi
              ? 'सर्व्हरकडून अवैध अपलोड पुष्टी मिळाली.'
              : 'Received an invalid upload confirmation from server.',
          canRetry: true,
        );
      case ApiErrorType.serverError:
      case ApiErrorType.clientError:
        return KycUploadException(
          type: KycUploadErrorType.serverError,
          apiErrorType: exception.type,
          statusCode: exception.statusCode,
          message: isMarathi
              ? 'कागदपत्र अपलोड अयशस्वी झाले. कृपया पुन्हा प्रयत्न करा.'
              : 'Document upload failed. Please try again.',
          canRetry: true,
        );
    }
  }

  KycUploadResult _parseServerUploadResponse(
    Map<String, dynamic> payload, {
    required KycSelectedDocument validated,
    required bool isMasked,
    required bool isMarathi,
  }) {
    final nestedData = payload['data'];
    final Map<String, dynamic> docMap = nestedData is Map<String, dynamic>
        ? nestedData
        : nestedData is Map
            ? Map<String, dynamic>.from(nestedData)
            : payload;

    final uploadedFlag = payload['uploaded'] ?? docMap['uploaded'];
    if (uploadedFlag == false) {
      throw KycUploadException(
        type: KycUploadErrorType.serverError,
        message: isMarathi
            ? 'सर्व्हरने कागदपत्र अपलोड नाकारले.'
            : 'Server rejected the document upload.',
        canRetry: true,
      );
    }

    final hasExpectedIdentity = docMap.containsKey('documentType') ||
        docMap.containsKey('type') ||
        docMap.containsKey('documentId') ||
        docMap.containsKey('id') ||
        docMap.containsKey('fileName') ||
        docMap.containsKey('uploadedAt') ||
        uploadedFlag == true;

    if (!hasExpectedIdentity) {
      throw KycUploadException(
        type: KycUploadErrorType.invalidResponse,
        message: isMarathi
            ? 'सर्व्हर प्रतिसादात अपलोड पुष्टी माहिती गहाळ आहे.'
            : 'Server response is missing document upload confirmation.',
        canRetry: true,
      );
    }

    final parsed = DriverDocumentItem.fromJson(<String, dynamic>{
      'type': docMap['type'] ?? docMap['documentType'] ?? validated.type.name,
      'fileName': docMap['fileName'] ?? validated.fileName,
      'fileSizeBytes': docMap['fileSizeBytes'] ?? validated.fileSizeBytes,
      'uploadedAt':
          docMap['uploadedAt'] ?? DateTime.now().toUtc().toIso8601String(),
      'isMasked': docMap['isMasked'] ?? isMasked,
      'mimeType': docMap['mimeType'] ?? validated.mimeType,
    });

    // Enforce strict Driver privacy: never carry private keys or signed URLs in Driver state.
    final sanitizedItem = DriverDocumentItem(
      type: parsed.type,
      fileName: parsed.fileName.isEmpty ? validated.fileName : parsed.fileName,
      fileSizeBytes: parsed.fileSizeBytes > 0
          ? parsed.fileSizeBytes
          : validated.fileSizeBytes,
      localPath: validated.localPath,
      bytes: validated.bytes,
      uploadedAt: parsed.uploadedAt,
      isMasked: parsed.isMasked,
      mimeType: parsed.mimeType ?? validated.mimeType,
      secureStorageKey: '',
      signedPreviewUrl: null,
    );

    final rawId = docMap['documentId'] ?? docMap['id'];
    final rawStatus = docMap['verificationStatus'] ??
        docMap['status'] ??
        'awaitingVerification';

    return KycUploadResult(
      document: sanitizedItem,
      isServerConfirmed: true,
      serverDocumentId: rawId?.toString(),
      verificationStatus: rawStatus.toString(),
    );
  }

  void _throwIfCancelled(ApiCancelToken? cancelToken, {required bool isMarathi}) {
    if (cancelToken?.isCancelled == true) {
      throw KycUploadException(
        type: KycUploadErrorType.cancelled,
        apiErrorType: ApiErrorType.cancelled,
        message: isMarathi
            ? 'कागदपत्र अपलोड रद्द केला.'
            : 'Document upload was cancelled.',
        canRetry: true,
      );
    }
  }

  static String _sanitizeFileName(String? rawName) {
    if (rawName == null) return '';
    final normalized = rawName.trim().replaceAll('\\', '/');
    final segment = normalized.split('/').last.trim();
    return segment;
  }

  static String _extractExtension(String fileName) {
    final dotIndex = fileName.lastIndexOf('.');
    if (dotIndex <= 0 || dotIndex >= fileName.length - 1) {
      return '';
    }
    return fileName.substring(dotIndex + 1).toLowerCase().trim();
  }

  static String? _resolveMimeType(String ext, {String? explicitMime}) {
    if (explicitMime != null && explicitMime.trim().isNotEmpty) {
      return explicitMime.trim().toLowerCase();
    }
    switch (ext) {
      case 'jpg':
      case 'jpeg':
        return 'image/jpeg';
      case 'png':
        return 'image/png';
      case 'webp':
        return 'image/webp';
      default:
        return null;
    }
  }

  static Map<String, String> _sanitizeMetadata(Map<String, String> input) {
    const blockedKeys = {
      'authorization',
      'token',
      'accesstoken',
      'refreshtoken',
      'signedurl',
      'signedpreviewurl',
      'securestoragekey',
    };
    final result = <String, String>{};
    input.forEach((key, value) {
      final lower = key.trim().toLowerCase();
      if (lower.isEmpty || blockedKeys.contains(lower)) return;
      result[key.trim()] = value;
    });
    return result;
  }
}

/// Configurable KYC validation policy provider.
final kycValidationConfigProvider = Provider<KycValidationConfig>((ref) {
  return const KycValidationConfig();
});

/// Endpoint contract configuration provider for KYC document uploads.
final kycUploadEndpointConfigProvider = Provider<KycUploadEndpointConfig>((ref) {
  return KycUploadEndpointConfig.fromEnvironment();
});

/// Centralized provider for [KycDocumentUploadService].
final kycDocumentUploadServiceProvider = Provider<KycDocumentUploadService>((ref) {
  final apiClient = ref.watch(apiClientProvider);
  final mode = ref.watch(repositoryDataSourceModeProvider);
  final endpointConfig = ref.watch(kycUploadEndpointConfigProvider);
  final validationConfig = ref.watch(kycValidationConfigProvider);

  return KycDocumentUploadService(
    apiClient: apiClient,
    mode: mode,
    endpointConfig: endpointConfig,
    validationConfig: validationConfig,
  );
});
