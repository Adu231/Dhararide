import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/brand/brand_config.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/auto_rickshaw_icon.dart';
import '../../core/widgets/responsive_container.dart';
import '../../data/demo/demo_data.dart';
import '../../data/models/enums.dart';
import '../../data/models/ride_model.dart';
import '../../data/repositories/ride_repository.dart';
import '../../data/session/session_manager.dart';

class CustomerShell extends ConsumerWidget {
  final Widget child;
  const CustomerShell({super.key, required this.child});

  int _calculateSelectedIndex(BuildContext context) {
    final location = GoRouterState.of(context).uri.toString();
    if (location.startsWith('/customer/rides')) return 1;
    if (location.startsWith('/customer/notifications')) return 2;
    if (location.startsWith('/customer/profile')) return 3;
    return 0;
  }

  void _onItemTapped(int index, BuildContext context) {
    switch (index) {
      case 0:
        context.go('/customer/home');
        break;
      case 1:
        context.go('/customer/rides');
        break;
      case 2:
        context.go('/customer/notifications');
        break;
      case 3:
        context.go('/customer/profile');
        break;
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final strings = ref.watch(stringsProvider);
    final user = ref.watch(currentUserProvider);
    final customerId = user?.id ?? DemoData.demoCustomer.id;
    ref.watch(rideRepositoryProvider);
    final activeRide =
        ref.read(rideRepositoryProvider.notifier).getActiveRideForCustomer(customerId);
    final location = GoRouterState.of(context).uri.toString();
    final isRidesTab = location.startsWith('/customer/rides');
    final showActiveBanner = !isRidesTab &&
        activeRide != null &&
        activeRide.status != RideStatus.rideCompleted &&
        activeRide.status != RideStatus.cancelled;

    final selectedIndex = _calculateSelectedIndex(context);
    final theme = Theme.of(context);
    final isDark = theme.brightness == Brightness.dark;
    final navBg = isDark ? AppColors.darkSurface : Colors.white;
    final navBorder = isDark ? AppColors.darkBorder : const Color(0xFFE9ECEF);
    final unselectedColor =
        isDark ? AppColors.darkTextSecondary : AppColors.textSecondary;
    final selectedLabelColor =
        isDark ? AppColors.darkTextPrimary : BrandConfig.textPrimaryBlack;

    return ResponsiveContainer(
      bottomNavigationBar: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (showActiveBanner)
            _buildOngoingRideBanner(
              context: context,
              ref: ref,
              activeRide: activeRide,
              isMr: strings.isMr,
              isDark: isDark,
            ),
          Container(
            decoration: BoxDecoration(
              color: navBg,
              border: Border(
                top: BorderSide(color: navBorder, width: 1),
              ),
              boxShadow: [
                BoxShadow(
                  color: Colors.black.withOpacity(0.06),
                  blurRadius: 12,
                  offset: const Offset(0, -2),
                ),
              ],
            ),
            child: SafeArea(
              top: false,
              child: NavigationBarTheme(
            data: NavigationBarThemeData(
              indicatorColor: BrandConfig.accentYellow,
              backgroundColor: navBg,
              elevation: 0,
              height: 64,
              labelTextStyle: WidgetStateProperty.resolveWith((states) {
                if (states.contains(WidgetState.selected)) {
                  return TextStyle(
                    fontSize: 11.5,
                    fontWeight: FontWeight.w800,
                    color: selectedLabelColor,
                  );
                }
                return TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w500,
                  color: unselectedColor,
                );
              }),
              iconTheme: WidgetStateProperty.resolveWith((states) {
                if (states.contains(WidgetState.selected)) {
                  return const IconThemeData(
                    color: BrandConfig.textPrimaryBlack,
                    size: 22,
                  );
                }
                return IconThemeData(
                  color: unselectedColor,
                  size: 22,
                );
              }),
            ),
            child: NavigationBar(
              selectedIndex: selectedIndex,
              onDestinationSelected: (idx) => _onItemTapped(idx, context),
              destinations: [
                NavigationDestination(
                  icon: const Icon(Icons.home_outlined),
                  selectedIcon: const Icon(Icons.home_rounded),
                  label: strings.tabHome,
                ),
                NavigationDestination(
                  icon: const Icon(Icons.history_outlined),
                  selectedIcon: const Icon(Icons.history_rounded),
                  label: strings.tabRides,
                ),
                NavigationDestination(
                  icon: const Icon(Icons.notifications_none_rounded),
                  selectedIcon: const Icon(Icons.notifications_rounded),
                  label: strings.tabNotifications,
                ),
                NavigationDestination(
                  icon: const Icon(Icons.person_outline_rounded),
                  selectedIcon: const Icon(Icons.person_rounded),
                  label: strings.tabProfile,
                ),
              ],
            ),
          ),
        ),
      ),
        ],
      ),
      child: child,
    );
  }

  Widget _buildOngoingRideBanner({
    required BuildContext context,
    required WidgetRef ref,
    required RideModel activeRide,
    required bool isMr,
    required bool isDark,
  }) {
    final bgColor =
        isDark ? AppColors.darkSurfaceElevated : BrandConfig.textPrimaryBlack;
    final borderColor = isDark
        ? BrandConfig.accentYellow.withValues(alpha: 0.55)
        : Colors.black.withValues(alpha: 0.08);
    final subtitleColor =
        isDark ? AppColors.darkTextSecondary : const Color(0xFFDDDDDD);

    void openActiveRide() {
      ref.read(rideRepositoryProvider.notifier).selectActiveRide(activeRide);
      context.push('/customer/active-ride');
    }

    return Material(
      color: isDark ? AppColors.darkBackground : AppColors.background,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(12, 6, 12, 6),
        child: InkWell(
          onTap: openActiveRide,
          borderRadius: BorderRadius.circular(14),
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
            decoration: BoxDecoration(
              color: bgColor,
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: borderColor, width: 1.2),
              boxShadow: [
                BoxShadow(
                  color: Colors.black.withValues(alpha: isDark ? 0.35 : 0.12),
                  blurRadius: 10,
                  offset: const Offset(0, 3),
                ),
              ],
            ),
            child: Row(
              children: [
                const AutoRickshawIcon(size: 26),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(
                        isMr ? 'चालू प्रवास (Active Ride)' : 'Ongoing Active Ride',
                        style: const TextStyle(
                          color: Colors.white,
                          fontWeight: FontWeight.bold,
                          fontSize: 13,
                        ),
                      ),
                      Text(
                        '${activeRide.pickup.placeName} → ${activeRide.destination.placeName}',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(color: subtitleColor, fontSize: 11),
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: 8),
                ElevatedButton(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: BrandConfig.accentYellow,
                    foregroundColor: BrandConfig.textPrimaryBlack,
                    elevation: 0,
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
                    visualDensity: VisualDensity.compact,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(8),
                    ),
                  ),
                  onPressed: openActiveRide,
                  child: Text(
                    isMr ? 'थेट पहा' : 'Track',
                    style: const TextStyle(
                      fontWeight: FontWeight.bold,
                      fontSize: 12,
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
