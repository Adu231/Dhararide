import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../data/models/cancellation_reason.dart';
import '../../data/models/enums.dart';
import '../../data/models/notification_model.dart';
import '../../data/models/ride_model.dart';
import '../../data/repositories/ride_repository.dart';
import '../../data/session/session_manager.dart';
import '../brand/brand_config.dart';
import '../services/local_notification_service.dart';
import '../theme/app_colors.dart';

class CancellationSelection {
  final CancellationReasonOption option;
  final String? note;

  const CancellationSelection({
    required this.option,
    this.note,
  });

  String get displayReasonEn =>
      note != null && note!.isNotEmpty ? '${option.labelEn} ($note)' : option.labelEn;

  String get displayReasonMr =>
      note != null && note!.isNotEmpty ? '${option.labelMr} ($note)' : option.labelMr;
}

/// Shows the mandatory role-specific ride cancellation dialog.
/// Returns [CancellationSelection] if cancellation was confirmed and executed,
/// or `null` if the user tapped "Go Back".
Future<CancellationSelection?> showCancelRideDialog({
  required BuildContext context,
  required WidgetRef ref,
  RideModel? ride,
  UserRole? fallbackRole,
  bool executeRepositoryCancel = true,
}) {
  return showDialog<CancellationSelection>(
    context: context,
    barrierDismissible: false,
    builder: (_) => _CancelRideDialog(
      ref: ref,
      ride: ride,
      fallbackRole: fallbackRole,
      executeRepositoryCancel: executeRepositoryCancel,
    ),
  );
}

class _CancelRideDialog extends StatefulWidget {
  final WidgetRef ref;
  final RideModel? ride;
  final UserRole? fallbackRole;
  final bool executeRepositoryCancel;

  const _CancelRideDialog({
    required this.ref,
    this.ride,
    this.fallbackRole,
    required this.executeRepositoryCancel,
  });

  @override
  State<_CancelRideDialog> createState() => _CancelRideDialogState();
}

class _CancelRideDialogState extends State<_CancelRideDialog> {
  CancellationReasonOption? _selectedOption;
  final TextEditingController _otherController = TextEditingController();
  String? _validationError;
  bool _isConfirmationStep = false;
  bool _isSubmitting = false;

  @override
  void dispose() {
    _otherController.dispose();
    super.dispose();
  }

  bool get _isSelectionValid {
    if (_selectedOption == null) return false;
    if (_selectedOption!.isOther && _otherController.text.trim().isEmpty) {
      return false;
    }
    return true;
  }

  void _proceedToConfirmStep(bool isMr) {
    if (_selectedOption == null) {
      setState(() {
        _validationError = isMr
            ? 'कृपया रद्द करण्याचे एक कारण निवडा.'
            : 'Please select a cancellation reason.';
      });
      return;
    }
    if (_selectedOption!.isOther && _otherController.text.trim().isEmpty) {
      setState(() {
        _validationError = isMr
            ? 'कृपया इतर कारण स्पष्ट करा.'
            : 'Please enter your cancellation reason.';
      });
      return;
    }
    setState(() {
      _validationError = null;
      _isConfirmationStep = true;
    });
  }

  Future<void> _confirmCancellation() async {
    if (_isSubmitting || _selectedOption == null) return;
    setState(() => _isSubmitting = true);

    final user = widget.ref.read(currentUserProvider);
    final isMr = widget.ref.read(stringsProvider).isMr;
    // Derive actor role strictly from authenticated session first
    final actorRole = user?.role ?? widget.fallbackRole ?? UserRole.customer;
    final note = _selectedOption!.isOther ? _otherController.text.trim() : null;
    final selection = CancellationSelection(option: _selectedOption!, note: note);

    if (widget.executeRepositoryCancel) {
      final repoNotifier = widget.ref.read(rideRepositoryProvider.notifier);
      final targetRide = widget.ride ?? widget.ref.read(rideRepositoryProvider).activeRide;
      if (targetRide != null) {
        repoNotifier.selectActiveRide(targetRide);
      }

      final success = repoNotifier.cancelActiveRide(
        _selectedOption!.labelEn,
        userId: user?.id,
        role: actorRole,
        userName: user?.name,
        userPhone: user?.phone,
        reasonCode: _selectedOption!.code,
        note: note,
      );

      if (success && targetRide != null) {
        _notifyOtherParticipant(
          ride: targetRide,
          actorRole: actorRole,
          selection: selection,
          isMr: isMr,
        );
      }
    }

    if (mounted) {
      Navigator.of(context).pop(selection);
    }
  }

