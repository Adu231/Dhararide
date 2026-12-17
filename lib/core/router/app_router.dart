import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../data/models/enums.dart';
import '../../data/models/location_model.dart';
import '../../data/models/ride_model.dart';
import '../../data/session/session_manager.dart';

import '../../features/splash/splash_screen.dart';
import '../../features/onboarding/onboarding_screen.dart';
import '../../features/auth/login_screen.dart';
import '../../features/auth/register_screen.dart';
import '../../features/auth/customer_register_screen.dart';

import '../../features/customer/customer_shell.dart';
import '../../features/customer/customer_home_screen.dart';
import '../../features/customer/fare_preview_screen.dart';
import '../../features/customer/searching_driver_screen.dart';
import '../../features/customer/active_ride_customer_screen.dart';
import '../../features/customer/payment_screen.dart';
import '../../features/customer/rating_screen.dart';
import '../../features/customer/customer_rides_screen.dart';
import '../../features/customer/customer_notifications_screen.dart';
import '../../features/customer/customer_profile_screen.dart';
import '../../features/customer/customer_edit_profile_screen.dart';

import '../../features/driver/driver_shell.dart';
import '../../features/driver/driver_home_screen.dart';
import '../../features/driver/driver_rides_screen.dart';
import '../../features/driver/driver_profile_screen.dart';
import '../../features/driver/driver_edit_profile_screen.dart';
import '../../features/driver/driver_documents_screen.dart';
import '../../features/driver/active_ride_driver_screen.dart';
import '../../features/driver/pending_approval_screen.dart';

import '../../features/common/ride_detail_screen.dart';
import '../../features/common/legal_policies_screen.dart';
import '../../features/notifications/notification_settings_screen.dart';
import '../../features/support/help_support_screen.dart';
import '../../features/support/faq_screen.dart';
import '../../features/support/submit_complaint_screen.dart';
import '../../features/support/complaint_history_screen.dart';

final GlobalKey<NavigatorState> rootNavigatorKey = GlobalKey<NavigatorState>();

CustomTransitionPage<void> _buildFadeSlidePage(
  GoRouterState state,
  Widget child, {
  Offset beginOffset = const Offset(0.04, 0),
  Duration duration = const Duration(milliseconds: 240),
}) {
  return CustomTransitionPage<void>(
    key: state.pageKey,
    child: child,
    transitionDuration: duration,
    reverseTransitionDuration: const Duration(milliseconds: 180),
    transitionsBuilder: (context, animation, secondaryAnimation, child) {
      final curved = CurvedAnimation(
        parent: animation,
        curve: Curves.easeOutCubic,
        reverseCurve: Curves.easeInCubic,
      );
      final fade = FadeTransition(opacity: curved, child: child);
      if (beginOffset == Offset.zero) {
        return fade;
      }
      return SlideTransition(
        position: Tween<Offset>(
          begin: beginOffset,
          end: Offset.zero,
        ).animate(curved),
        child: fade,
      );
    },
  );
}

class _SessionExpiryRefreshListenable extends ChangeNotifier {
  void triggerRefresh() => notifyListeners();
}

