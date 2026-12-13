export type RideStatus =
  | 'searching'
  | 'driver_assigned'
  | 'driver_arriving'
  | 'driver_arrived'
  | 'in_progress'
  | 'completed'
  | 'cancelled'
  | 'no_driver_available';

export type PaymentMethod = 'cash' | 'onlineUpi';
export type PaymentStatus = 'pending' | 'markedPaid' | 'confirmed';
export type FareAgreementStatus = 'pending' | 'mutually_agreed';

export type DispatchBatchStatus =
  | 'active'
  | 'expired'
  | 'accepted'
  | 'declined'
  | 'cancelled';

export interface RideLocationPoint {
  placeName: string;
  address: string;
  latitude: number;
  longitude: number;
}

export type ReviewModerationStatus = 'visible' | 'flagged' | 'hidden';

export interface RideRecord {
  id: string;
  rideCode: string;
  customerUserId: string;
  customerName: string;
  customerPhone: string;
  driverId?: string;
  driverUserId?: string;
  driverName?: string;
  driverPhone?: string;
  autoNumber?: string;
  driverRating?: number;
  driverUpiId?: string;
  pickup: RideLocationPoint;
  destination: RideLocationPoint;
  distanceKm: number;
  passengerCount: number;
  suggestedFare: number;
  customerProposedFare?: number;
  agreedFare?: number;
  finalFare?: number;
  fareAgreementStatus: FareAgreementStatus;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  status: RideStatus;
  activeBatchId?: string;
  activeBatchNumber: number;
  attemptedDriverIds: string[];
  createIdempotencyKey?: string;
  arrivalCodeHash?: string;
  arrivalCodeExpiresAt?: string;
  arrivalCodeVerified: boolean;
  arrivalCodeVerifiedAt?: string;
  cancelReason?: string;
  cancellationReasonCode?: string;
  cancelledByUserId?: string;
  cancelledByRole?: 'customer' | 'driver';
  cancelledAt?: string;
  previousStatusBeforeCancel?: RideStatus;
  acceptedAt?: string;
  arrivedAt?: string;
  startedAt?: string;
  completedAt?: string;
  ratingId?: string;
  ratingGiven?: number;
  ratingComment?: string;
  ratingCreatedAt?: string;
  reviewModerationStatus?: ReviewModerationStatus;
  reviewModerationNote?: string;
  reviewModeratedAt?: string;
  reviewModeratedBy?: string;
  archiveAfter: string;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface RideDispatchBatchRecord {
  id: string;
  rideId: string;
  batchNumber: number;
  driverIds: string[];
  driverUserIds: string[];
  declinedDriverIds: string[];
  status: DispatchBatchStatus;
  acceptedDriverId?: string;
  dispatchedAt: string;
  expiresAt: string;
}

export interface RideAssignmentRecord {
  id: string;
  rideId: string;
  driverId: string;
  driverUserId: string;
  batchId: string;
  agreedFare?: number;
  assignedAt: string;
}

export interface RideLifecycleEventRecord {
  id: string;
  rideId: string;
  fromStatus?: RideStatus;
  toStatus: RideStatus;
  actorUserId: string;
  actorRole: 'customer' | 'driver' | 'system';
  note?: string;
  requestId?: string;
  createdAt: string;
}

export interface RideCancellationRecord {
  id: string;
  rideId: string;
  actorUserId: string;
  actorRole: 'customer' | 'driver';
  previousStatus: RideStatus;
  reasonCode?: string;
  reason?: string;
  createdAt: string;
}

export interface SuspiciousCancellationAlert {
  type: 'suspicious_cancellations';
  actorUserId: string;
  actorRole: 'customer' | 'driver';
  rideId: string;
  cancellationsInWindow: number;
  windowHours: number;
  createdAt: string;
}

export type CompletionOutboxStatus =
  | 'pending'
  | 'completed'
  | 'failed'
  | 'exhausted';

export interface RideCompletionOutboxRecord {
  id: string;
  rideId: string;
  customerUserId: string;
  driverId: string;
  driverUserId: string;
  finalFare: number;
  status: CompletionOutboxStatus;
  attempts: number;
  nextRetryAt?: string;
  lockedUntil?: string;
  lockedBy?: string;
  lastError?: string;
  syncedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerRideViewDto {
  id: string;
  rideCode: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  driverId?: string;
  driverName?: string;
  driverPhone?: string;
  autoNumber?: string;
  driverRating?: number;
  driverUpiId?: string;
  pickup: RideLocationPoint;
  destination: RideLocationPoint;
  distanceKm: number;
  passengerCount: number;
  suggestedFare: number;
  customerProposedFare?: number;
  agreedFare?: number;
  finalFare?: number;
  fareAgreementStatus: FareAgreementStatus;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  status: RideStatus;
  arrivalVerificationCode?: string;
  arrivalCodeExpiresAt?: string;
  arrivalCodeVerified: boolean;
  cancelReason?: string;
  cancellationReasonCode?: string;
  cancelledByRole?: 'customer' | 'driver';
  cancelledAt?: string;
  createdAt: string;
  acceptedAt?: string;
  arrivedAt?: string;
  startedAt?: string;
  completedAt?: string;
  ratingId?: string;
  ratingGiven?: number;
  ratingComment?: string;
  ratingCreatedAt?: string;
  reviewModerationStatus?: ReviewModerationStatus;
}

export interface DriverRideViewDto {
  id: string;
  rideCode: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  driverId?: string;
  driverName?: string;
  autoNumber?: string;
  pickup: RideLocationPoint;
  destination: RideLocationPoint;
  distanceKm: number;
  passengerCount: number;
  suggestedFare: number;
  customerProposedFare?: number;
  agreedFare?: number;
  finalFare?: number;
  fareAgreementStatus: FareAgreementStatus;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  status: RideStatus;
  arrivalCodeExpiresAt?: string;
  arrivalCodeVerified: boolean;
  cancelReason?: string;
  cancellationReasonCode?: string;
  cancelledByRole?: 'customer' | 'driver';
  cancelledAt?: string;
  createdAt: string;
  acceptedAt?: string;
  arrivedAt?: string;
  startedAt?: string;
  completedAt?: string;
  ratingId?: string;
  ratingGiven?: number;
  ratingComment?: string;
  ratingCreatedAt?: string;
  reviewModerationStatus?: ReviewModerationStatus;
}

export interface RideRatingDto {
  ratingId: string;
  rideId: string;
  customerId: string;
  driverId: string;
  ratingValue: number;
  reviewText?: string;
  ratingCreatedAt: string;
}

