import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../data/models/enums.dart';
import '../../data/models/ride_model.dart';
import '../../data/models/ride_rating_model.dart';
import '../../data/repositories/ride_repository.dart';
import '../../data/session/session_manager.dart';
import '../brand/brand_config.dart';
import '../theme/app_colors.dart';

/// Opens the Customer Ride Rating dialog for a completed, unrated ride.
/// Returns `true` if a rating was submitted, `false` if dismissed ("Maybe Later"),
/// or `null` if ineligible.
Future<bool?> showRateRideDialog({
  required BuildContext context,
  required WidgetRef ref,
  required RideModel ride,
  int initialStars = 0,
}) {
  final user = ref.read(currentUserProvider);
  if (ride.status != RideStatus.rideCompleted || ride.ratingGiven != null) {
    return Future.value(null);
  }
  if (user != null &&
      (user.role != UserRole.customer || ride.customerId != user.id)) {
    return Future.value(null);
  }

  return showDialog<bool>(
    context: context,
    barrierDismissible: true,
    builder: (_) => _RateRideDialog(
      ref: ref,
      ride: ride,
      initialStars: initialStars,
    ),
  );
}

class _RateRideDialog extends StatefulWidget {
  final WidgetRef ref;
  final RideModel ride;
  final int initialStars;

  const _RateRideDialog({
    required this.ref,
    required this.ride,
    this.initialStars = 0,
  });

  @override
  State<_RateRideDialog> createState() => _RateRideDialogState();
}

class _RateRideDialogState extends State<_RateRideDialog> {
  late int _selectedStars;
  final TextEditingController _reviewController = TextEditingController();
  bool _isSubmitting = false;

  @override
  void initState() {
    super.initState();
    _selectedStars = widget.initialStars.clamp(0, 5);
  }

  @override
  void dispose() {
    _reviewController.dispose();
    super.dispose();
  }

  void _handleDismiss() {
    if (_isSubmitting) return;
    widget.ref
        .read(rideRepositoryProvider.notifier)
        .markRatingPromptDismissed(widget.ride.id);
    Navigator.of(context).pop(false);
  }

  void _handleSubmit(bool isMr) {
    if (_isSubmitting || _selectedStars < 1) return;
    setState(() => _isSubmitting = true);

    final user = widget.ref.read(currentUserProvider);
    final result = widget.ref.read(rideRepositoryProvider.notifier).submitRating(
          widget.ride.id,
          _selectedStars,
          _reviewController.text,
          customerId: user?.id,
        );

    if (!mounted) return;
    Navigator.of(context).pop(result != null);

    if (result != null) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            isMr
                ? 'धन्यवाद! तुमचे $_selectedStars-स्टार रेटिंग नोंदवले गेले आहे.'
                : 'Thank you! Your $_selectedStars-star rating has been submitted.',
          ),
          backgroundColor: AppColors.success,
          behavior: SnackBarBehavior.floating,
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final isMr = widget.ref.watch(stringsProvider).isMr;
    final theme = Theme.of(context);
    final isDark = theme.brightness == Brightness.dark;
    final dialogBg = isDark ? AppColors.darkSurface : Colors.white;
    final cardBg =
        isDark ? AppColors.darkSurfaceElevated : const Color(0xFFF8F9FA);
    final onSurface = theme.colorScheme.onSurface;
    final secondaryText =
        isDark ? AppColors.darkTextSecondary : AppColors.textSecondary;
    final borderColor = isDark ? AppColors.darkBorder : AppColors.border;

    final driverName =
        widget.ride.driverName ?? (isMr ? 'ऑटो चालक' : 'Auto Driver');
    final autoNumber = widget.ride.autoNumber ?? 'MH-25-AZ-4589';
    final feedbackLabel =
        RideRatingModel.labelForStars(_selectedStars, isMr: isMr);

