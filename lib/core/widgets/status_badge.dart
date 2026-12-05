import 'package:flutter/material.dart';
import '../theme/app_colors.dart';
import '../../data/models/enums.dart';

class StatusBadge extends StatelessWidget {
  final String label;
  final Color color;
  final Color? textColor;

  const StatusBadge({
    super.key,
    required this.label,
    required this.color,
    this.textColor,
  });

  factory StatusBadge.fromRideStatus(RideStatus status) {
    Color bg;
    switch (status) {
      case RideStatus.searching:
        bg = AppColors.warning;
        break;
      case RideStatus.driverAccepted:
      case RideStatus.driverArriving:
      case RideStatus.driverArrived:
        bg = AppColors.info;
        break;
      case RideStatus.rideStarted:
        bg = AppColors.primaryDark;
        break;
      case RideStatus.rideCompleted:
        bg = AppColors.success;
        break;
      case RideStatus.cancelled:
        bg = AppColors.error;
        break;
    }
    return StatusBadge(label: status.label, color: bg);
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final resolvedTextColor = textColor ??
        (isDark ? (Color.lerp(color, Colors.white, 0.45) ?? color) : color);

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: color.withOpacity(isDark ? 0.22 : 0.14),
        borderRadius: BorderRadius.circular(20),
        border: Border.all(
          color: color.withOpacity(isDark ? 0.55 : 0.4),
          width: 1,
        ),
      ),
      child: Text(
        label,
        style: TextStyle(
          color: resolvedTextColor,
          fontSize: 12,
          fontWeight: FontWeight.bold,
        ),
      ),
    );
  }
}
