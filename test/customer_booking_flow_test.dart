import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:dharride/core/services/customer_driver_location_service.dart';
import 'package:dharride/data/demo/demo_data.dart';
import 'package:dharride/data/models/enums.dart';
import 'package:dharride/data/models/location_model.dart';
import 'package:dharride/data/models/ride_model.dart';
import 'package:dharride/data/models/user_model.dart';
import 'package:dharride/data/repositories/ride_repository.dart';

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
      rideRepo.createRideRequest(
        customer: customer,
        pickup: pickup,
        destination: destination,
      );

      rideRepo.completeActiveRide();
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

      // Complete ride
      rideRepo.completeActiveRide();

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
}
