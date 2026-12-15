import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';

import '../../core/brand/brand_config.dart';
import '../../core/localization/app_strings.dart';
import '../../core/network/api_client.dart';
import '../../core/network/api_exception.dart';
import '../../core/services/kyc_document_upload_service.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/auto_rickshaw_icon.dart';
import '../../core/widgets/custom_buttons.dart';
import '../../core/widgets/responsive_container.dart';
import '../../data/models/driver_model.dart';
import '../../data/models/enums.dart';
import '../../data/repositories/api_repository_support.dart';
import '../../data/repositories/driver_repository.dart';
import '../../data/repositories/user_repository.dart';
import '../../data/session/session_manager.dart';

/// Outcome returned when requesting or resending a registration OTP.
enum RegistrationOtpSendStatus {
  sent,
  failed,
  networkError,
  unavailable,
}

/// Outcome returned when verifying a registration OTP against a backend hook.
enum RegistrationOtpVerificationStatus {
  verified,
  incorrectOtp,
  expired,
  retryLimitExhausted,
  networkError,
  unavailable,
}

class RegisterScreen extends ConsumerStatefulWidget {
  final int resendCooldownSeconds;
  final int otpExpirySeconds;
  final int maxOtpAttempts;
  final Future<RegistrationOtpSendStatus> Function(String phone)? onSendOtp;
  final Future<RegistrationOtpVerificationStatus> Function(
    String phone,
    String otp,
  )? onVerifyOtp;
  final Future<XFile?> Function(DocumentType docType, ImageSource source)?
      onPickDocument;

  const RegisterScreen({
    super.key,
    this.resendCooldownSeconds = 30,
    this.otpExpirySeconds = 120,
    this.maxOtpAttempts = 5,
    this.onSendOtp,
    this.onVerifyOtp,
    this.onPickDocument,
  });

  @override
  ConsumerState<RegisterScreen> createState() => _RegisterScreenState();
}

class _RegisterScreenState extends ConsumerState<RegisterScreen> {
  final _nameController = TextEditingController();
  final _phoneController = TextEditingController();
  final _autoNumberController = TextEditingController();
  final _upiIdController = TextEditingController();

  final ImagePicker _imagePicker = ImagePicker();

  bool _isPhoneOtpVerified = false;
  String? _verifiedPhone;
  bool _documentConsentGiven = false;
  bool _isSubmitting = false;

  // Upload state & cancellation tokens per KYC document slot
  final Map<DocumentType, KycDocumentUploadState> _documentStates = {
    for (final docType in DocumentType.values)
      docType: KycDocumentUploadState(type: docType),
  };
  final Map<DocumentType, ApiCancelToken> _uploadCancelTokens = {};
  final Map<DocumentType, String> _serverDocumentIds = {};

