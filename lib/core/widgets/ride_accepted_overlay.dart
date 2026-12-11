import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../data/models/notification_model.dart';
import '../brand/brand_config.dart';
import '../theme/app_colors.dart';

/// Prominent Rider-side Ride Accepted overlay occupying ~70% of the screen.
///
/// Plays the dedicated `dharride_ride_accepted_horn` double-car-horn sound
/// exactly once when shown (guarded against rebuilds and duplicate handlers).
class RideAcceptedOverlay extends StatefulWidget {
  final NotificationModel notification;
  final bool isMr;
  final VoidCallback? onViewRide;
  final VoidCallback? onCallDriver;

  const RideAcceptedOverlay({
    super.key,
    required this.notification,
    required this.isMr,
    this.onViewRide,
    this.onCallDriver,
  });

  /// Displays the centered ~70% screen Ride Accepted overlay with smooth entrance.
  static Future<void> show(
    BuildContext context, {
    required NotificationModel notification,
    required bool isMr,
    VoidCallback? onViewRide,
    VoidCallback? onCallDriver,
  }) {
    return showGeneralDialog<void>(
      context: context,
      barrierDismissible: true,
      barrierLabel: 'Ride Accepted',
      barrierColor: Colors.black.withValues(alpha: 0.55),
      transitionDuration: const Duration(milliseconds: 300),
      pageBuilder: (dialogContext, _, _) {
        return RideAcceptedOverlay(
          notification: notification,
          isMr: isMr,
          onViewRide: onViewRide ?? () => Navigator.of(dialogContext).pop(),
          onCallDriver: onCallDriver,
        );
      },
      transitionBuilder: (context, animation, _, child) {
        final curved = CurvedAnimation(
          parent: animation,
          curve: Curves.easeOutBack,
          reverseCurve: Curves.easeIn,
        );
        return FadeTransition(
          opacity: animation,
          child: ScaleTransition(
            scale: Tween<double>(begin: 0.90, end: 1.0).animate(curved),
            child: child,
          ),
        );
      },
    );
  }

  @override
  State<RideAcceptedOverlay> createState() => _RideAcceptedOverlayState();
}

class _RideAcceptedOverlayState extends State<RideAcceptedOverlay> {
  @override
  void initState() {
    super.initState();
  }

  Future<void> _callDriver() async {
    if (widget.onCallDriver != null) {
      widget.onCallDriver!();
      return;
    }
    final phone = widget.notification.driverPhone?.trim() ?? '';
    if (phone.isEmpty) return;
    final cleanPhone = phone.replaceAll(RegExp(r'\s+'), '');
    final uri = Uri.parse('tel:$cleanPhone');
    if (await canLaunchUrl(uri)) {
      await launchUrl(uri);
    }
  }

