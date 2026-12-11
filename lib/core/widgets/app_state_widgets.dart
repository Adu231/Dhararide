import 'package:flutter/material.dart';
import '../brand/brand_config.dart';
import '../theme/app_colors.dart';

/// Animated shimmer-style skeleton box adapting cleanly to Light and Dark Mode.
class AppSkeletonBox extends StatefulWidget {
  final double width;
  final double height;
  final BorderRadius borderRadius;

  const AppSkeletonBox({
    super.key,
    this.width = double.infinity,
    required this.height,
    this.borderRadius = const BorderRadius.all(Radius.circular(10)),
  });

  @override
  State<AppSkeletonBox> createState() => _AppSkeletonBoxState();
}

class _AppSkeletonBoxState extends State<AppSkeletonBox>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 1100),
    )..repeat(reverse: true);
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final isDark = context.isDarkMode;
    final baseColor =
        isDark ? AppColors.darkSurfaceElevated : const Color(0xFFE9ECEF);
    final highlightColor =
        isDark ? const Color(0xFF343434) : const Color(0xFFF5F6F8);

    return AnimatedBuilder(
      animation: _controller,
      builder: (context, _) {
        return Container(
          width: widget.width,
          height: widget.height,
          decoration: BoxDecoration(
            borderRadius: widget.borderRadius,
            color: Color.lerp(baseColor, highlightColor, _controller.value),
          ),
        );
      },
    );
  }
}

/// Skeleton placeholder card for ride history, complaints, or notification lists.
class AppSkeletonList extends StatelessWidget {
  final int itemCount;

  const AppSkeletonList({super.key, this.itemCount = 4});

  @override
  Widget build(BuildContext context) {
    return ListView.separated(
      shrinkWrap: true,
      physics: const NeverScrollableScrollPhysics(),
      padding: const EdgeInsets.all(16),
      itemCount: itemCount,
      separatorBuilder: (context, index) => const SizedBox(height: 12),
      itemBuilder: (context, _) {
        return Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: context.surfaceAdaptive,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: context.borderAdaptive),
          ),
          child: const Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  AppSkeletonBox(width: 96, height: 18),
                  AppSkeletonBox(width: 78, height: 22),
                ],
              ),
              SizedBox(height: 14),
              AppSkeletonBox(height: 14),
              SizedBox(height: 8),
              AppSkeletonBox(width: 210, height: 14),
              SizedBox(height: 14),
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  AppSkeletonBox(width: 120, height: 14),
                  AppSkeletonBox(width: 56, height: 18),
                ],
              ),
            ],
          ),
        );
      },
    );
  }
}

/// Skeleton placeholder for Profile & Document Status screens.
class AppSkeletonProfile extends StatelessWidget {
  const AppSkeletonProfile({super.key});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.all(20),
      child: Column(
        children: [
          Container(
            padding: const EdgeInsets.all(20),
            decoration: BoxDecoration(
              color: context.surfaceAdaptive,
              borderRadius: BorderRadius.circular(18),
              border: Border.all(color: context.borderAdaptive),
            ),
            child: const Column(
              children: [
                AppSkeletonBox(
                  width: 68,
                  height: 68,
                  borderRadius: BorderRadius.all(Radius.circular(34)),
                ),
                SizedBox(height: 12),
                AppSkeletonBox(width: 150, height: 18),
                SizedBox(height: 8),
                AppSkeletonBox(width: 110, height: 14),
              ],
            ),
          ),
          const SizedBox(height: 16),
          const AppSkeletonBox(height: 120),
          const SizedBox(height: 14),
          const AppSkeletonBox(height: 96),
        ],
      ),
    );
  }
}

/// Reusable Empty State card matching DharRide design system.
class AppEmptyState extends StatelessWidget {
  final IconData icon;
  final String title;
  final String subtitle;
  final String? actionLabel;
  final VoidCallback? onAction;