  void _notifyOtherParticipant({
    required RideModel ride,
    required UserRole actorRole,
    required CancellationSelection selection,
    required bool isMr,
  }) {
    try {
      final recipientRole =
          actorRole == UserRole.driver ? UserRole.customer : UserRole.driver;
      final notif = NotificationModel(
        id: 'notif_cancel_${ride.id}_${DateTime.now().millisecondsSinceEpoch}',
        type: NotificationType.rideCancelled,
        titleEn: 'Ride Cancelled',
        titleMr: 'राइड रद्द झाली',
        bodyEn: 'Reason: ${selection.displayReasonEn}',
        bodyMr: 'कारण: ${selection.displayReasonMr}',
        rideId: ride.id,
        driverName: ride.driverName,
        driverPhone: ride.driverPhone,
        autoNumber: ride.autoNumber,
        pickupAddress: ride.pickup.placeName,
        destinationAddress: ride.destination.placeName,
        cancelReason: selection.displayReasonEn,
        cancelReasonMr: selection.displayReasonMr,
      );
      widget.ref.read(localNotificationServiceProvider).showNotificationForModel(
            notif,
            userRole: recipientRole,
            isMr: isMr,
          );
    } catch (_) {
      // Notification failure should never block ride cancellation
    }
  }

  @override
  Widget build(BuildContext context) {
    final isMr = widget.ref.watch(stringsProvider).isMr;
    final user = widget.ref.watch(currentUserProvider);
    final actorRole = user?.role ?? widget.fallbackRole ?? UserRole.customer;
    final reasons = CancellationReasons.forRole(actorRole);

    final theme = Theme.of(context);
    final isDark = theme.brightness == Brightness.dark;
    final dialogBg = isDark ? AppColors.darkSurface : Colors.white;
    final onSurface = theme.colorScheme.onSurface;
    final secondaryText =
        isDark ? AppColors.darkTextSecondary : AppColors.textSecondary;
    final borderColor = isDark ? AppColors.darkBorder : AppColors.border;

    return AlertDialog(
      backgroundColor: dialogBg,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
      titlePadding: const EdgeInsets.fromLTRB(20, 20, 20, 8),
      contentPadding: const EdgeInsets.fromLTRB(20, 8, 20, 12),
      actionsPadding: const EdgeInsets.fromLTRB(20, 4, 20, 16),
      title: Row(
        children: [
          Container(
            padding: const EdgeInsets.all(8),
            decoration: BoxDecoration(
              color: AppColors.error.withValues(alpha: 0.12),
              borderRadius: BorderRadius.circular(10),
            ),
            child: const Icon(
              Icons.cancel_outlined,
              color: AppColors.error,
              size: 20,
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              _isConfirmationStep
                  ? (isMr ? 'रद्द करण्याची अंतिम पुष्टी' : 'Confirm Cancellation')
                  : (isMr ? 'राइड का रद्द करत आहात?' : 'Reason for Cancellation'),
              style: TextStyle(
                fontWeight: FontWeight.w800,
                fontSize: 16,
                color: onSurface,
              ),
            ),
          ),
        ],
      ),
      content: SizedBox(
        width: double.maxFinite,
        child: _isConfirmationStep
            ? _buildConfirmationView(
                isMr: isMr,
                isDark: isDark,
                onSurface: onSurface,
                secondaryText: secondaryText,
                borderColor: borderColor,
              )
            : _buildReasonSelectionView(
                reasons: reasons,
                isMr: isMr,
                isDark: isDark,
                onSurface: onSurface,
                secondaryText: secondaryText,
                borderColor: borderColor,
              ),
      ),
      actions: [
        TextButton(
          onPressed: _isSubmitting
              ? null
              : () {
                  if (_isConfirmationStep) {
                    setState(() => _isConfirmationStep = false);
                  } else {
                    Navigator.of(context).pop(null);
                  }
                },
          child: Text(
            isMr ? 'मागे जा' : 'Go Back',
            style: TextStyle(
              fontWeight: FontWeight.bold,
              color: secondaryText,
            ),
          ),
        ),
        ElevatedButton(
          style: ElevatedButton.styleFrom(
            backgroundColor: AppColors.error,
            foregroundColor: Colors.white,
            disabledBackgroundColor: AppColors.error.withValues(alpha: 0.35),
            disabledForegroundColor: Colors.white70,
            elevation: 0,
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(10),
            ),
          ),
          onPressed: _isSubmitting
              ? null
              : () {
                  if (_isConfirmationStep) {
                    _confirmCancellation();
                  } else if (_isSelectionValid) {
                    _proceedToConfirmStep(isMr);
                  } else {
                    _proceedToConfirmStep(isMr);
                  }
                },
          child: _isSubmitting
              ? const SizedBox(
                  width: 16,
                  height: 16,
                  child: CircularProgressIndicator(
                    strokeWidth: 2,
                    color: Colors.white,
                  ),
                )
              : Text(
                  isMr ? 'रद्द करण्याची पुष्टी करा' : 'Confirm Cancellation',
                  style: const TextStyle(fontWeight: FontWeight.w800),
                ),
        ),
      ],
    );
  }

  Widget _buildReasonSelectionView({
    required List<CancellationReasonOption> reasons,
    required bool isMr,
    required bool isDark,
    required Color onSurface,
    required Color secondaryText,
    required Color borderColor,
  }) {
    return SingleChildScrollView(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            isMr
                ? 'पुढे जाण्यापूर्वी कृपया एक कारण निवडा:'
                : 'Please select a reason before cancelling:',
            style: TextStyle(fontSize: 12.5, color: secondaryText),
          ),
          const SizedBox(height: 10),
          ...reasons.map((option) {
            final isSelected = _selectedOption?.code == option.code;
            return InkWell(
              onTap: () {
                setState(() {
                  _selectedOption = option;
                  _validationError = null;
                });
              },
              borderRadius: BorderRadius.circular(10),
              child: Container(
                margin: const EdgeInsets.only(bottom: 6),
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                decoration: BoxDecoration(
                  color: isSelected
                      ? BrandConfig.accentYellow.withValues(alpha: isDark ? 0.16 : 0.2)
                      : (isDark ? AppColors.darkSurfaceElevated : AppColors.surface),
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(
                    color: isSelected ? BrandConfig.accentYellowDark : borderColor,
                    width: isSelected ? 1.4 : 1,
                  ),
                ),
                child: Row(
                  children: [
                    Icon(
                      isSelected
                          ? Icons.radio_button_checked
                          : Icons.radio_button_unchecked,
                      size: 18,
                      color: isSelected ? BrandConfig.accentYellowDark : secondaryText,
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        option.getLabel(isMr),
                        style: TextStyle(
                          fontSize: 13,
                          fontWeight: isSelected ? FontWeight.w700 : FontWeight.w500,
                          color: onSurface,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            );
          }),
          if (_selectedOption?.isOther == true) ...[
            const SizedBox(height: 8),
            TextField(
              controller: _otherController,
              maxLines: 2,
              maxLength: 160,
              onChanged: (_) {
                if (_validationError != null) {
                  setState(() => _validationError = null);
                } else {
                  setState(() {});
                }
              },
              style: TextStyle(fontSize: 13, color: onSurface),
              decoration: InputDecoration(
                hintText: isMr
                    ? 'कृपया तुमचे कारण येथे लिहा (आवश्यक)...'
                    : 'Please describe your reason (required)...',
                hintStyle: TextStyle(fontSize: 12.5, color: secondaryText),
                filled: true,
                fillColor:
                    isDark ? AppColors.darkSurfaceElevated : AppColors.surface,
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(10),
                  borderSide: BorderSide(color: borderColor),
                ),
                enabledBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(10),
                  borderSide: BorderSide(color: borderColor),
                ),
                focusedBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(10),
                  borderSide: const BorderSide(
                    color: BrandConfig.accentYellowDark,
                    width: 1.5,
                  ),
                ),
              ),
            ),
          ],
          if (_validationError != null) ...[
            const SizedBox(height: 6),
            Text(
              _validationError!,
              style: const TextStyle(
                color: AppColors.error,
                fontSize: 12,
                fontWeight: FontWeight.w600,
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _buildConfirmationView({
    required bool isMr,
    required bool isDark,
    required Color onSurface,
    required Color secondaryText,
    required Color borderColor,
  }) {
    final note = _otherController.text.trim();
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          isMr
              ? 'तुम्ही ही राइड रद्द करण्यास निश्चित आहात का? इतर सहभागीला याबाबत कळवले जाईल.'
              : 'Are you sure you want to cancel this ride? The other participant will be notified.',
          style: TextStyle(fontSize: 13, color: secondaryText),
        ),
        const SizedBox(height: 14),
        Container(
          width: double.infinity,
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: isDark ? AppColors.darkSurfaceElevated : AppColors.surface,
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: borderColor),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                isMr ? 'निवडलेले कारण:' : 'Selected Reason:',
                style: TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w700,
                  color: secondaryText,
                ),
              ),
              const SizedBox(height: 4),
              Text(
                _selectedOption!.getLabel(isMr),
                style: TextStyle(
                  fontSize: 13.5,
                  fontWeight: FontWeight.w800,
                  color: onSurface,
                ),
              ),
              if (_selectedOption!.isOther && note.isNotEmpty) ...[
                const SizedBox(height: 6),
                Text(
                  note,
                  style: TextStyle(
                    fontSize: 12.5,
                    color: secondaryText,
                    fontStyle: FontStyle.italic,
                  ),
                ),
              ],
            ],
          ),
        ),
      ],
    );
  }
}