final appRouterProvider = Provider<GoRouter>((ref) {
  final expiryListenable = _SessionExpiryRefreshListenable();
  ref.onDispose(expiryListenable.dispose);

  ref.listen(currentUserProvider, (previous, next) {
    // Only force a router re-evaluation when an active session transitions to
    // unauthenticated (logout or token expiration), avoiding mid-login redirects.
    if (previous != null && next == null) {
      expiryListenable.triggerRefresh();
    }
  });

  return GoRouter(
    navigatorKey: rootNavigatorKey,
    initialLocation: '/splash',
    refreshListenable: expiryListenable,
    redirect: (context, state) {
      final user = ref.read(currentUserProvider);
      final loc = state.uri.path;

      final isPublicRoute = loc == '/splash' ||
          loc == '/onboarding' ||
          loc == '/login' ||
          loc == '/register' ||
          loc == '/customer-register';

      // 1. If not authenticated, require login for protected routes
      if (user == null) {
        if (!isPublicRoute) {
          return '/login';
        }
        return null;
      }

      // 2. If authenticated user attempts to access splash/login/register, redirect to role home
      if (loc == '/login' || loc == '/register' || loc == '/customer-register' || loc == '/splash') {
        if (user.role == UserRole.driver) {
          final driver = ref.read(currentDriverProvider);
          if (driver?.verificationStatus == DriverVerificationStatus.pending) {
            return '/driver/pending';
          }
          return '/driver/home';
        } else if (user.role == UserRole.admin) {
          // Admin Panel is exclusively hosted on the separate React web portal
          return '/login';
        } else {
          // Customer is allowed to access /register to upgrade to Driver role without duplicate accounts
          if (loc == '/register') {
            return null;
          }
          return '/customer/home';
        }
      }

      // 3. Enforce Role-Based Access Restrictions
      if (user.role == UserRole.customer) {
        // Allow customer with pending driver submission to view pending screen
        if (loc == '/driver/pending') {
          return null;
        }
        if (loc.startsWith('/driver') || loc.startsWith('/admin')) {
          return '/customer/home';
        }
      } else if (user.role == UserRole.driver) {
        if (loc.startsWith('/customer') || loc.startsWith('/admin')) {
          return '/driver/home';
        }
      } else if (user.role == UserRole.admin) {
        return '/login';
      }

      return null;
    },
    routes: [
      GoRoute(
        path: '/splash',
        pageBuilder: (context, state) => _buildFadeSlidePage(
          state,
          const SplashScreen(),
          beginOffset: Offset.zero,
        ),
      ),
      GoRoute(
        path: '/onboarding',
        pageBuilder: (context, state) =>
            _buildFadeSlidePage(state, const OnboardingScreen()),
      ),
      GoRoute(
        path: '/login',
        pageBuilder: (context, state) =>
            _buildFadeSlidePage(state, const LoginScreen()),
      ),
      GoRoute(
        path: '/register',
        pageBuilder: (context, state) =>
            _buildFadeSlidePage(state, const RegisterScreen()),
      ),
      GoRoute(
        path: '/customer-register',
        pageBuilder: (context, state) {
          final phone = state.uri.queryParameters['phone'] ?? '';
          final extraMap = state.extra is Map ? state.extra as Map : null;
          final verifiedPhoneToken = extraMap?['verifiedPhoneToken']?.toString();
          return _buildFadeSlidePage(
            state,
            CustomerRegisterScreen(
              verifiedPhone: phone,
              verifiedPhoneToken: verifiedPhoneToken,
            ),
          );
        },
      ),

      // Customer Shell
      ShellRoute(
        builder: (context, state, child) => CustomerShell(child: child),
        routes: [
          GoRoute(
            path: '/customer/home',
            pageBuilder: (context, state) => _buildFadeSlidePage(
              state,
              const CustomerHomeScreen(),
              beginOffset: Offset.zero,
              duration: const Duration(milliseconds: 180),
            ),
          ),
          GoRoute(
            path: '/customer/rides',
            pageBuilder: (context, state) => _buildFadeSlidePage(
              state,
              const CustomerRidesScreen(),
              beginOffset: Offset.zero,
              duration: const Duration(milliseconds: 180),
            ),
          ),
          GoRoute(
            path: '/customer/notifications',
            pageBuilder: (context, state) => _buildFadeSlidePage(
              state,
              const CustomerNotificationsScreen(),
              beginOffset: Offset.zero,
              duration: const Duration(milliseconds: 180),
            ),
          ),
          GoRoute(
            path: '/customer/profile',
            pageBuilder: (context, state) => _buildFadeSlidePage(
              state,
              const CustomerProfileScreen(),
              beginOffset: Offset.zero,
              duration: const Duration(milliseconds: 180),
            ),
          ),
        ],
      ),

      // Customer Flow Screens
      GoRoute(
        path: '/customer/profile/edit',
        pageBuilder: (context, state) =>
            _buildFadeSlidePage(state, const CustomerEditProfileScreen()),
      ),
      GoRoute(
        path: '/customer/fare-preview',
        pageBuilder: (context, state) {
          final extra = state.extra as Map<String, dynamic>?;
          final pickup = extra?['pickup'] as LocationPointModel? ??
              const LocationPointModel(address: 'Dharashiv Central Bus Stand', placeName: 'Central Bus Stand');
          final destination = extra?['destination'] as LocationPointModel? ??
              const LocationPointModel(address: 'Civil Hospital', placeName: 'Civil Hospital');
          return _buildFadeSlidePage(
            state,
            FarePreviewScreen(pickup: pickup, destination: destination),
          );
        },
      ),
      GoRoute(
        path: '/customer/searching',
        pageBuilder: (context, state) =>
            _buildFadeSlidePage(state, const SearchingDriverScreen()),
      ),
      GoRoute(
        path: '/customer/active-ride',
        pageBuilder: (context, state) =>
            _buildFadeSlidePage(state, const ActiveRideCustomerScreen()),
      ),
      GoRoute(
        path: '/customer/payment',
        pageBuilder: (context, state) =>
            _buildFadeSlidePage(state, const PaymentScreen()),
      ),
      GoRoute(
        path: '/customer/rating',
        pageBuilder: (context, state) =>
            _buildFadeSlidePage(state, const RatingScreen()),
      ),

      // Driver Shell
      ShellRoute(
        builder: (context, state, child) => DriverShell(child: child),
        routes: [
          GoRoute(
            path: '/driver/home',
            pageBuilder: (context, state) => _buildFadeSlidePage(
              state,
              const DriverHomeScreen(),
              beginOffset: Offset.zero,
              duration: const Duration(milliseconds: 180),
            ),
          ),
          GoRoute(
            path: '/driver/rides',
            pageBuilder: (context, state) => _buildFadeSlidePage(
              state,
              const DriverRidesScreen(),
              beginOffset: Offset.zero,
              duration: const Duration(milliseconds: 180),
            ),
          ),
          GoRoute(
            path: '/driver/notifications',
            pageBuilder: (context, state) => _buildFadeSlidePage(
              state,
              const CustomerNotificationsScreen(),
              beginOffset: Offset.zero,
              duration: const Duration(milliseconds: 180),
            ),
          ),
          GoRoute(
            path: '/driver/profile',
            pageBuilder: (context, state) => _buildFadeSlidePage(
              state,
              const DriverProfileScreen(),
              beginOffset: Offset.zero,
              duration: const Duration(milliseconds: 180),
            ),
          ),
        ],
      ),

      // Driver Flow Screens
      GoRoute(
        path: '/driver/profile/edit',
        pageBuilder: (context, state) =>
            _buildFadeSlidePage(state, const DriverEditProfileScreen()),
      ),
      GoRoute(
        path: '/driver/active-ride',
        pageBuilder: (context, state) =>
            _buildFadeSlidePage(state, const ActiveRideDriverScreen()),
      ),
      GoRoute(
        path: '/driver/pending',
        pageBuilder: (context, state) =>
            _buildFadeSlidePage(state, const PendingApprovalScreen()),
      ),
      GoRoute(
        path: '/driver/documents',
        pageBuilder: (context, state) =>
            _buildFadeSlidePage(state, const DriverDocumentsScreen()),
      ),

      // Common Receipt
      GoRoute(
        path: '/ride-detail',
        pageBuilder: (context, state) {
          final ride = state.extra as RideModel;
          return _buildFadeSlidePage(state, RideDetailScreen(ride: ride));
        },
      ),

      // Support, Complaints & Legal
      GoRoute(
        path: '/support',
        pageBuilder: (context, state) =>
            _buildFadeSlidePage(state, const HelpSupportScreen()),
      ),
      GoRoute(
        path: '/support/faq',
        pageBuilder: (context, state) =>
            _buildFadeSlidePage(state, const FaqScreen()),
      ),
      GoRoute(
        path: '/support/submit-complaint',
        pageBuilder: (context, state) =>
            _buildFadeSlidePage(state, const SubmitComplaintScreen()),
      ),
      GoRoute(
        path: '/support/report-issue',
        pageBuilder: (context, state) => _buildFadeSlidePage(
          state,
          const SubmitComplaintScreen(isIssueReport: true),
        ),
      ),
      GoRoute(
        path: '/support/complaints',
        pageBuilder: (context, state) =>
            _buildFadeSlidePage(state, const ComplaintHistoryScreen()),
      ),
      GoRoute(
        path: '/legal',
        pageBuilder: (context, state) =>
            _buildFadeSlidePage(state, const LegalPoliciesScreen()),
      ),

      // Notification Settings
      GoRoute(
        path: '/notifications/settings',
        pageBuilder: (context, state) =>
            _buildFadeSlidePage(state, const NotificationSettingsScreen()),
      ),
    ],
  );
});