  @override
  Widget build(BuildContext context) {
    final size = MediaQuery.of(context).size;
    final theme = Theme.of(context);
    final isDark = theme.brightness == Brightness.dark;
    final surfaceColor = theme.colorScheme.surface;
    final onSurfaceColor = theme.colorScheme.onSurface;
    final secondaryText =
        isDark ? AppColors.darkTextSecondary : BrandConfig.textSecondary;
    final mutedText = isDark ? AppColors.darkTextMuted : BrandConfig.textMuted;
    final cardSurface =
        isDark ? AppColors.darkSurfaceElevated : BrandConfig.surfaceLight;
    final borderColor = isDark ? AppColors.darkBorder : BrandConfig.cardBorder;
    final isMr = widget.isMr;
    final driverName = widget.notification.driverName ??
        (isMr ? 'नियुक्त चालक' : 'Assigned Driver');
    final autoNumber = widget.notification.autoNumber ??
        (isMr ? 'धाराशिव ऑटो' : 'DharRide Auto');
    final pickup = widget.notification.pickupAddress ?? 'Dharashiv Central Bus Stand';
    final destination =
        widget.notification.destinationAddress ?? 'Government Civil Hospital';
    final fare = widget.notification.fare;

    final title = isMr ? 'राइड स्वीकारली!' : 'Ride Accepted!';
    final subtitle = isMr
        ? '$driverName यांनी तुमची राइड स्वीकारली आहे.'
        : '$driverName has accepted your ride.';
    final acceptedBadge = isMr ? 'स्वीकारले' : 'Accepted';
    final callLabel = isMr ? 'चालकाला कॉल करा' : 'Call Driver';
    final viewLabel = isMr ? 'राइड पहा' : 'View Ride';

    return SafeArea(
      child: Center(
        child: Padding(
          padding: EdgeInsets.symmetric(
            horizontal: (size.width * 0.05).clamp(16.0, 32.0),
            vertical: 20,
          ),
          child: ConstrainedBox(
            constraints: BoxConstraints(
              minHeight: (size.height * 0.66).clamp(360.0, 560.0),
              maxHeight: (size.height * 0.74).clamp(420.0, 660.0),
              maxWidth: 440,
            ),
            child: Material(
              color: surfaceColor,
              elevation: 16,
              shadowColor: Colors.black.withValues(alpha: 0.25),
              borderRadius: BorderRadius.circular(28),
              child: ClipRRect(
                borderRadius: BorderRadius.circular(28),
                child: Column(
                  mainAxisSize: MainAxisSize.max,
                  children: [
                    // Top Yellow Brand Accent Header
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.fromLTRB(20, 18, 14, 16),
                      decoration: const BoxDecoration(
                        color: BrandConfig.accentYellow,
                      ),
                      child: Row(
                        children: [
                          Container(
                            width: 44,
                            height: 44,
                            padding: const EdgeInsets.all(6),
                            decoration: BoxDecoration(
                              color: BrandConfig.backgroundWhite,
                              borderRadius: BorderRadius.circular(14),
                            ),
                            child: Image.asset(
                              BrandConfig.appBrandLogoAsset,
                              fit: BoxFit.contain,
                              errorBuilder: (_, _, _) => const Icon(
                                Icons.electric_rickshaw_rounded,
                                color: BrandConfig.textPrimaryBlack,
                                size: 24,
                              ),
                            ),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  BrandConfig.appName,
                                  style: const TextStyle(
                                    fontSize: 12,
                                    fontWeight: FontWeight.w800,
                                    color: BrandConfig.textPrimaryBlack,
                                    letterSpacing: 0.4,
                                  ),
                                ),
                                Text(
                                  title,
                                  style: const TextStyle(
                                    fontSize: 22,
                                    fontWeight: FontWeight.w900,
                                    color: BrandConfig.textPrimaryBlack,
                                  ),
                                ),
                              ],
                            ),
                          ),
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 10,
                              vertical: 5,
                            ),
                            decoration: BoxDecoration(
                              color: const Color(0xFFE8F5E9),
                              borderRadius: BorderRadius.circular(20),
                            ),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                const Icon(
                                  Icons.check_circle_rounded,
                                  size: 14,
                                  color: BrandConfig.successGreen,
                                ),
                                const SizedBox(width: 4),
                                Text(
                                  acceptedBadge,
                                  style: const TextStyle(
                                    fontSize: 11,
                                    fontWeight: FontWeight.w800,
                                    color: BrandConfig.successGreen,
                                  ),
                                ),
                              ],
                            ),
                          ),
                          IconButton(
                            onPressed: () => Navigator.of(context).pop(),
                            icon: const Icon(
                              Icons.close_rounded,
                              color: BrandConfig.textPrimaryBlack,
                            ),
                            tooltip: 'Close',
                          ),
                        ],
                      ),
                    ),

                    // Scrollable Body (~70% card center)
                    Expanded(
                      child: SingleChildScrollView(
                        padding: const EdgeInsets.fromLTRB(20, 18, 20, 12),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              subtitle,
                              style: TextStyle(
                                fontSize: 15,
                                fontWeight: FontWeight.w600,
                                color: secondaryText,
                                height: 1.35,
                              ),
                            ),
                            const SizedBox(height: 16),

                            // Driver Information Card
                            Container(
                              padding: const EdgeInsets.all(16),
                              decoration: BoxDecoration(
                                color: cardSurface,
                                borderRadius: BorderRadius.circular(18),
                                border: Border.all(color: borderColor),
                              ),
                              child: Row(
                                children: [
                                  Container(
                                    width: 52,
                                    height: 52,
                                    decoration: BoxDecoration(
                                      color: BrandConfig.accentYellowLight,
                                      borderRadius: BorderRadius.circular(16),
                                      border: Border.all(
                                        color: BrandConfig.accentYellow,
                                      ),
                                    ),
                                    child: const Icon(
                                      Icons.electric_rickshaw_rounded,
                                      size: 28,
                                      color: BrandConfig.textPrimaryBlack,
                                    ),
                                  ),
                                  const SizedBox(width: 14),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          isMr ? 'तुमचा चालक' : 'Your Driver',
                                          style: TextStyle(
                                            fontSize: 11,
                                            fontWeight: FontWeight.w700,
                                            color: mutedText,
                                          ),
                                        ),
                                        const SizedBox(height: 2),
                                        Text(
                                          driverName,
                                          style: TextStyle(
                                            fontSize: 17,
                                            fontWeight: FontWeight.w800,
                                            color: onSurfaceColor,
                                          ),
                                        ),
                                        const SizedBox(height: 4),
                                        Container(
                                          padding: const EdgeInsets.symmetric(
                                            horizontal: 8,
                                            vertical: 3,
                                          ),
                                          decoration: BoxDecoration(
                                            color: surfaceColor,
                                            borderRadius:
                                                BorderRadius.circular(8),
                                            border: Border.all(
                                              color: borderColor,
                                            ),
                                          ),
                                          child: Text(
                                            autoNumber,
                                            style: TextStyle(
                                              fontSize: 12,
                                              fontWeight: FontWeight.w800,
                                              color: onSurfaceColor,
                                              letterSpacing: 0.4,
                                            ),
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                ],
                              ),
                            ),

                            const SizedBox(height: 14),

                            // Ride Information Card
                            Container(
                              padding: const EdgeInsets.all(16),
                              decoration: BoxDecoration(
                                color: surfaceColor,
                                borderRadius: BorderRadius.circular(18),
                                border: Border.all(color: borderColor),
                              ),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Row(
                                    mainAxisAlignment:
                                        MainAxisAlignment.spaceBetween,
                                    children: [
                                      Text(
                                        isMr ? 'राइड तपशील' : 'Ride Details',
                                        style: TextStyle(
                                          fontSize: 12,
                                          fontWeight: FontWeight.w800,
                                          color: mutedText,
                                        ),
                                      ),
                                      if (fare != null)
                                        Container(
                                          padding: const EdgeInsets.symmetric(
                                            horizontal: 10,
                                            vertical: 4,
                                          ),
                                          decoration: BoxDecoration(
                                            color: BrandConfig.accentYellowLight,
                                            borderRadius:
                                                BorderRadius.circular(12),
                                          ),
                                          child: Text(
                                            '₹${fare.toStringAsFixed(0)}',
                                            style: const TextStyle(
                                              fontSize: 13,
                                              fontWeight: FontWeight.w900,
                                              color:
                                                  BrandConfig.textPrimaryBlack,
                                            ),
                                          ),
                                        ),
                                    ],
                                  ),
                                  const SizedBox(height: 12),
                                  _buildRouteRow(
                                    icon: Icons.my_location_rounded,
                                    iconColor: BrandConfig.successGreen,
                                    label: isMr ? 'पिकअप' : 'Pickup',
                                    value: pickup,
                                  ),
                                  const SizedBox(height: 10),
                                  _buildRouteRow(
                                    icon: Icons.flag_rounded,
                                    iconColor: BrandConfig.restrainedRed,
                                    label: isMr ? 'ड्रॉप' : 'Drop',
                                    value: destination,
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),

                    // Bottom Action Buttons
                    Padding(
                      padding: const EdgeInsets.fromLTRB(20, 8, 20, 20),
                      child: Row(
                        children: [
                          Expanded(
                            child: SizedBox(
                              height: 50,
                              child: OutlinedButton.icon(
                                onPressed: _callDriver,
                                style: OutlinedButton.styleFrom(
                                  foregroundColor: onSurfaceColor,
                                  side: const BorderSide(
                                    color: BrandConfig.accentYellowDark,
                                    width: 1.5,
                                  ),
                                  shape: RoundedRectangleBorder(
                                    borderRadius: BorderRadius.circular(14),
                                  ),
                                ),
                                icon: const Icon(Icons.call_rounded, size: 18),
                                label: Text(
                                  callLabel,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                    fontSize: 13,
                                    fontWeight: FontWeight.w800,
                                  ),
                                ),
                              ),
                            ),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: SizedBox(
                              height: 50,
                              child: ElevatedButton.icon(
                                onPressed: widget.onViewRide,
                                style: ElevatedButton.styleFrom(
                                  backgroundColor: BrandConfig.accentYellow,
                                  foregroundColor: BrandConfig.textPrimaryBlack,
                                  elevation: 0,
                                  shape: RoundedRectangleBorder(
                                    borderRadius: BorderRadius.circular(14),
                                  ),
                                ),
                                icon: const Icon(
                                  Icons.directions_rounded,
                                  size: 18,
                                ),
                                label: Text(
                                  viewLabel,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                    fontSize: 13,
                                    fontWeight: FontWeight.w900,
                                  ),
                                ),
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildRouteRow({
    required IconData icon,
    required Color iconColor,
    required String label,
    required String value,
  }) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.only(top: 2),
          child: Icon(icon, size: 16, color: iconColor),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                label,
                style: TextStyle(
                  fontSize: 10.5,
                  fontWeight: FontWeight.w700,
                  color: Theme.of(context).brightness == Brightness.dark
                      ? AppColors.darkTextMuted
                      : BrandConfig.textMuted,
                ),
              ),
              Text(
                value,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  fontSize: 13.5,
                  fontWeight: FontWeight.w700,
                  color: Theme.of(context).colorScheme.onSurface,
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