    return PopScope(
      onPopInvokedWithResult: (didPop, result) {
        if (didPop && result != true) {
          widget.ref
              .read(rideRepositoryProvider.notifier)
              .markRatingPromptDismissed(widget.ride.id);
        }
      },
      child: AlertDialog(
        backgroundColor: dialogBg,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(22)),
        contentPadding: const EdgeInsets.fromLTRB(20, 16, 20, 20),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              // Top Close Button Row
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Container(
                    padding:
                        const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                    decoration: BoxDecoration(
                      color: AppColors.success.withValues(alpha: 0.14),
                      borderRadius: BorderRadius.circular(20),
                    ),
                    child: Text(
                      isMr ? 'प्रवास पूर्ण' : 'Ride Completed',
                      style: const TextStyle(
                        color: AppColors.success,
                        fontSize: 11,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                  ),
                  IconButton(
                    onPressed: _handleDismiss,
                    icon: Icon(Icons.close_rounded, color: secondaryText),
                    visualDensity: VisualDensity.compact,
                    tooltip: isMr ? 'बंद करा' : 'Close',
                  ),
                ],
              ),
              const SizedBox(height: 6),

              // Driver & Vehicle Info Card
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: cardBg,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: borderColor),
                ),
                child: Row(
                  children: [
                    CircleAvatar(
                      radius: 22,
                      backgroundColor: BrandConfig.accentYellow,
                      child: Text(
                        driverName.isNotEmpty
                            ? driverName[0].toUpperCase()
                            : 'D',
                        style: const TextStyle(
                          fontWeight: FontWeight.w900,
                          fontSize: 18,
                          color: BrandConfig.textPrimaryBlack,
                        ),
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            driverName,
                            style: TextStyle(
                              fontWeight: FontWeight.w800,
                              fontSize: 14.5,
                              color: onSurface,
                            ),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                          const SizedBox(height: 2),
                          Text(
                            'Auto: $autoNumber • ${widget.ride.id}',
                            style: TextStyle(
                              fontSize: 12,
                              color: secondaryText,
                            ),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 18),

              // Heading
              Text(
                isMr ? 'तुमचा प्रवास कसा झाला?' : 'How was your ride?',
                textAlign: TextAlign.center,
                style: TextStyle(
                  fontSize: 18,
                  fontWeight: FontWeight.w900,
                  color: onSurface,
                ),
              ),
              const SizedBox(height: 12),

              // Interactive 1-5 Star Selector
              Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: List.generate(5, (index) {
                  final starValue = index + 1;
                  final isSelected = starValue <= _selectedStars;
                  return GestureDetector(
                    onTap: () => setState(() => _selectedStars = starValue),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 4),
                      child: AnimatedScale(
                        scale: isSelected ? 1.15 : 1.0,
                        duration: const Duration(milliseconds: 160),
                        curve: Curves.easeOutBack,
                        child: Icon(
                          isSelected
                              ? Icons.star_rounded
                              : Icons.star_outline_rounded,
                          size: 40,
                          color: isSelected
                              ? BrandConfig.accentYellow
                              : secondaryText.withValues(alpha: 0.55),
                        ),
                      ),
                    ),
                  );
                }),
              ),
              const SizedBox(height: 10),

              // Dynamic Feedback Message
              AnimatedSwitcher(
                duration: const Duration(milliseconds: 180),
                child: Container(
                  key: ValueKey(_selectedStars),
                  padding:
                      const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
                  decoration: BoxDecoration(
                    color: _selectedStars > 0
                        ? BrandConfig.accentYellow
                            .withValues(alpha: isDark ? 0.18 : 0.25)
                        : Colors.transparent,
                    borderRadius: BorderRadius.circular(20),
                  ),
                  child: Text(
                    feedbackLabel,
                    style: TextStyle(
                      fontSize: 13.5,
                      fontWeight: FontWeight.w800,
                      color: _selectedStars > 0
                          ? (isDark
                              ? BrandConfig.accentYellow
                              : BrandConfig.textPrimaryBlack)
                          : secondaryText,
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 16),

              // Optional Written Review Field
              TextField(
                controller: _reviewController,
                maxLines: 3,
                maxLength: 250,
                style: TextStyle(fontSize: 13, color: onSurface),
                decoration: InputDecoration(
                  hintText: isMr
                      ? 'तुमचा अनुभव लिहा (ऐच्छिक)...'
                      : 'Write your review (optional)...',
                  hintStyle: TextStyle(fontSize: 12.5, color: secondaryText),
                  filled: true,
                  fillColor: cardBg,
                  counterStyle: TextStyle(fontSize: 10.5, color: secondaryText),
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(12),
                    borderSide: BorderSide(color: borderColor),
                  ),
                  enabledBorder: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(12),
                    borderSide: BorderSide(color: borderColor),
                  ),
                  focusedBorder: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(12),
                    borderSide: const BorderSide(
                      color: BrandConfig.accentYellowDark,
                      width: 1.5,
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 16),

              // Submit Rating Button
              SizedBox(
                width: double.infinity,
                child: ElevatedButton(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: BrandConfig.accentYellow,
                    foregroundColor: BrandConfig.textPrimaryBlack,
                    disabledBackgroundColor:
                        BrandConfig.accentYellow.withValues(alpha: 0.35),
                    disabledForegroundColor:
                        BrandConfig.textPrimaryBlack.withValues(alpha: 0.5),
                    elevation: 0,
                    padding: const EdgeInsets.symmetric(vertical: 14),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                    ),
                  ),
                  onPressed: (_selectedStars == 0 || _isSubmitting)
                      ? null
                      : () => _handleSubmit(isMr),
                  child: _isSubmitting
                      ? const SizedBox(
                          width: 18,
                          height: 18,
                          child: CircularProgressIndicator(
                            strokeWidth: 2.2,
                            color: BrandConfig.textPrimaryBlack,
                          ),
                        )
                      : Text(
                          isMr ? 'रेटिंग सबमिट करा' : 'Submit Rating',
                          style: const TextStyle(
                            fontWeight: FontWeight.w900,
                            fontSize: 14.5,
                          ),
                        ),
                ),
              ),
              const SizedBox(height: 6),

              // Maybe Later Button
              SizedBox(
                width: double.infinity,
                child: TextButton(
                  onPressed: _isSubmitting ? null : _handleDismiss,
                  child: Text(
                    isMr ? 'नंतर करू' : 'Maybe Later',
                    style: TextStyle(
                      fontWeight: FontWeight.w700,
                      fontSize: 13,
                      color: secondaryText,
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