  const AppEmptyState({
    super.key,
    required this.icon,
    required this.title,
    required this.subtitle,
    this.actionLabel,
    this.onAction,
  });

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(28),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                color: context.surfaceAdaptive,
                shape: BoxShape.circle,
                border: Border.all(color: context.borderAdaptive),
              ),
              child: Icon(icon, size: 42, color: context.textMutedAdaptive),
            ),
            const SizedBox(height: 14),
            Text(
              title,
              textAlign: TextAlign.center,
              style: TextStyle(
                fontWeight: FontWeight.w800,
                fontSize: 16,
                color: context.textPrimaryAdaptive,
              ),
            ),
            const SizedBox(height: 6),
            Text(
              subtitle,
              textAlign: TextAlign.center,
              style: TextStyle(
                fontSize: 13,
                color: context.textSecondaryAdaptive,
              ),
            ),
            if (actionLabel != null && onAction != null) ...[
              const SizedBox(height: 16),
              ElevatedButton(
                style: ElevatedButton.styleFrom(
                  backgroundColor: BrandConfig.accentYellow,
                  foregroundColor: BrandConfig.textPrimaryBlack,
                  elevation: 0,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(10),
                  ),
                ),
                onPressed: onAction,
                child: Text(
                  actionLabel!,
                  style: const TextStyle(fontWeight: FontWeight.w800),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

/// Reusable Error / Retry & Offline / Server Unavailable State widget.
class AppErrorRetryState extends StatelessWidget {
  final String title;
  final String message;
  final String retryLabel;
  final VoidCallback onRetry;
  final bool isOffline;

  const AppErrorRetryState({
    super.key,
    required this.title,
    required this.message,
    required this.retryLabel,
    required this.onRetry,
    this.isOffline = false,
  });

  @override
  Widget build(BuildContext context) {
    final accentColor = isOffline ? AppColors.warning : AppColors.error;
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(28),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                color: accentColor.withValues(alpha: 0.12),
                shape: BoxShape.circle,
              ),
              child: Icon(
                isOffline
                    ? Icons.wifi_off_rounded
                    : Icons.error_outline_rounded,
                size: 40,
                color: accentColor,
              ),
            ),
            const SizedBox(height: 14),
            Text(
              title,
              textAlign: TextAlign.center,
              style: TextStyle(
                fontWeight: FontWeight.w800,
                fontSize: 16,
                color: context.textPrimaryAdaptive,
              ),
            ),
            const SizedBox(height: 6),
            Text(
              message,
              textAlign: TextAlign.center,
              style: TextStyle(
                fontSize: 13,
                color: context.textSecondaryAdaptive,
              ),
            ),
            const SizedBox(height: 16),
            ElevatedButton.icon(
              style: ElevatedButton.styleFrom(
                backgroundColor: BrandConfig.accentYellow,
                foregroundColor: BrandConfig.textPrimaryBlack,
                elevation: 0,
                padding:
                    const EdgeInsets.symmetric(horizontal: 18, vertical: 10),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(10),
                ),
              ),
              onPressed: onRetry,
              icon: const Icon(Icons.refresh_rounded, size: 18),
              label: Text(
                retryLabel,
                style: const TextStyle(fontWeight: FontWeight.w800),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Reusable animated radar pulse widget for "Finding nearby drivers" / "Searching for a ride".
class FindingDriversRadar extends StatefulWidget {
  final Widget centerChild;
  final double size;

  const FindingDriversRadar({
    super.key,
    required this.centerChild,
    this.size = 210,
  });

  @override
  State<FindingDriversRadar> createState() => _FindingDriversRadarState();
}

class _FindingDriversRadarState extends State<FindingDriversRadar>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 1600),
    )..repeat();
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: widget.size,
      height: widget.size,
      child: AnimatedBuilder(
        animation: _controller,
        builder: (context, _) {
          final p1 = _controller.value;
          final p2 = (_controller.value + 0.5) % 1.0;
          return Stack(
            alignment: Alignment.center,
            children: [
              Container(
                width: widget.size * p1,
                height: widget.size * p1,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: BrandConfig.accentYellow
                      .withValues(alpha: (1.0 - p1) * 0.38),
                ),
              ),
              Container(
                width: widget.size * p2,
                height: widget.size * p2,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: BrandConfig.accentYellow
                      .withValues(alpha: (1.0 - p2) * 0.28),
                ),
              ),
              widget.centerChild,
            ],
          );
        },
      ),
    );
  }
}

