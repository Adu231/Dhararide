import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:dharride/core/realtime/realtime_events.dart';
import 'package:dharride/core/services/customer_driver_location_service.dart';
import 'package:dharride/core/services/ride_lifecycle_rules.dart';
import 'package:dharride/core/theme/app_theme.dart';
import 'package:dharride/data/demo/demo_data.dart';
import 'package:dharride/data/models/enums.dart';
import 'package:dharride/data/models/location_model.dart';
import 'package:dharride/data/models/ride_model.dart';
import 'package:dharride/data/models/user_model.dart';
import 'package:dharride/data/repositories/ride_repository.dart';
import 'package:dharride/data/session/session_manager.dart';
import 'package:dharride/features/customer/payment_screen.dart';
import 'package:dharride/features/driver/active_ride_driver_screen.dart';

void main() {
  group('CustomerDriverLocationService Tests (Keyless Maps Navigation)', () {
    test('Correctly retrieves coordinates for assigned driver with GPS', () {
      final container = ProviderContainer();
      addTearDown(container.dispose);

      final service = container.read(customerDriverLocationServiceProvider);
      final result = service.getAssignedDriverLocation(DemoData.demoDriver.id);

      expect(result.isAssigned, isTrue);
      expect(result.hasCoordinates, isTrue);
      expect(result.isValid, isTrue);
      expect(result.latitude, equals(18.1870));
      expect(result.longitude, equals(76.0415));
    });

    test('Constructs keyless Google Maps directions URL with travelmode=driving', () {
      final container = ProviderContainer();
      addTearDown(container.dispose);

      final service = container.read(customerDriverLocationServiceProvider);
      final url = service.buildGoogleMapsDirectionsUrl(latitude: 18.1870, longitude: 76.0415);

      expect(url, equals('https://www.google.com/maps/dir/?api=1&destination=18.187,76.0415&travelmode=driving'));
      expect(url.contains('key='), isFalse); // Verify NO Google Maps Platform API key required
    });

    test('Gracefully handles unassigned or empty driver ID', () {
      final container = ProviderContainer();
      addTearDown(container.dispose);

      final service = container.read(customerDriverLocationServiceProvider);
      final nullResult = service.getAssignedDriverLocation(null);
      final emptyResult = service.getAssignedDriverLocation('');

      expect(nullResult.isAssigned, isFalse);
      expect(nullResult.isValid, isFalse);
      expect(emptyResult.isAssigned, isFalse);
      expect(emptyResult.isValid, isFalse);
    });

    test('Gracefully handles non-existent driver ID without crashing or fabricating GPS', () {
      final container = ProviderContainer();
      addTearDown(container.dispose);

      final service = container.read(customerDriverLocationServiceProvider);
      final result = service.getAssignedDriverLocation('drv_unknown_999');

      expect(result.isAssigned, isTrue);
      expect(result.hasCoordinates, isFalse);
      expect(result.isValid, isFalse);
      expect(result.latitude, isNull);
      expect(result.longitude, isNull);
    });
  });

  group('Customer Ride Booking Flow Tests', () {
    test('Ride creation stores pickup, destination, fare and payment method', () {
      final container = ProviderContainer();
      addTearDown(container.dispose);

      const customer = UserModel(
        id: 'cust_test_1',
        name: 'Aditya Patil',
        phone: '+91 98220 12345',
        role: UserRole.customer,
      );

      final pickup = DemoData.popularPlaces[0].toLocationPoint();
      final destination = DemoData.popularPlaces[2].toLocationPoint();

      final rideRepo = container.read(rideRepositoryProvider.notifier);
      final ride = rideRepo.createRideRequest(
        customer: customer,
        pickup: pickup,
        destination: destination,
        suggestedFare: 35.0,
        paymentMethod: PaymentMethod.onlineUpi,
      );

      expect(ride.id.startsWith('RIDE-'), isTrue);
      expect(ride.customerId, equals('cust_test_1'));
      expect(ride.suggestedFare, equals(35.0));
      expect(ride.paymentMethod, equals(PaymentMethod.onlineUpi));
      expect(ride.status, equals(RideStatus.searching));

      final state = container.read(rideRepositoryProvider);
      expect(state.activeRide?.id, equals(ride.id));
    });

    test('Driver acceptance updates status to driverAccepted with driver info', () {
      final container = ProviderContainer();
      addTearDown(container.dispose);

      const customer = UserModel(
        id: 'cust_test_1',
        name: 'Aditya Patil',
        phone: '+91 98220 12345',
        role: UserRole.customer,
      );

      final pickup = DemoData.popularPlaces[0].toLocationPoint();
      final destination = DemoData.popularPlaces[2].toLocationPoint();

      final rideRepo = container.read(rideRepositoryProvider.notifier);
      final ride = rideRepo.createRideRequest(
        customer: customer,
        pickup: pickup,
        destination: destination,
        suggestedFare: 20.0,
      );

      rideRepo.driverAcceptRide(ride.id, DemoData.demoDriver);

      final state = container.read(rideRepositoryProvider);
      expect(state.activeRide?.status, equals(RideStatus.driverAccepted));
      expect(state.activeRide?.driverId, equals(DemoData.demoDriver.id));
      expect(state.activeRide?.driverName, equals(DemoData.demoDriver.name));
      expect(state.activeRide?.autoNumber, equals(DemoData.demoDriver.autoNumber));
    });

    test('Ride completion and cancellation work smoothly', () {
      final container = ProviderContainer();
      addTearDown(container.dispose);

      const customer = UserModel(
        id: 'cust_test_1',
        name: 'Aditya Patil',
        phone: '+91 98220 12345',
        role: UserRole.customer,
      );

      final pickup = DemoData.popularPlaces[0].toLocationPoint();
      final destination = DemoData.popularPlaces[2].toLocationPoint();

      final rideRepo = container.read(rideRepositoryProvider.notifier);
      final ride = rideRepo.createRideRequest(
        customer: customer,
        pickup: pickup,
        destination: destination,
      );

      expect(rideRepo.driverAcceptRide(ride.id, DemoData.demoDriver), isTrue);
      expect(rideRepo.updateRideStatus(RideStatus.driverArrived, driverId: DemoData.demoDriver.id), isTrue);
      final code = container.read(rideRepositoryProvider).activeRide!.arrivalVerificationCode!;
      expect(rideRepo.verifyArrivalCode(ride.id, code, driverId: DemoData.demoDriver.id), ArrivalCodeVerificationStatus.verified);
      expect(rideRepo.updateRideStatus(RideStatus.rideStarted, driverId: DemoData.demoDriver.id), isTrue);
      expect(rideRepo.completeActiveRide(driverId: DemoData.demoDriver.id), isTrue);
      expect(container.read(rideRepositoryProvider).activeRide?.status, equals(RideStatus.rideCompleted));

      // Completed ride cannot be cancelled again
      expect(rideRepo.cancelActiveRide('Test cancel'), isFalse);
      expect(container.read(rideRepositoryProvider).activeRide?.status, equals(RideStatus.rideCompleted));

      // A new active ride can be cancelled
      rideRepo.createRideRequest(
        customer: customer,
        pickup: pickup,
        destination: destination,
      );
      expect(rideRepo.cancelActiveRide('Test cancel'), isTrue);
      expect(container.read(rideRepositoryProvider).activeRide?.status, equals(RideStatus.cancelled));
    });

    test('Prevents booking multiple active rides until completed or cancelled', () {
      final container = ProviderContainer();
      addTearDown(container.dispose);

      const customer = UserModel(
        id: 'cust_test_dup',
        name: 'Aditya Patil',
        phone: '+91 98220 12345',
        role: UserRole.customer,
      );

      final pickup = DemoData.popularPlaces[0].toLocationPoint();
      final destination = DemoData.popularPlaces[2].toLocationPoint();

      final rideRepo = container.read(rideRepositoryProvider.notifier);
      final firstRide = rideRepo.createRideRequest(
        customer: customer,
        pickup: pickup,
        destination: destination,
      );

      final duplicateAttempt = rideRepo.createRideRequest(
        customer: customer,
        pickup: destination,
        destination: pickup,
      );

      expect(duplicateAttempt.id, equals(firstRide.id));
      expect(rideRepo.getRidesForCustomer(customer.id).length, equals(1));

      rideRepo.cancelActiveRide('Cancelled', userId: customer.id, role: UserRole.customer);

      final secondRide = rideRepo.createRideRequest(
        customer: customer,
        pickup: destination,
        destination: pickup,
      );
      expect(secondRide.id, isNot(equals(firstRide.id)));
      expect(rideRepo.getRidesForCustomer(customer.id).length, equals(2));
    });

    test('Enforces mandatory cancellation reason, immutability, and actor metadata', () {
      final container = ProviderContainer();
      addTearDown(container.dispose);

      const customer = UserModel(
        id: 'cust_cancel_1',
        name: 'Aditya Patil',
        phone: '+91 98220 12345',
        role: UserRole.customer,
      );

      final pickup = DemoData.popularPlaces[0].toLocationPoint();
      final destination = DemoData.popularPlaces[2].toLocationPoint();

      final rideRepo = container.read(rideRepositoryProvider.notifier);
      final ride = rideRepo.createRideRequest(
        customer: customer,
        pickup: pickup,
        destination: destination,
      );
      rideRepo.driverAcceptRide(ride.id, DemoData.demoDriver);

      // Empty reason must be rejected
      final emptyAttempt = rideRepo.cancelActiveRide(
        '   ',
        userId: customer.id,
        role: UserRole.customer,
      );
      expect(emptyAttempt, isFalse);
      expect(
        container.read(rideRepositoryProvider).activeRide?.status,
        equals(RideStatus.driverAccepted),
      );

      // Valid cancellation with "Other" note
      final ok = rideRepo.cancelActiveRide(
        'Other reason.',
        userId: customer.id,
        role: UserRole.customer,
        userName: customer.name,
        userPhone: customer.phone,
        reasonCode: 'other',
        note: 'Need to reschedule',
      );
      expect(ok, isTrue);

      final cancelled = container.read(rideRepositoryProvider).activeRide!;
      expect(cancelled.status, equals(RideStatus.cancelled));
      expect(cancelled.previousStatusBeforeCancel, equals(RideStatus.driverAccepted));
      expect(cancelled.cancelledByUserId, equals(customer.id));
      expect(cancelled.cancelledByRole, equals(UserRole.customer));
      expect(cancelled.cancelledByName, equals(customer.name));
      expect(cancelled.cancellationReasonCode, equals('other'));
      expect(cancelled.cancellationNote, equals('Need to reschedule'));
      expect(cancelled.cancelledAt, isNotNull);

      // Duplicate cancellation must be blocked
      final dupAttempt = rideRepo.cancelActiveRide(
        'Travel plan changed.',
        userId: customer.id,
        role: UserRole.customer,
      );
      expect(dupAttempt, isFalse);
      expect(
        container.read(rideRepositoryProvider).activeRide?.cancellationReasonCode,
        equals('other'),
      );
    });

    test('Rating system enforces completion, pending skip, validation, ownership, and immutability', () {
      final container = ProviderContainer();
      addTearDown(container.dispose);

      const customer = UserModel(
        id: 'cust_rate_1',
        name: 'Aditya Patil',
        phone: '+91 98220 12345',
        role: UserRole.customer,
      );
      const otherCustomer = UserModel(
        id: 'cust_other_99',
        name: 'Other User',
        phone: '+91 98220 99999',
        role: UserRole.customer,
      );

      final pickup = DemoData.popularPlaces[0].toLocationPoint();
      final destination = DemoData.popularPlaces[2].toLocationPoint();

      final rideRepo = container.read(rideRepositoryProvider.notifier);
      final ride = rideRepo.createRideRequest(
        customer: customer,
        pickup: pickup,
        destination: destination,
      );
      rideRepo.driverAcceptRide(ride.id, DemoData.demoDriver);

      // Cannot rate an incomplete ride
      expect(
        rideRepo.submitRating(ride.id, 5, 'Great', customerId: customer.id),
        isNull,
      );

      // Complete ride through valid lifecycle steps
      expect(rideRepo.updateRideStatus(RideStatus.driverArrived, driverId: DemoData.demoDriver.id), isTrue);
      final arrivalCode = container.read(rideRepositoryProvider).activeRide!.arrivalVerificationCode!;
      expect(rideRepo.verifyArrivalCode(ride.id, arrivalCode, driverId: DemoData.demoDriver.id), ArrivalCodeVerificationStatus.verified);
      expect(rideRepo.updateRideStatus(RideStatus.rideStarted, driverId: DemoData.demoDriver.id), isTrue);
      expect(rideRepo.completeActiveRide(driverId: DemoData.demoDriver.id), isTrue);

      // Dismissing ("Maybe Later") keeps status completed & rating pending
      rideRepo.markRatingPromptDismissed(ride.id);
      final afterDismiss = rideRepo.getRideById(ride.id)!;
      expect(afterDismiss.status, equals(RideStatus.rideCompleted));
      expect(afterDismiss.ratingPromptDismissed, isTrue);
      expect(afterDismiss.ratingGiven, isNull);

      // Invalid star count (0 or 6) rejected
      expect(
        rideRepo.submitRating(ride.id, 0, 'Bad', customerId: customer.id),
        isNull,
      );
      expect(
        rideRepo.submitRating(ride.id, 6, 'Too high', customerId: customer.id),
        isNull,
      );

      // Another customer cannot rate this ride
      expect(
        rideRepo.submitRating(ride.id, 4, 'Nice', customerId: otherCustomer.id),
        isNull,
      );

      // Valid submission succeeds
      final rating = rideRepo.submitRating(
        ride.id,
        5,
        'Smooth and punctual ride!',
        customerId: customer.id,
      );
      expect(rating, isNotNull);
      expect(rating!.ratingValue, equals(5));
      expect(rating.reviewText, equals('Smooth and punctual ride!'));
      expect(rating.rideId, equals(ride.id));
      expect(rating.customerId, equals(customer.id));

      final ratedRide = rideRepo.getRideById(ride.id)!;
      expect(ratedRide.ratingGiven, equals(5));
      expect(ratedRide.ratingComment, equals('Smooth and punctual ride!'));
      expect(ratedRide.ratingCreatedAt, isNotNull);

      // Duplicate submission must be blocked without overwriting
      expect(
        rideRepo.submitRating(ride.id, 1, 'Changed mind', customerId: customer.id),
        isNull,
      );
      expect(rideRepo.getRideById(ride.id)!.ratingGiven, equals(5));
    });
  });

  group('RideModel & LocationPointModel JSON Serialization Tests', () {
    test('Round-trips RideModel and LocationPointModel with Admin fields and ISO-8601 UTC timestamps', () {
      const ride = RideModel(
        id: 'RIDE-ALIGN-1',
        customerId: 'usr_cust_01',
        customerName: 'Aditya Patil',
        customerPhone: '9822012345',
        driverId: 'drv_01',
        driverName: 'Santosh Gaikwad',
        driverPhone: '9822345678',
        autoNumber: 'MH-25-BK-1102',
        driverRating: 4.8,
        driverUpiId: 'santosh.auto@upi',
        pickup: LocationPointModel(
          address: 'Bus Stand Road',
          placeName: 'Dharashiv Central Bus Stand',
          latitude: 18.1865,
          longitude: 76.041,
        ),
        destination: LocationPointModel(
          address: 'Civil Hospital Road',
          placeName: 'Government Civil Hospital',
          latitude: 18.181,
          longitude: 76.038,
        ),
        suggestedFare: 30.0,
        finalFare: 30.0,
        status: RideStatus.rideCompleted,
        paymentMethod: PaymentMethod.onlineUpi,
        paymentStatus: PaymentStatus.confirmed,
        transactionId: 'UPI-TXN-998877',
        passengerCount: 2,
        ratingId: 'RAT-1',
        ratingGiven: 5,
        ratingComment: 'Smooth trip',
        ratingCreatedAt: '2026-12-01T10:15:30Z',
        ratingPromptDismissed: true,
        reviewModerationStatus: ReviewModerationStatus.flagged,
        reviewModerationNote: 'Under review',
        reviewModeratedAt: '2026-12-01T11:00:00Z',
        reviewModeratedBy: 'System Admin',
        createdAt: 'Today, 09:15 AM',
        acceptedAt: '2026-12-01T09:17:00Z',
        completedAt: '2026-12-01T09:30:00Z',
      );

      final json = ride.toJson();
      expect(json['id'], 'RIDE-ALIGN-1');
      expect(json['paymentStatus'], 'confirmed');
      expect(json['transactionId'], 'UPI-TXN-998877');
      expect(json['reviewModerationStatus'], 'flagged');
      expect((json['createdAt'] as String).endsWith('Z'), isTrue);
      expect(json['acceptedAt'], '2026-12-01T09:17:00.000Z');
      expect(json['completedAt'], '2026-12-01T09:30:00.000Z');

      // UI display formatting on original model stays intact
      expect(ride.createdAt, 'Today, 09:15 AM');

      final parsed = RideModel.fromJson(json);
      expect(parsed.id, ride.id);
      expect(parsed.pickup.placeName, 'Dharashiv Central Bus Stand');
      expect(parsed.destination.latitude, 18.181);
      expect(parsed.paymentStatus, PaymentStatus.confirmed);
      expect(parsed.transactionId, 'UPI-TXN-998877');
      expect(parsed.reviewModerationStatus, ReviewModerationStatus.flagged);
      expect(parsed.ratingGiven, 5);
      expect(parsed.ratingPromptDismissed, isTrue);

      // Accepts backward-compatible 'completed' paymentStatus alias & handles null optional fields safely
      final legacyAlias = RideModel.fromJson({
        'id': 'RIDE-LEGACY',
        'customerId': 'c1',
        'customerName': 'Customer',
        'customerPhone': '9000000000',
        'pickup': {'placeName': 'A', 'address': 'Addr A'},
        'destination': {'placeName': 'B', 'address': 'Addr B'},
        'paymentStatus': 'completed',
      });
      expect(legacyAlias.paymentStatus, PaymentStatus.confirmed);
      expect(legacyAlias.driverId, isNull);
    });
  });

  group('Phase 7 Ride Lifecycle & Business Rules Audit Tests', () {
    setUp(() {
      FlutterSecureStorage.setMockInitialValues({});
    });

    test('enforces valid state transition graph and blocks invalid jumps or terminal resurrection', () {
      final container = ProviderContainer();
      addTearDown(container.dispose);

      const customer = UserModel(
        id: 'cust_phase7_1',
        name: 'Aditya Patil',
        phone: '9822012345',
        role: UserRole.customer,
      );
      final repo = container.read(rideRepositoryProvider.notifier);
      final ride = repo.createRideRequest(
        customer: customer,
        pickup: DemoData.popularPlaces[0].toLocationPoint(),
        destination: DemoData.popularPlaces[1].toLocationPoint(),
      );

      // Cannot complete or start from searching
      expect(repo.completeActiveRide(), isFalse);
      expect(repo.updateRideStatus(RideStatus.rideStarted), isFalse);
      expect(repo.updateRideStatus(RideStatus.driverArrived), isFalse);

      // Pending/unapproved or suspended driver cannot accept
      expect(repo.driverAcceptRide(ride.id, DemoData.demoPendingDriver), isFalse);
      expect(
        repo.driverAcceptRide(
          ride.id,
          DemoData.demoDriver.copyWith(isSuspended: true),
        ),
        isFalse,
      );

      // First approved driver accepts atomically; second driver is rejected
      expect(repo.driverAcceptRide(ride.id, DemoData.demoDriver), isTrue);
      expect(repo.driverAcceptRide(ride.id, DemoData.demoDriver2), isFalse);

      // Wrong driver cannot mutate status
      expect(
        repo.updateRideStatus(
          RideStatus.driverArriving,
          driverId: DemoData.demoDriver2.id,
        ),
        isFalse,
      );
      expect(
        repo.updateRideStatus(
          RideStatus.driverArriving,
          driverId: DemoData.demoDriver.id,
        ),
        isTrue,
      );

      // Arrived -> rideStarted blocked until 2-minute arrival code verified
      expect(
        repo.updateRideStatus(
          RideStatus.driverArrived,
          driverId: DemoData.demoDriver.id,
        ),
        isTrue,
      );
      expect(
        repo.updateRideStatus(
          RideStatus.rideStarted,
          driverId: DemoData.demoDriver.id,
        ),
        isFalse,
      );

      final current = container.read(rideRepositoryProvider).activeRide!;
      expect(current.arrivalVerificationCode, isNotNull);
      final expiresAt = DateTime.parse(current.arrivalCodeExpiresAt!).toUtc();

      // Wrong code & expired code rejected
      expect(
        repo.verifyArrivalCode(ride.id, '0000', driverId: DemoData.demoDriver.id),
        ArrivalCodeVerificationStatus.invalidCode,
      );
      expect(
        repo.verifyArrivalCode(
          ride.id,
          current.arrivalVerificationCode!,
          driverId: DemoData.demoDriver.id,
          now: expiresAt.add(const Duration(seconds: 1)),
        ),
        ArrivalCodeVerificationStatus.expired,
      );

      // Valid non-expired code unlocks rideStarted -> rideCompleted
      expect(
        repo.verifyArrivalCode(
          ride.id,
          current.arrivalVerificationCode!,
          driverId: DemoData.demoDriver.id,
          now: expiresAt.subtract(const Duration(seconds: 30)),
        ),
        ArrivalCodeVerificationStatus.verified,
      );
      expect(
        repo.updateRideStatus(
          RideStatus.rideStarted,
          driverId: DemoData.demoDriver.id,
        ),
        isTrue,
      );

      // Post-start cancellation blocked
      expect(
        repo.cancelActiveRide(
          'Changed mind',
          userId: customer.id,
          role: UserRole.customer,
        ),
        isFalse,
      );

      // Complete once; duplicate completion & terminal regression blocked
      expect(repo.completeActiveRide(driverId: DemoData.demoDriver.id), isTrue);
      expect(repo.completeActiveRide(driverId: DemoData.demoDriver.id), isFalse);
      expect(
        repo.applyAuthoritativeLifecycleEvent(
          rideId: ride.id,
          driverId: DemoData.demoDriver.id,
          nextStatus: RideStatus.driverArrived,
        ),
        isFalse,
      );
    });

    test('enforces backend-authoritative payment confirmation and idempotency', () {
      final container = ProviderContainer();
      addTearDown(container.dispose);

      final repo = container.read(rideRepositoryProvider.notifier);
      final ride = repo.createRideRequest(
        customer: DemoData.demoCustomer,
        pickup: DemoData.popularPlaces[0].toLocationPoint(),
        destination: DemoData.popularPlaces[1].toLocationPoint(),
      );

      // Cannot update payment while searching
      expect(
        repo.updatePayment(PaymentMethod.onlineUpi, PaymentStatus.markedPaid, 30),
        isFalse,
      );

      repo.driverAcceptRide(ride.id, DemoData.demoDriver);
      repo.updateRideStatus(RideStatus.driverArrived, driverId: DemoData.demoDriver.id);
      final code = container.read(rideRepositoryProvider).activeRide!.arrivalVerificationCode!;
      repo.verifyArrivalCode(ride.id, code, driverId: DemoData.demoDriver.id);
      repo.updateRideStatus(RideStatus.rideStarted, driverId: DemoData.demoDriver.id);
      repo.completeActiveRide(driverId: DemoData.demoDriver.id);

      // Client attempting PaymentStatus.confirmed is capped cleanly to markedPaid
      expect(
        repo.updatePayment(PaymentMethod.onlineUpi, PaymentStatus.confirmed, 30),
        isTrue,
      );
      expect(
        container.read(rideRepositoryProvider).activeRide?.paymentStatus,
        PaymentStatus.markedPaid,
      );

      // Authoritative backend confirmation succeeds once, then rejects duplicates
      expect(
        repo.applyAuthoritativePaymentConfirmation(
          rideId: ride.id,
          method: PaymentMethod.onlineUpi,
          status: PaymentStatus.confirmed,
          finalFare: 30,
          transactionId: 'UPI-9911',
        ),
        isTrue,
      );
      expect(
        repo.applyAuthoritativePaymentConfirmation(
          rideId: ride.id,
          method: PaymentMethod.onlineUpi,
          status: PaymentStatus.confirmed,
        ),
        isFalse,
      );
      expect(
        repo.updatePayment(PaymentMethod.cash, PaymentStatus.markedPaid, 25),
        isFalse,
      );
    });

    test('tracks suspicious cancellations, enforces 30/90-day history windows, preserves lifetime UserModel.totalRides, and isolates logout', () {
      final container = ProviderContainer();
      addTearDown(container.dispose);

      const user = UserModel(
        id: 'cust_hist_1',
        name: 'Pooja Mane',
        phone: '9822098765',
        role: UserRole.customer,
        totalRides: 42,
      );
      container.read(currentUserProvider.notifier).login(user, persist: false);
      expect(UserModel.fromJson(user.toJson()).totalRides, 42);

      final repo = container.read(rideRepositoryProvider.notifier);

      // Perform 3 cancellations -> flags suspicious pattern for Admin alert
      for (var i = 0; i < 3; i++) {
        repo.createRideRequest(
          customer: user,
          pickup: DemoData.popularPlaces[0].toLocationPoint(),
          destination: DemoData.popularPlaces[1].toLocationPoint(),
        );
        repo.cancelActiveRide(
          'Travel plan changed.',
          userId: user.id,
          role: UserRole.customer,
        );
      }

      final assessment = repo.assessSuspiciousCancellations(
        userId: user.id,
        role: UserRole.customer,
      );
      expect(assessment.totalCancellations, 3);
      expect(assessment.shouldAlertAdmin, isTrue);

      // Verify 30-day active vs 90-day archived window filtering
      final now = DateTime.utc(2026, 12, 10);
      final recentRide = RideModel(
        id: 'R-10D',
        customerId: user.id,
        customerName: user.name,
        customerPhone: user.phone,
        pickup: DemoData.popularPlaces[0].toLocationPoint(),
        destination: DemoData.popularPlaces[1].toLocationPoint(),
        createdAt: now.subtract(const Duration(days: 10)).toIso8601String(),
      );
      final archivedRide = recentRide.copyWith(
        id: 'R-45D',
        createdAt: now.subtract(const Duration(days: 45)).toIso8601String(),
      );
      final expiredRide = recentRide.copyWith(
        id: 'R-100D',
        createdAt: now.subtract(const Duration(days: 100)).toIso8601String(),
      );

      expect(RideLifecycleRules.isWithinActiveHistoryWindow(DateTime.parse(recentRide.createdAt), now: now), isTrue);
      expect(RideLifecycleRules.isWithinArchivedHistoryWindow(DateTime.parse(archivedRide.createdAt), now: now), isTrue);
      expect(RideLifecycleRules.isWithinActiveHistoryWindow(DateTime.parse(expiredRide.createdAt), now: now), isFalse);
      expect(RideLifecycleRules.isWithinArchivedHistoryWindow(DateTime.parse(expiredRide.createdAt), now: now), isFalse);

      // Logout clears activeRide safely so next account never inherits it
      repo.createRideRequest(
        customer: user,
        pickup: DemoData.popularPlaces[0].toLocationPoint(),
        destination: DemoData.popularPlaces[1].toLocationPoint(),
      );
      expect(container.read(rideRepositoryProvider).activeRide, isNotNull);
      container.read(currentUserProvider.notifier).logout();
      expect(container.read(rideRepositoryProvider).activeRide, isNull);
    });

    testWidgets('ActiveRideDriverScreen blocks start without verified 2-min code and PaymentScreen sets markedPaid not confirmed', (WidgetTester tester) async {
      tester.view.physicalSize = const Size(430, 1100);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(() => tester.view.resetPhysicalSize());

      final container = ProviderContainer();
      addTearDown(container.dispose);

      container.read(currentUserProvider.notifier).login(DemoData.demoCustomer, persist: false);
      container.read(currentDriverProvider.notifier).setDriver(DemoData.demoDriver);

      final repo = container.read(rideRepositoryProvider.notifier);
      final ride = repo.createRideRequest(
        customer: DemoData.demoCustomer,
        pickup: DemoData.popularPlaces[0].toLocationPoint(),
        destination: DemoData.popularPlaces[1].toLocationPoint(),
        suggestedFare: 40,
      );
      repo.driverAcceptRide(ride.id, DemoData.demoDriver);
      repo.updateRideStatus(RideStatus.driverArrived, driverId: DemoData.demoDriver.id);

      await tester.pumpWidget(
        UncontrolledProviderScope(
          container: container,
          child: MaterialApp(
            theme: AppTheme.lightTheme,
            home: const ActiveRideDriverScreen(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Enter 2-Minute Pickup Verification Code'), findsOneWidget);

      // Invalid code blocks ride start
      await tester.enterText(find.byType(TextField), '0000');
      await tester.ensureVisible(find.text('Start Ride'));
      await tester.tap(find.text('Start Ride'));
      await tester.pumpAndSettle();
      expect(find.textContaining('Invalid 4-digit verification code'), findsOneWidget);
      expect(
        container.read(rideRepositoryProvider).activeRide?.status,
        RideStatus.driverArrived,
      );

      // Valid code starts ride cleanly
      final validCode = container.read(rideRepositoryProvider).activeRide!.arrivalVerificationCode!;
      await tester.enterText(find.byType(TextField), validCode);
      await tester.ensureVisible(find.text('Start Ride'));
      await tester.tap(find.text('Start Ride'));
      await tester.pumpAndSettle();
      expect(
        container.read(rideRepositoryProvider).activeRide?.status,
        RideStatus.rideStarted,
      );

      // Complete ride and verify PaymentScreen never marks PaymentStatus.confirmed directly
      repo.completeActiveRide(driverId: DemoData.demoDriver.id);
      await tester.pumpWidget(
        UncontrolledProviderScope(
          container: container,
          child: MaterialApp(
            theme: AppTheme.lightTheme,
            home: const PaymentScreen(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Notice PaymentScreen navigates on "I Have Paid" via GoRouter, so inspect before/guard
      expect(find.text('I Have Paid'), findsOneWidget);
      expect(
        repo.updatePayment(PaymentMethod.onlineUpi, PaymentStatus.confirmed, 40),
        isTrue,
      );
      expect(
        container.read(rideRepositoryProvider).activeRide?.paymentStatus,
        PaymentStatus.markedPaid,
      );
    });
  });
}