  Map<DocumentType, DriverDocumentItem> get _uploadedDocuments => {
        for (final entry in _documentStates.entries)
          if (entry.value.isUploaded && entry.value.uploadedDocument != null)
            entry.key: entry.value.uploadedDocument!,
      };

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _initExistingSession();
    });
  }

  String _normalizePhone(String raw) =>
      raw.trim().replaceAll('+91', '').replaceAll(' ', '').replaceAll('-', '');

  String get _cleanPhone => _normalizePhone(_phoneController.text);

  void _initExistingSession() {
    final existingUser = ref.read(currentUserProvider);
    if (existingUser != null) {
      final normalizedPhone = _normalizePhone(existingUser.phone);
      final hasValidPhone = RegExp(r'^\d{10}$').hasMatch(normalizedPhone);
      setState(() {
        _nameController.text = existingUser.name;
        _phoneController.text = existingUser.phone;
        _isPhoneOtpVerified = hasValidPhone;
        _verifiedPhone = hasValidPhone ? normalizedPhone : null;
      });
    }
  }

  @override
  void dispose() {
    for (final token in _uploadCancelTokens.values) {
      token.cancel();
    }
    _uploadCancelTokens.clear();
    _nameController.dispose();
    _phoneController.dispose();
    _autoNumberController.dispose();
    _upiIdController.dispose();
    super.dispose();
  }

  int get _uploadedCount =>
      _documentStates.values.where((state) => state.isUploaded).length;
  double get _uploadProgress => _uploadedCount / 6.0;

  Future<void> _pickDocumentImage(DocumentType docType, ImageSource source) async {
    final isMr = ref.read(stringsProvider).isMr;
    final uploadService = ref.read(kycDocumentUploadServiceProvider);

    try {
      final XFile? file = widget.onPickDocument != null
          ? await widget.onPickDocument!(docType, source)
          : await _imagePicker.pickImage(
              source: source,
              imageQuality: 85,
              maxWidth: 1920,
              maxHeight: 1920,
            );

      if (file == null || !mounted) return;

      Uint8List? bytes;
      try {
        bytes = await file.readAsBytes();
      } catch (_) {
        bytes = null;
      }
      if (!mounted) return;

      final selected = uploadService.validateDocumentSelection(
        docType: docType,
        fileName: file.name,
        bytes: bytes,
        localPath: file.path,
        mimeType: file.mimeType,
        isMarathi: isMr,
      );

      setState(() {
        _serverDocumentIds.remove(docType);
        _documentStates[docType] = KycDocumentUploadState(
          type: docType,
          status: KycUploadStatus.selected,
          progress: 0.0,
          selectedFile: selected,
        );
      });

      await _startDocumentUpload(docType, selected);
    } on KycUploadException catch (e) {
      if (!mounted) return;
      setState(() {
        _documentStates[docType] = KycDocumentUploadState(
          type: docType,
          status: KycUploadStatus.failed,
          progress: 0.0,
          errorMessage: e.message,
          errorType: e.type,
        );
      });
      _showErrorSnackBar(e.message);
    } catch (_) {
      if (!mounted) return;
      final fallbackMsg = isMr
          ? 'कागदपत्र निवडताना त्रुटी आली. कृपया पुन्हा प्रयत्न करा.'
          : 'Unable to read selected image. Please try again.';
      setState(() {
        _documentStates[docType] = KycDocumentUploadState(
          type: docType,
          status: KycUploadStatus.failed,
          progress: 0.0,
          errorMessage: fallbackMsg,
          errorType: KycUploadErrorType.unreadableFile,
        );
      });
      _showErrorSnackBar(fallbackMsg);
    }
  }

  Future<void> _startDocumentUpload(
    DocumentType docType,
    KycSelectedDocument selected,
  ) async {
    final isMr = ref.read(stringsProvider).isMr;
    final uploadService = ref.read(kycDocumentUploadServiceProvider);

    _uploadCancelTokens[docType]?.cancel();
    final cancelToken = ApiCancelToken();
    _uploadCancelTokens[docType] = cancelToken;

    setState(() {
      _documentStates[docType] = KycDocumentUploadState(
        type: docType,
        status: KycUploadStatus.uploading,
        progress: 0.1,
        selectedFile: selected,
      );
    });

    try {
      final result = await uploadService.uploadDocument(
        document: selected,
        cancelToken: cancelToken,
        isMarathi: isMr,
        onProgress: (progress) {
          if (!mounted) return;
          setState(() {
            final current = _documentStates[docType] ??
                KycDocumentUploadState(type: docType);
            if (current.status == KycUploadStatus.uploading) {
              _documentStates[docType] = current.copyWith(progress: progress);
            }
          });
        },
      );

      _uploadCancelTokens.remove(docType);
      if (!mounted) return;

      setState(() {
        if (result.serverDocumentId != null &&
            result.serverDocumentId!.isNotEmpty) {
          _serverDocumentIds[docType] = result.serverDocumentId!;
        }
        _documentStates[docType] = KycDocumentUploadState(
          type: docType,
          status: KycUploadStatus.uploaded,
          progress: 1.0,
          selectedFile: selected,
          uploadedDocument: result.document,
          isServerConfirmed: result.isServerConfirmed,
        );
      });

      final docTitle = isMr ? docType.titleMr : docType.titleEn;
      if (result.isServerConfirmed) {
        _showSuccessSnackBar(
          isMr
              ? '$docTitle यशस्वीरीत्या अपलोड झाले (${result.document.formattedSize})'
              : '$docTitle uploaded successfully (${result.document.formattedSize})',
        );
      } else {
        _showSuccessSnackBar(
          isMr
              ? '$docTitle पूर्वावलोकनासाठी तयार (${result.document.formattedSize})'
              : '$docTitle staged for preview (${result.document.formattedSize})',
        );
      }
    } on KycUploadException catch (e) {
      _uploadCancelTokens.remove(docType);
      if (!mounted) return;

      setState(() {
        _documentStates[docType] = KycDocumentUploadState(
          type: docType,
          status: e.canRetry
              ? KycUploadStatus.retryAvailable
              : KycUploadStatus.failed,
          progress: 0.0,
          selectedFile: e.canRetry ? selected : null,
          errorMessage: e.message,
          errorType: e.type,
        );
      });
      _showErrorSnackBar(e.message);
    }
  }

  void _cancelDocumentUpload(DocumentType docType) {
    _uploadCancelTokens[docType]?.cancel();
  }

  Future<void> _retryDocumentUpload(DocumentType docType) async {
    final selected = _documentStates[docType]?.selectedFile;
    if (selected == null) return;
    await _startDocumentUpload(docType, selected);
  }

  void _removeDocument(DocumentType docType) {
    _uploadCancelTokens[docType]?.cancel();
    _uploadCancelTokens.remove(docType);
    _serverDocumentIds.remove(docType);
    setState(() {
      _documentStates[docType] = KycDocumentUploadState(type: docType);
    });
    _showFeedbackSnackBar('${docType.titleEn} removed.');
  }

  void _showEnlargedPreview(DriverDocumentItem doc) {
    showDialog(
      context: context,
      builder: (ctx) => Dialog(
        backgroundColor: Colors.transparent,
        insetPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 24),
        child: Container(
          decoration: BoxDecoration(
            color: BrandConfig.textPrimaryBlack,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: BrandConfig.accentYellow, width: 2),
          ),
          padding: const EdgeInsets.all(16),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Expanded(
                    child: Text(
                      doc.type.titleEn,
                      style: const TextStyle(
                        color: Colors.white,
                        fontWeight: FontWeight.bold,
                        fontSize: 15,
                      ),
                    ),
                  ),
                  IconButton(
                    icon: const Icon(Icons.close, color: Colors.white),
                    onPressed: () => Navigator.pop(ctx),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              if (doc.bytes != null)
                ClipRRect(
                  borderRadius: BorderRadius.circular(12),
                  child: ConstrainedBox(
                    constraints: BoxConstraints(
                      maxHeight: MediaQuery.of(ctx).size.height * 0.6,
                      maxWidth: double.infinity,
                    ),
                    child: Image.memory(doc.bytes!, fit: BoxFit.contain),
                  ),
                )
              else
                Container(
                  height: 200,
                  alignment: Alignment.center,
                  child: const Text('Preview Unavailable', style: TextStyle(color: Colors.white70)),
                ),
              const SizedBox(height: 12),
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(
                    'Size: ${doc.formattedSize}',
                    style: const TextStyle(color: Colors.white70, fontSize: 12),
                  ),
                  Text(
                    'Uploaded: ${doc.uploadedAt.hour.toString().padLeft(2, '0')}:${doc.uploadedAt.minute.toString().padLeft(2, '0')}',
                    style: const TextStyle(color: Colors.white70, fontSize: 12),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _showOtpVerificationDialog() async {
    final phone = _cleanPhone;
    final strings = ref.read(stringsProvider);
    if (!RegExp(r'^\d{10}$').hasMatch(phone)) {
      _showErrorSnackBar(strings.invalidMobileError);
      return;
    }

    final verified = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) => _RegisterOtpSheet(
        phone: phone,
        resendCooldownSeconds: widget.resendCooldownSeconds,
        otpExpirySeconds: widget.otpExpirySeconds,
        maxOtpAttempts: widget.maxOtpAttempts,
        onSendOtp: widget.onSendOtp,
        onVerifyOtp: widget.onVerifyOtp,
      ),
    );

    if (!mounted || verified != true) return;

    setState(() {
      _isPhoneOtpVerified = true;
      _verifiedPhone = phone;
    });
    _showSuccessSnackBar(
      strings.isMr
          ? 'मोबाईल नंबर +91 $phone OTP द्वारे सत्यापित झाला!'
          : 'Mobile Number +91 $phone verified via OTP!',
    );
  }

  Future<void> _handleSubmit() async {
    final strings = ref.read(stringsProvider);
    final name = _nameController.text.trim();
    final phone = _cleanPhone;
    final autoNumber = _autoNumberController.text.trim().toUpperCase();
    final upiId = _upiIdController.text.trim();
    final existingUser = ref.read(currentUserProvider);
    final dataSourceMode = ref.read(repositoryDataSourceModeProvider);

    // 1. Name and Phone Validations
    if (name.isEmpty) {
      _showErrorSnackBar(strings.enterFullNameOfficialError);
      return;
    }

    if (!RegExp(r'^\d{10}$').hasMatch(phone)) {
      _showErrorSnackBar(strings.invalidMobileError);
      return;
    }

    final bool matchesAuthenticatedPhone =
        existingUser != null && _normalizePhone(existingUser.phone) == phone;
    final bool hasVerifiedPhone = _isPhoneOtpVerified &&
        (_verifiedPhone == phone || matchesAuthenticatedPhone);

    if (!hasVerifiedPhone) {
      _showErrorSnackBar(strings.verifyPhoneBeforeSubmitError);
      _showOtpVerificationDialog();
      return;
    }

    // Driver Registration Flow
    // Vehicle Number Validation
    if (autoNumber.isEmpty || autoNumber.length < 6) {
      _showErrorSnackBar(strings.enterCompleteVehicleNumberError);
      return;
    }

    final uploadedMap = _uploadedDocuments;

    // 6 Required Documents Validation
    if (uploadedMap.length < 6) {
      final missing = DocumentType.values
          .where((t) => !uploadedMap.containsKey(t))
          .map((t) => t.titleEn)
          .join(', ');
      _showErrorSnackBar(
        'Missing required documents ($missing). All 6 documents must be uploaded.',
      );
      return;
    }

    // Mandatory Document Submission Consent Validation
    if (!_documentConsentGiven) {
      _showErrorSnackBar(strings.pleaseAcceptDocumentConsent);
      return;
    }

    setState(() => _isSubmitting = true);

    // Build complete DriverDocuments object
    final documents = DriverDocuments(
      aadhaarFront: uploadedMap[DocumentType.aadhaarFront],
      aadhaarBack: uploadedMap[DocumentType.aadhaarBack],
      drivingLicenceFront: uploadedMap[DocumentType.drivingLicenceFront],
      drivingLicenceBack: uploadedMap[DocumentType.drivingLicenceBack],
      rcBook: uploadedMap[DocumentType.rcBook],
      driverPhoto: uploadedMap[DocumentType.driverProfilePhoto],
      documentConsentGiven: true,
      consentTimestamp: DateTime.now().toUtc(),
    );

    if (dataSourceMode == RepositoryDataSourceMode.api) {
      try {
        final registeredDriver = await ref
            .read(driverRepositoryProvider.notifier)
            .submitDriverKycRegistrationRemote(
              name: name,
              phone: phone,
              autoNumber: autoNumber,
              upiId: upiId,
              documents: documents,
              serverDocumentIds: _serverDocumentIds,
            );
        if (!mounted) return;
        ref.read(currentDriverProvider.notifier).setDriver(registeredDriver);
        setState(() => _isSubmitting = false);
        _showSuccessSnackBar(strings.submissionSuccess);
        context.go('/driver/pending');
      } on ApiException catch (e) {
        if (!mounted) return;
        setState(() => _isSubmitting = false);
        final msg = e.type == ApiErrorType.backendNotConfigured
            ? strings.kycBackendUnavailableError
            : e.message;
        _showErrorSnackBar(msg);
      } catch (_) {
        if (!mounted) return;
        setState(() => _isSubmitting = false);
        _showErrorSnackBar(strings.kycBackendUnavailableError);
      }
      return;
    }

    // Development mock submission mode only (explicitly gated by dataSourceMode)
    // Prevent duplicate accounts by reusing existing authenticated user if available
    final user = existingUser != null
        ? existingUser.copyWith(role: UserRole.driver, name: name, phone: phone)
        : ref.read(userRepositoryProvider.notifier).register(
              name: name,
              phone: phone,
              role: UserRole.driver,
            );

    ref.read(currentUserProvider.notifier).login(user);

    // Register driver in repository
    final driver = ref.read(driverRepositoryProvider.notifier).registerDriver(
          userId: user.id,
          name: user.name,
          phone: user.phone,
          autoNumber: autoNumber,
          upiId: upiId,
          documents: documents,
        );

    ref.read(currentDriverProvider.notifier).setDriver(driver);

    setState(() => _isSubmitting = false);

    _showSuccessSnackBar(strings.submissionSuccess);

    // Navigate to Pending Approval Status Screen
    context.go('/driver/pending');
  }

  void _showErrorSnackBar(String message) {
    ScaffoldMessenger.of(context).hideCurrentSnackBar();
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(message, style: const TextStyle(fontWeight: FontWeight.w600)),
        backgroundColor: AppColors.error,
        behavior: SnackBarBehavior.floating,
      ),
    );
  }

  void _showSuccessSnackBar(String message) {
    ScaffoldMessenger.of(context).hideCurrentSnackBar();
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(message, style: const TextStyle(fontWeight: FontWeight.bold, color: BrandConfig.textPrimaryBlack)),
        backgroundColor: BrandConfig.accentYellow,
        behavior: SnackBarBehavior.floating,
      ),
    );
  }

  void _showFeedbackSnackBar(String message) {
    ScaffoldMessenger.of(context).hideCurrentSnackBar();
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(message),
        backgroundColor: BrandConfig.textPrimaryBlack,
        behavior: SnackBarBehavior.floating,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final strings = ref.watch(stringsProvider);
    final isMr = strings.isMr;
    final existingUser = ref.watch(currentUserProvider);

    return ResponsiveContainer(
      child: Scaffold(
        backgroundColor: Theme.of(context).scaffoldBackgroundColor,
        appBar: AppBar(
          backgroundColor: Theme.of(context).scaffoldBackgroundColor,
          elevation: 0,
          leading: IconButton(
            icon: Icon(Icons.arrow_back, color: context.textPrimaryAdaptive),
            onPressed: () {
              if (existingUser != null) {
                context.go('/customer/profile');
              } else {
                context.go('/login');
              }
            },
          ),
          title: Text(
            strings.driverRegistrationTitle,
            style: TextStyle(
              color: context.textPrimaryAdaptive,
              fontWeight: FontWeight.bold,
              fontSize: 18,
            ),
          ),
          centerTitle: false,
        ),
        body: SafeArea(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                // Top Branding Banner
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(16),
                  decoration: BoxDecoration(
                    color: BrandConfig.accentYellowLight,
                    borderRadius: BorderRadius.circular(16),
                    border: Border.all(color: BrandConfig.accentYellowDark.withOpacity(0.4)),
                  ),
                  child: Row(
                    children: [
                      const AutoRickshawIcon(size: 44, badgeColor: BrandConfig.accentYellow),
                      const SizedBox(width: 14),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              strings.driverRegistrationTitle,
                              style: const TextStyle(
                                fontSize: 16,
                                fontWeight: FontWeight.w900,
                                color: BrandConfig.textPrimaryBlack,
                              ),
                            ),
                            const SizedBox(height: 3),
                            Text(
                              strings.driverRegistrationSub,
                              style: const TextStyle(fontSize: 12, color: BrandConfig.textSecondary),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 16),

                // Existing User Connected Notice
                if (existingUser != null)
                  Container(
                    margin: const EdgeInsets.only(bottom: 16),
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                    decoration: BoxDecoration(
                      color: context.surfaceAdaptive,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: context.borderAdaptive),
                    ),
                    child: Row(
                      children: [
                        Icon(
                          Icons.account_circle,
                          color: context.isDarkMode
                              ? BrandConfig.accentYellow
                              : BrandConfig.textPrimaryBlack,
                          size: 20,
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            isMr
                                ? 'ग्राहक खाते जोडले: ${existingUser.name} (+91 ${existingUser.phone})'
                                : 'Customer Account Connected: ${existingUser.name} (+91 ${existingUser.phone})',
                            style: TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.bold,
                              color: context.textPrimaryAdaptive,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),

                // 1. Full Name Field
                _buildFieldLabel(strings.fullName, isRequired: true),
                const SizedBox(height: 6),
                TextField(
                  controller: _nameController,
                  style: TextStyle(color: context.textPrimaryAdaptive),
                  decoration: InputDecoration(
                    prefixIcon: const Icon(Icons.person_outline, size: 20),
                    hintText: isMr ? 'पूर्ण नाव' : 'Full Name',
                    hintStyle: TextStyle(
                      fontSize: 13.5,
                      color: context.textMutedAdaptive,
                      fontWeight: FontWeight.normal,
                    ),
                    contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                    filled: true,
                    fillColor: context.surfaceAdaptive,
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide(color: context.borderAdaptive)),
                    enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide(color: context.borderAdaptive)),
                  ),
                ),
                const SizedBox(height: 14),

                // 2. Mobile Phone Number Field with Verify Button
                _buildFieldLabel(strings.mobileNumber, isRequired: true),
                const SizedBox(height: 6),
                TextField(
                  controller: _phoneController,
                  keyboardType: TextInputType.phone,
                  maxLength: 10,
                  inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                  buildCounter: (context, {required currentLength, required isFocused, maxLength}) => null,
                  onChanged: (val) {
                    if (_isPhoneOtpVerified || _verifiedPhone != null) {
                      setState(() {
                        _isPhoneOtpVerified = false;
                        _verifiedPhone = null;
                      });
                    }
                  },
                  decoration: InputDecoration(
                    prefixIcon: const Icon(Icons.phone_android, size: 20),
                    suffixIcon: _isPhoneOtpVerified
                        ? Container(
                            margin: const EdgeInsets.only(right: 8),
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                const Icon(Icons.check_circle, color: AppColors.success, size: 18),
                                const SizedBox(width: 4),
                                Text(
                                  strings.otpVerified,
                                  style: const TextStyle(
                                    color: AppColors.success,
                                    fontWeight: FontWeight.bold,
                                    fontSize: 11.5,
                                  ),
                                ),
                              ],
                            ),
                          )
                        : Padding(
                            padding: const EdgeInsets.fromLTRB(0, 6, 8, 6),
                            child: ElevatedButton(
                              style: ElevatedButton.styleFrom(
                                backgroundColor: BrandConfig.accentYellow,
                                foregroundColor: BrandConfig.textPrimaryBlack,
                                elevation: 0,
                                padding: const EdgeInsets.symmetric(horizontal: 14),
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(8),
                                ),
                              ),
                              onPressed: _showOtpVerificationDialog,
                              child: Text(
                                strings.verify,
                                style: const TextStyle(fontSize: 12, fontWeight: FontWeight.bold),
                              ),
                            ),
                          ),
                    hintText: isMr ? 'मोबाईल नंबर' : 'Mobile Number',
                    hintStyle: TextStyle(
                      fontSize: 13.5,
                      color: context.textMutedAdaptive,
                      fontWeight: FontWeight.normal,
                    ),
                    contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                    filled: true,
                    fillColor: context.surfaceAdaptive,
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide(color: context.borderAdaptive)),
                    enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide(color: context.borderAdaptive)),
                  ),
                ),
                const SizedBox(height: 14),

                // 3. Vehicle Registration Number (Manual Entry, No MH-25 hardcoded prefix)
                  _buildFieldLabel(strings.vehicleNumberManual, isRequired: true),
                  const SizedBox(height: 6),
                  TextField(
                    controller: _autoNumberController,
                    textCapitalization: TextCapitalization.characters,
                    decoration: InputDecoration(
                      prefixIcon: const Icon(Icons.electric_rickshaw_outlined, size: 20),
                      hintText: 'MH-25-AB-1234',
                      hintStyle: TextStyle(
                        fontSize: 13.5,
                        color: context.textMutedAdaptive,
                        fontWeight: FontWeight.normal,
                      ),
                      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                      filled: true,
                      fillColor: context.surfaceAdaptive,
                      border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide(color: context.borderAdaptive)),
                      enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide(color: context.borderAdaptive)),
                    ),
                  ),
                  const SizedBox(height: 14),

                  // 4. UPI ID (Optional)
                  _buildFieldLabel(strings.upiIdOptional, isRequired: false),
                  const SizedBox(height: 6),
                  TextField(
                    controller: _upiIdController,
                    decoration: InputDecoration(
                      prefixIcon: const Icon(Icons.account_balance_wallet_outlined, size: 20),
                      hintText: isMr ? 'UPI ID टाका' : 'Enter UPI ID',
                      hintStyle: TextStyle(
                        fontSize: 13.5,
                        color: context.textMutedAdaptive,
                        fontWeight: FontWeight.normal,
                      ),
                      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                      filled: true,
                      fillColor: context.surfaceAdaptive,
                      border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide(color: context.borderAdaptive)),
                      enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide(color: context.borderAdaptive)),
                    ),
                  ),
                  const SizedBox(height: 20),

                  // Required Document Uploads Section (6 Cards)
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Expanded(
                        child: Text(
                          strings.requiredDocumentsTitle,
                          style: TextStyle(
                            fontSize: 16,
                            fontWeight: FontWeight.bold,
                            color: context.textPrimaryAdaptive,
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                        decoration: BoxDecoration(
                          color: _uploadedCount == 6 ? AppColors.success.withOpacity(0.15) : BrandConfig.accentYellowLight,
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: _uploadedCount == 6 ? AppColors.success : BrandConfig.accentYellowDark),
                        ),
                        child: Text(
                          '$_uploadedCount / 6 ${strings.uploaded}',
                          style: TextStyle(
                            fontSize: 11.5,
                            fontWeight: FontWeight.bold,
                            color: _uploadedCount == 6 ? AppColors.success : BrandConfig.textPrimaryBlack,
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  ClipRRect(
                    borderRadius: BorderRadius.circular(4),
                    child: LinearProgressIndicator(
                      value: _uploadProgress,
                      minHeight: 6,
                      backgroundColor: context.borderAdaptive,
                      valueColor: AlwaysStoppedAnimation<Color>(
                        _uploadedCount == 6 ? AppColors.success : BrandConfig.accentYellowDark,
                      ),
                    ),
                  ),
                  const SizedBox(height: 16),

                  // 6 Document Cards
                  _buildDocumentCard(DocumentType.aadhaarFront, Icons.badge_outlined),
                  const SizedBox(height: 12),
                  _buildDocumentCard(DocumentType.aadhaarBack, Icons.badge_outlined),
                  const SizedBox(height: 12),
                  _buildDocumentCard(DocumentType.drivingLicenceFront, Icons.drive_eta_outlined),
                  const SizedBox(height: 12),
                  _buildDocumentCard(DocumentType.drivingLicenceBack, Icons.drive_eta_outlined),
                  const SizedBox(height: 12),
                  _buildDocumentCard(DocumentType.rcBook, Icons.description_outlined),
                  const SizedBox(height: 12),
                  _buildDocumentCard(DocumentType.driverProfilePhoto, Icons.account_box_outlined),
                  const SizedBox(height: 20),

                  // 7. General Document Submission & Verification Consent Card
                  Container(
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(
                      color: context.surfaceAdaptive,
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(
                        color: _documentConsentGiven ? BrandConfig.accentYellowDark : context.borderAdaptive,
                        width: _documentConsentGiven ? 1.5 : 1.0,
                      ),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Icon(
                              Icons.verified_user_outlined,
                              size: 20,
                              color: context.textPrimaryAdaptive,
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Text(
                                strings.documentConsentTitle,
                                style: TextStyle(
                                  fontSize: 13.5,
                                  fontWeight: FontWeight.bold,
                                  color: context.textPrimaryAdaptive,
                                ),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 10),
                        Container(
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: context.elevatedAdaptive,
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(color: context.borderAdaptive),
                          ),
                          child: Text(
                            strings.documentConsentBody,
                            style: TextStyle(
                              fontSize: 12,
                              height: 1.45,
                              color: context.textSecondaryAdaptive,
                            ),
                          ),
                        ),
                        const SizedBox(height: 12),
                        Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            SizedBox(
                              width: 24,
                              height: 24,
                              child: Checkbox(
                                value: _documentConsentGiven,
                                activeColor: context.isDarkMode
                                    ? BrandConfig.accentYellow
                                    : BrandConfig.textPrimaryBlack,
                                checkColor: context.isDarkMode
                                    ? BrandConfig.textPrimaryBlack
                                    : BrandConfig.accentYellow,
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(4),
                                ),
                                onChanged: (val) => setState(() => _documentConsentGiven = val ?? false),
                              ),
                            ),
                            const SizedBox(width: 10),
                            Expanded(
                              child: InkWell(
                                onTap: () => setState(() => _documentConsentGiven = !_documentConsentGiven),
                                child: Text(
                                  strings.documentConsentCheckbox,
                                  style: TextStyle(
                                    fontSize: 12,
                                    fontWeight: FontWeight.w600,
                                    height: 1.4,
                                    color: context.textPrimaryAdaptive,
                                  ),
                                ),
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),

                const SizedBox(height: 24),

                // Final Submission Button
                PrimaryButton(
                  text: strings.submitForVerification,
                  onClick: _isSubmitting ? () {} : _handleSubmit,
                ),
                const SizedBox(height: 16),

                // Login Link if not authenticated
                if (existingUser == null)
                  Center(
                    child: TextButton(
                      onPressed: () => context.go('/login'),
                      child: Text(
                        "Already have an account? ${strings.login}",
                        style: TextStyle(
                          color: context.textPrimaryAdaptive,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                    ),
                  ),
                const SizedBox(height: 24),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildFieldLabel(String label, {required bool isRequired}) {
    return Builder(
      builder: (context) => Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Flexible(
            child: Text(
              label,
              style: TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.bold,
                color: context.textPrimaryAdaptive,
              ),
            ),
          ),
          if (isRequired) ...[
            const SizedBox(width: 4),
            const Text('*', style: TextStyle(color: AppColors.error, fontWeight: FontWeight.bold)),
          ],
        ],
      ),
    );
  }

  Widget _buildDocumentCard(DocumentType docType, IconData defaultIcon) {
    final strings = ref.watch(stringsProvider);
    final isMr = strings.isMr;
    final docState =
        _documentStates[docType] ?? KycDocumentUploadState(type: docType);
    final uploadedDoc = docState.uploadedDocument;
    final isUploaded = docState.isUploaded && uploadedDoc != null;
    final isUploading = docState.isUploading;
    final hasError = docState.hasError;

    final title = isMr ? docType.titleMr : docType.titleEn;

    final String statusBadgeLabel;
    final Color statusBadgeColor;
    switch (docState.status) {
      case KycUploadStatus.uploaded:
        statusBadgeLabel = strings.uploaded;
        statusBadgeColor = AppColors.success;
      case KycUploadStatus.uploading:
        statusBadgeLabel = strings.docUploadingStatus;
        statusBadgeColor = BrandConfig.accentYellowDark;
      case KycUploadStatus.selected:
        statusBadgeLabel = strings.docSelectedStatus;
        statusBadgeColor = BrandConfig.accentYellowDark;
      case KycUploadStatus.retryAvailable:
        statusBadgeLabel = strings.docRetryAvailableStatus;
        statusBadgeColor = AppColors.error;
      case KycUploadStatus.failed:
        statusBadgeLabel = strings.docUploadFailedStatus;
        statusBadgeColor = AppColors.error;
      case KycUploadStatus.notSelected:
        statusBadgeLabel = strings.requiredField;
        statusBadgeColor = AppColors.error;
    }

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      decoration: BoxDecoration(
        color: isUploaded
            ? AppColors.success.withOpacity(context.isDarkMode ? 0.14 : 0.04)
            : hasError
                ? AppColors.error.withOpacity(context.isDarkMode ? 0.12 : 0.04)
                : context.surfaceAdaptive,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(
          color: isUploaded
              ? AppColors.success
              : hasError
                  ? AppColors.error
                  : context.borderAdaptive,
          width: (isUploaded || hasError) ? 1.5 : 1.0,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                width: 36,
                height: 36,
                decoration: BoxDecoration(
                  color: isUploaded
                      ? AppColors.success.withOpacity(0.12)
                      : hasError
                          ? AppColors.error.withOpacity(0.12)
                          : context.elevatedAdaptive,
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Icon(
                  isUploaded
                      ? Icons.check_circle_outline
                      : hasError
                          ? Icons.error_outline
                          : defaultIcon,
                  color: isUploaded
                      ? AppColors.success
                      : hasError
                          ? AppColors.error
                          : context.textPrimaryAdaptive,
                  size: 20,
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  title,
                  style: TextStyle(
                    fontWeight: FontWeight.bold,
                    fontSize: 13,
                    color: context.textPrimaryAdaptive,
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2.5),
                decoration: BoxDecoration(
                  color: statusBadgeColor.withOpacity(
                    docState.status == KycUploadStatus.notSelected ? 0.08 : 0.14,
                  ),
                  borderRadius: BorderRadius.circular(6),
                ),
                child: Text(
                  statusBadgeLabel,
                  style: TextStyle(
                    fontSize: 10,
                    fontWeight: FontWeight.bold,
                    color: statusBadgeColor,
                  ),
                ),
              ),
            ],
          ),

          if (isUploading) ...[
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(6),
                    child: LinearProgressIndicator(
                      value: docState.progress,
                      minHeight: 5,
                      backgroundColor: context.borderAdaptive,
                      valueColor: const AlwaysStoppedAnimation<Color>(
                        BrandConfig.accentYellow,
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                TextButton(
                  style: TextButton.styleFrom(
                    minimumSize: Size.zero,
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                    tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                  ),
                  onPressed: () => _cancelDocumentUpload(docType),
                  child: Text(
                    strings.cancelUpload,
                    style: const TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.bold,
                      color: AppColors.error,
                    ),
                  ),
                ),
              ],
            ),
          ],

          if (hasError && docState.errorMessage != null) ...[
            const SizedBox(height: 10),
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: context.elevatedAdaptive,
                borderRadius: BorderRadius.circular(8),
                border: Border.all(color: AppColors.error.withOpacity(0.6)),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    docState.errorMessage!,
                    style: const TextStyle(
                      fontSize: 11.5,
                      color: AppColors.error,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  if (docState.canRetry) ...[
                    const SizedBox(height: 8),
                    Align(
                      alignment: Alignment.centerRight,
                      child: OutlinedButton.icon(
                        style: OutlinedButton.styleFrom(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 10,
                            vertical: 6,
                          ),
                          side: const BorderSide(
                            color: BrandConfig.accentYellowDark,
                          ),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(8),
                          ),
                        ),
                        onPressed: () => _retryDocumentUpload(docType),
                        icon: Icon(
                          Icons.refresh,
                          size: 14,
                          color: context.isDarkMode
                              ? BrandConfig.accentYellow
                              : BrandConfig.textPrimaryBlack,
                        ),
                        label: Text(
                          strings.retryUpload,
                          style: TextStyle(
                            fontSize: 11.5,
                            fontWeight: FontWeight.bold,
                            color: context.isDarkMode
                                ? BrandConfig.accentYellow
                                : BrandConfig.textPrimaryBlack,
                          ),
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ],

          if (isUploaded) ...[
            const SizedBox(height: 10),
            Container(
              padding: const EdgeInsets.all(8),
              decoration: BoxDecoration(
                color: context.elevatedAdaptive,
                borderRadius: BorderRadius.circular(8),
                border: Border.all(color: context.borderAdaptive),
              ),
              child: Row(
                children: [
                  if (uploadedDoc.bytes != null)
                    ClipRRect(
                      borderRadius: BorderRadius.circular(4),
                      child: Image.memory(
                        uploadedDoc.bytes!,
                        width: 40,
                        height: 40,
                        fit: BoxFit.cover,
                      ),
                    ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          uploadedDoc.fileName,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 11.5,
                            fontWeight: FontWeight.bold,
                            color: context.textPrimaryAdaptive,
                          ),
                        ),
                        const SizedBox(height: 1),
                        Text(
                          '${uploadedDoc.formattedSize} • ${docState.isServerConfirmed ? strings.docAwaitingVerification : strings.docLocalPreviewStaged}',
                          style: TextStyle(fontSize: 10, color: context.textMutedAdaptive),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 8),
            Row(
              children: [
                Expanded(
                  child: OutlinedButton.icon(
                    style: OutlinedButton.styleFrom(
                      padding: const EdgeInsets.symmetric(vertical: 6),
                      side: BorderSide(color: context.borderAdaptive),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                    ),
                    onPressed: () => _showEnlargedPreview(uploadedDoc),
                    icon: Icon(Icons.visibility_outlined, size: 15, color: context.textPrimaryAdaptive),
                    label: Text(
                      strings.preview,
                      style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.bold, color: context.textPrimaryAdaptive),
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: OutlinedButton.icon(
                    style: OutlinedButton.styleFrom(
                      padding: const EdgeInsets.symmetric(vertical: 6),
                      side: const BorderSide(color: BrandConfig.accentYellowDark),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                    ),
                    onPressed: () => _showSourcePickerModal(docType),
                    icon: Icon(
                      Icons.sync,
                      size: 15,
                      color: context.isDarkMode ? BrandConfig.accentYellow : BrandConfig.textPrimaryBlack,
                    ),
                    label: Text(
                      strings.replace,
                      style: TextStyle(
                        fontSize: 11.5,
                        fontWeight: FontWeight.bold,
                        color: context.isDarkMode ? BrandConfig.accentYellow : BrandConfig.textPrimaryBlack,
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 6),
                IconButton(
                  onPressed: () => _removeDocument(docType),
                  icon: const Icon(Icons.delete_outline, size: 18, color: AppColors.error),
                  tooltip: strings.remove,
                  visualDensity: VisualDensity.compact,
                ),
              ],
            ),
          ] else if (!isUploading) ...[
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(
                  child: ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: BrandConfig.accentYellow,
                      foregroundColor: BrandConfig.textPrimaryBlack,
                      elevation: 0,
                      padding: const EdgeInsets.symmetric(vertical: 8),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                    ),
                    onPressed: () => _pickDocumentImage(docType, ImageSource.camera),
                    icon: const Icon(Icons.camera_alt_outlined, size: 16),
                    label: Text(strings.camera, style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.bold)),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: OutlinedButton.icon(
                    style: OutlinedButton.styleFrom(
                      padding: const EdgeInsets.symmetric(vertical: 8),
                      side: BorderSide(color: context.borderAdaptive),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                    ),
                    onPressed: () => _pickDocumentImage(docType, ImageSource.gallery),
                    icon: Icon(Icons.photo_library_outlined, size: 16, color: context.textPrimaryAdaptive),
                    label: Text(
                      strings.gallery,
                      style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.bold, color: context.textPrimaryAdaptive),
                    ),
                  ),
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }

  void _showSourcePickerModal(DocumentType docType) {
    final strings = ref.read(stringsProvider);
    showModalBottomSheet(
      context: context,
      backgroundColor: Colors.transparent,
      builder: (ctx) => Container(
        decoration: BoxDecoration(
          color: ctx.surfaceAdaptive,
          borderRadius: const BorderRadius.vertical(top: Radius.circular(20)),
        ),
        padding: const EdgeInsets.fromLTRB(20, 16, 20, 28),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Center(
              child: Container(
                width: 40,
                height: 4,
                decoration: BoxDecoration(color: ctx.borderAdaptive, borderRadius: BorderRadius.circular(2)),
              ),
            ),
            const SizedBox(height: 14),
            Text(
              'Select Image Source • ${docType.titleEn}',
              style: TextStyle(
                fontSize: 15,
                fontWeight: FontWeight.bold,
                color: ctx.textPrimaryAdaptive,
              ),
            ),
            const SizedBox(height: 16),
            Row(
              children: [
                Expanded(
                  child: ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: BrandConfig.accentYellow,
                      foregroundColor: BrandConfig.textPrimaryBlack,
                      padding: const EdgeInsets.symmetric(vertical: 12),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                    ),
                    onPressed: () {
                      Navigator.pop(ctx);
                      _pickDocumentImage(docType, ImageSource.camera);
                    },
                    icon: const Icon(Icons.camera_alt),
                    label: Text(strings.camera, style: const TextStyle(fontWeight: FontWeight.bold)),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: OutlinedButton.icon(
                    style: OutlinedButton.styleFrom(
                      padding: const EdgeInsets.symmetric(vertical: 12),
                      side: BorderSide(color: ctx.borderAdaptive),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                    ),
                    onPressed: () {
                      Navigator.pop(ctx);
                      _pickDocumentImage(docType, ImageSource.gallery);
                    },
                    icon: Icon(Icons.photo_library, color: ctx.textPrimaryAdaptive),
                    label: Text(
                      strings.gallery,
                      style: TextStyle(fontWeight: FontWeight.bold, color: ctx.textPrimaryAdaptive),
                    ),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class _RegisterOtpSheet extends ConsumerStatefulWidget {
  final String phone;
  final int resendCooldownSeconds;
  final int otpExpirySeconds;
  final int maxOtpAttempts;
  final Future<RegistrationOtpSendStatus> Function(String phone)? onSendOtp;
  final Future<RegistrationOtpVerificationStatus> Function(
    String phone,
    String otp,
  )? onVerifyOtp;

  const _RegisterOtpSheet({
    required this.phone,
    required this.resendCooldownSeconds,
    required this.otpExpirySeconds,
    required this.maxOtpAttempts,
    this.onSendOtp,
    this.onVerifyOtp,
  });

  @override
  ConsumerState<_RegisterOtpSheet> createState() => _RegisterOtpSheetState();
}

class _RegisterOtpSheetState extends ConsumerState<_RegisterOtpSheet> {
  final _otpController = TextEditingController();

  Timer? _resendTimer;
  Timer? _expiryTimer;
  int _resendSecondsRemaining = 0;
  int _otpExpirySecondsRemaining = 0;
  bool _otpSent = false;
  bool _otpExpired = false;
  int _otpAttempts = 0;
  bool _isSending = false;
  bool _isVerifying = false;
  bool _isUnavailable = false;
  String? _inlineError;

  @override
  void initState() {
    super.initState();
    _dispatchOtp(isResend: false);
  }

  @override
  void dispose() {
    _cancelTimers();
    _otpController.dispose();
    super.dispose();
  }

  void _cancelTimers() {
    _resendTimer?.cancel();
    _resendTimer = null;
    _expiryTimer?.cancel();
    _expiryTimer = null;
  }

  bool get _isRetryLimitExhausted => _otpAttempts >= widget.maxOtpAttempts;

  String _formatCountdown(int totalSeconds) {
    final mins = totalSeconds ~/ 60;
    final secs = totalSeconds % 60;
    return '${mins.toString().padLeft(2, '0')}:${secs.toString().padLeft(2, '0')}';
  }

  void _startOtpTimers() {
    _cancelTimers();
    _resendSecondsRemaining = widget.resendCooldownSeconds;
    _otpExpirySecondsRemaining = widget.otpExpirySeconds;
    _otpExpired = widget.otpExpirySeconds <= 0;

    if (_resendSecondsRemaining > 0) {
      _resendTimer = Timer.periodic(const Duration(seconds: 1), (timer) {
        if (!mounted) {
          timer.cancel();
          return;
        }
        if (_resendSecondsRemaining <= 1) {
          timer.cancel();
          setState(() => _resendSecondsRemaining = 0);
        } else {
          setState(() => _resendSecondsRemaining--);
        }
      });
    }

    if (_otpExpirySecondsRemaining > 0) {
      _expiryTimer = Timer.periodic(const Duration(seconds: 1), (timer) {
        if (!mounted) {
          timer.cancel();
          return;
        }
        if (_otpExpirySecondsRemaining <= 1) {
          timer.cancel();
          final strings = ref.read(stringsProvider);
          setState(() {
            _otpExpirySecondsRemaining = 0;
            _otpExpired = true;
            _inlineError = strings.otpExpiredError;
          });
        } else {
          setState(() => _otpExpirySecondsRemaining--);
        }
      });
    }
  }

  Future<void> _dispatchOtp({required bool isResend}) async {
    final strings = ref.read(stringsProvider);

    if (widget.onVerifyOtp == null) {
      _cancelTimers();
      setState(() {
        _isSending = false;
        _otpSent = false;
        _isUnavailable = true;
        _inlineError = strings.otpVerificationUnavailableError;
      });
      return;
    }

    if (widget.onSendOtp == null) {
      _otpController.clear();
      setState(() {
        _isSending = false;
        _isUnavailable = false;
        _otpSent = true;
        _otpAttempts = 0;
        _otpExpired = false;
        _inlineError = null;
        _startOtpTimers();
      });
      return;
    }

    setState(() {
      _isSending = true;
      _isUnavailable = false;
      _inlineError = null;
    });

    RegistrationOtpSendStatus sendStatus;
    try {
      sendStatus = await widget.onSendOtp!(widget.phone);
    } catch (_) {
      sendStatus = RegistrationOtpSendStatus.networkError;
    }

    if (!mounted) return;

    switch (sendStatus) {
      case RegistrationOtpSendStatus.sent:
        _otpController.clear();
        setState(() {
          _isSending = false;
          _isUnavailable = false;
          _otpSent = true;
          _otpAttempts = 0;
          _otpExpired = false;
          _inlineError = null;
          _startOtpTimers();
        });
        break;
      case RegistrationOtpSendStatus.failed:
        setState(() {
          _isSending = false;
          if (!isResend) _otpSent = false;
          _inlineError = strings.otpSendFailedError;
        });
        break;
      case RegistrationOtpSendStatus.networkError:
        setState(() {
          _isSending = false;
          if (!isResend) _otpSent = false;
          _inlineError = strings.otpNetworkError;
        });
        break;
      case RegistrationOtpSendStatus.unavailable:
        _cancelTimers();
        setState(() {
          _isSending = false;
          _otpSent = false;
          _isUnavailable = true;
          _inlineError = strings.otpVerificationUnavailableError;
        });
        break;
    }
  }

  Future<void> _handleConfirmOtp() async {
    if (_isVerifying || _isSending) return;
    final strings = ref.read(stringsProvider);

    if (_isUnavailable || widget.onVerifyOtp == null) {
      setState(() {
        _isUnavailable = true;
        _inlineError = strings.otpVerificationUnavailableError;
      });
      return;
    }

    if (!_otpSent) {
      setState(() => _inlineError = strings.otpSendFailedError);
      return;
    }

    if (_otpExpired || _otpExpirySecondsRemaining <= 0) {
      setState(() {
        _otpExpired = true;
        _inlineError = strings.otpExpiredError;
      });
      return;
    }

    if (_isRetryLimitExhausted) {
      setState(() {
        _inlineError = strings.otpRetryLimitExhaustedError;
      });
      return;
    }

    final otp = _otpController.text.trim().toUpperCase();
    if (!RegExp(r'^[A-Z]{6}$').hasMatch(otp)) {
      setState(() => _inlineError = strings.invalidOtpFormatError);
      return;
    }

    setState(() {
      _isVerifying = true;
      _inlineError = null;
    });

    RegistrationOtpVerificationStatus verificationStatus;
    try {
      verificationStatus = await widget.onVerifyOtp!(widget.phone, otp);
    } catch (_) {
      verificationStatus = RegistrationOtpVerificationStatus.networkError;
    }

    if (!mounted) return;

    switch (verificationStatus) {
      case RegistrationOtpVerificationStatus.verified:
        _cancelTimers();
        Navigator.pop(context, true);
        return;
      case RegistrationOtpVerificationStatus.incorrectOtp:
        setState(() {
          _isVerifying = false;
          _otpAttempts += 1;
          final remaining = widget.maxOtpAttempts - _otpAttempts;
          _inlineError = remaining > 0
              ? strings.incorrectOtpAttemptsRemaining(remaining)
              : strings.otpRetryLimitExhaustedError;
        });
        return;
      case RegistrationOtpVerificationStatus.expired:
        _expiryTimer?.cancel();
        setState(() {
          _isVerifying = false;
          _otpExpired = true;
          _otpExpirySecondsRemaining = 0;
          _inlineError = strings.otpExpiredError;
        });
        return;
      case RegistrationOtpVerificationStatus.retryLimitExhausted:
        setState(() {
          _isVerifying = false;
          _otpAttempts = widget.maxOtpAttempts;
          _inlineError = strings.otpRetryLimitExhaustedError;
        });
        return;
      case RegistrationOtpVerificationStatus.networkError:
        setState(() {
          _isVerifying = false;
          _inlineError = strings.otpNetworkError;
        });
        return;
      case RegistrationOtpVerificationStatus.unavailable:
        _cancelTimers();
        setState(() {
          _isVerifying = false;
          _otpSent = false;
          _isUnavailable = true;
          _inlineError = strings.otpVerificationUnavailableError;
        });
        return;
    }
  }

  Widget _buildStatusBanner(
    BuildContext context,
    AppStrings strings,
    String message,
  ) {
    final isDark = context.isDarkMode;
    final Color bg = isDark ? const Color(0xFF2D1618) : const Color(0xFFFDECEA);
    final Color fg = isDark ? const Color(0xFFFFB4AB) : const Color(0xFFB71C1C);
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(
          color: AppColors.error.withValues(alpha: isDark ? 0.55 : 0.4),
        ),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(
            _isUnavailable
                ? Icons.cloud_off_outlined
                : Icons.error_outline_rounded,
            size: 17,
            color: fg,
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              message,
              style: TextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w600,
                color: fg,
              ),
            ),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final strings = ref.watch(stringsProvider);
    final isDark = context.isDarkMode;

    final String subtitleText;
    if (_isUnavailable) {
      subtitleText = strings.otpVerificationUnavailableTitle;
    } else if (_isSending && !_otpSent) {
      subtitleText = '${strings.sendingOtpToNotice} +91 ${widget.phone}';
    } else if (_otpSent) {
      subtitleText = '${strings.otpSentToNotice} +91 ${widget.phone}';
    } else {
      subtitleText = '+91 ${widget.phone}';
    }

    final bool canEditOtp = !_isUnavailable &&
        _otpSent &&
        !_isSending &&
        !_isVerifying &&
        !_otpExpired &&
        !_isRetryLimitExhausted;

    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: Container(
        decoration: BoxDecoration(
          color: context.surfaceAdaptive,
          borderRadius: const BorderRadius.vertical(top: Radius.circular(24)),
        ),
        padding: const EdgeInsets.fromLTRB(24, 20, 24, 32),
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Center(
                child: Container(
                  width: 44,
                  height: 4,
                  decoration: BoxDecoration(
                    color: context.borderAdaptive,
                    borderRadius: BorderRadius.circular(2),
                  ),
                ),
              ),
              const SizedBox(height: 16),
              Row(
                children: [
                  Container(
                    padding: const EdgeInsets.all(8),
                    decoration: BoxDecoration(
                      color: _isUnavailable
                          ? AppColors.error.withValues(alpha: 0.14)
                          : BrandConfig.accentYellow.withValues(alpha: 0.2),
                      shape: BoxShape.circle,
                    ),
                    child: Icon(
                      _isUnavailable
                          ? Icons.phonelink_erase_outlined
                          : Icons.mark_email_read_outlined,
                      color: _isUnavailable
                          ? (isDark ? const Color(0xFFFFB4AB) : AppColors.error)
                          : (isDark
                              ? BrandConfig.accentYellow
                              : BrandConfig.textPrimaryBlack),
                      size: 22,
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          strings.verifyOtp,
                          style: TextStyle(
                            fontSize: 18,
                            fontWeight: FontWeight.bold,
                            color: context.textPrimaryAdaptive,
                          ),
                        ),
                        Text(
                          subtitleText,
                          style: TextStyle(
                            fontSize: 12,
                            color: context.textSecondaryAdaptive,
                          ),
                        ),
                      ],
                    ),
                  ),
                  IconButton(
                    icon: Icon(Icons.close, color: context.textSecondaryAdaptive),
                    tooltip: strings.closeText,
                    onPressed:
                        _isVerifying ? null : () => Navigator.pop(context, false),
                  ),
                ],
              ),
              if (_otpSent && !_isUnavailable) ...[
                const SizedBox(height: 10),
                Align(
                  alignment: Alignment.centerRight,
                  child: Container(
                    padding:
                        const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                    decoration: BoxDecoration(
                      color: _otpExpired
                          ? (isDark
                              ? const Color(0xFF3E1C1F)
                              : const Color(0xFFFDECEA))
                          : context.elevatedAdaptive,
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(
                        color: _otpExpired
                            ? AppColors.error.withValues(alpha: 0.5)
                            : context.borderAdaptive,
                      ),
                    ),
                    child: Text(
                      _otpExpired
                          ? strings.otpExpiredBadge
                          : strings.otpExpiresIn(
                              _formatCountdown(_otpExpirySecondsRemaining),
                            ),
                      style: TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w700,
                        color: _otpExpired
                            ? (isDark
                                ? const Color(0xFFFFB4AB)
                                : const Color(0xFFB71C1C))
                            : context.textSecondaryAdaptive,
                      ),
                    ),
                  ),
                ),
              ],
              const SizedBox(height: 16),
              if (!_isUnavailable) ...[
                TextField(
                  controller: _otpController,
                  keyboardType: TextInputType.text,
                  textCapitalization: TextCapitalization.characters,
                  autocorrect: false,
                  enableSuggestions: false,
                  enabled: canEditOtp,
                  maxLength: 6,
                  textAlign: TextAlign.center,
                  inputFormatters: [
                    FilteringTextInputFormatter.allow(RegExp(r'[a-zA-Z]')),
                    TextInputFormatter.withFunction(
                      (oldValue, newValue) => newValue.copyWith(
                        text: newValue.text.toUpperCase(),
                      ),
                    ),
                  ],
                  onChanged: (_) {
                    if (_inlineError != null &&
                        !_otpExpired &&
                        !_isRetryLimitExhausted) {
                      setState(() => _inlineError = null);
                    }
                  },
                  style: TextStyle(
                    fontSize: 24,
                    fontWeight: FontWeight.bold,
                    letterSpacing: 6,
                    color: context.textPrimaryAdaptive,
                  ),
                  decoration: InputDecoration(
                    counterText: '',
                    hintText: '••••••',
                    hintStyle: TextStyle(
                      color: context.textMutedAdaptive,
                      letterSpacing: 6,
                    ),
                    filled: true,
                    fillColor: context.elevatedAdaptive,
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(12),
                      borderSide: BorderSide(color: context.borderAdaptive),
                    ),
                    enabledBorder: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(12),
                      borderSide: BorderSide(color: context.borderAdaptive),
                    ),
                  ),
                ),
              ],
              if (_inlineError != null) ...[
                const SizedBox(height: 12),
                _buildStatusBanner(context, strings, _inlineError!),
              ],
              if (!_isUnavailable) ...[
                const SizedBox(height: 8),
                Align(
                  alignment: Alignment.centerRight,
                  child: TextButton(
                    onPressed: (_isSending ||
                            _isVerifying ||
                            (_otpSent && _resendSecondsRemaining > 0))
                        ? null
                        : () => _dispatchOtp(isResend: _otpSent),
                    child: Text(
                      !_otpSent
                          ? strings.retrySendOtpText
                          : (_resendSecondsRemaining > 0
                              ? strings.resendOtpIn(_resendSecondsRemaining)
                              : strings.resendOtpText),
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.bold,
                        color: (_isSending ||
                                _isVerifying ||
                                (_otpSent && _resendSecondsRemaining > 0))
                            ? context.textMutedAdaptive
                            : (isDark
                                ? BrandConfig.accentYellow
                                : BrandConfig.textPrimaryBlack),
                      ),
                    ),
                  ),
                ),
              ],
              const SizedBox(height: 14),
              PrimaryButton(
                text:
                    _isVerifying ? strings.verifyingOtpText : strings.confirmOtp,
                isLoading: _isVerifying,
                enabled: canEditOtp,
                onClick: canEditOtp ? _handleConfirmOtp : null,
              ),
              if (_isUnavailable) ...[
                const SizedBox(height: 10),
                SecondaryButton(
                  text: strings.closeText,
                  onClick: () => Navigator.pop(context, false),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
