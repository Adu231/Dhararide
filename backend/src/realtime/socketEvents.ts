import {
  type CustomerRideViewDto,
  type DriverRideViewDto,
  type PaymentStatus,
  type RideDispatchBatchRecord,
  type RideRecord,
  type RideStatus,
  type SuspiciousCancellationAlert,
} from '../modules/rides/ride.types';

export const SocketEventNames = {
  // Client -> Server commands
  RIDE_JOIN: 'ride:join',
  RIDE_LEAVE: 'ride:leave',
  RIDE_SYNC: 'ride:sync',
  DRIVER_LOCATION: 'driver:location',

  // Server -> Client Driver events
  RIDE_REQUEST: 'ride:request',
  RIDE_REQUEST_EXPIRED: 'ride:request_expired',

  // Server -> Client Customer events
  RIDE_STATUS: 'ride:status',
  RIDE_ACCEPTED: 'ride:accepted',
  RIDE_DRIVER_LOCATION: 'ride:driver_location',
  RIDE_DRIVER_ARRIVED: 'ride:driver_arrived',

  // Server -> Client Shared ride lifecycle events (participant-scoped)
  RIDE_ARRIVAL_VERIFIED: 'ride:arrival_verified',
  RIDE_STARTED: 'ride:started',
  RIDE_COMPLETED: 'ride:completed',
  RIDE_CANCELLED: 'ride:cancelled',

  // Server -> Client Admin alerts
  ADMIN_ALERT: 'admin:alert',
} as const;

export const SocketRoomNames = {
  user: (userId: string): string => `user:${userId}`,
  driver: (driverId: string): string => `driver:${driverId}`,
  ride: (rideId: string): string => `ride:${rideId}`,
  /**
   * Customer-only ride subroom prevents echoing driver telemetry/customer-only
   * updates back to the assigned driver socket when both join `ride:<rideId>`.
   */
  rideCustomer: (rideId: string): string => `ride_customer:${rideId}`,
  adminAlerts: 'admin:alerts',
} as const;

export interface IncomingRideRequestPayload {
  ride: DriverRideViewDto;
  batchNumber: number;
  batchSize: number;
  responseWindowSeconds: number;
  expiresAt: string;
  distanceToPickupKm?: number;
}

export interface RideRequestExpiredPayload {
  rideId: string;
  batchNumber: number;
  reason: 'expired' | 'declined' | 'accepted_by_other' | 'cancelled';
  expiredAt: string;
}

export interface CustomerRideStatusPayload {
  rideId: string;
  customerId: string;
  status: string;
  batchNumber?: number;
  nextBatchDispatched?: boolean;
  timestamp: string;
}

export interface DriverAcceptedRidePayload {
  rideId: string;
  customerId: string;
  driverId: string;
  driverName: string;
  driverPhone: string;
  autoNumber: string;
  driverRating?: number;
  driverUpiId?: string;
  acceptedAt: string;
}

export interface CustomerDriverLocationPayload {
  rideId: string;
  customerId: string;
  driverId: string;
  latitude: number;
  longitude: number;
  h3Index: string;
  timestamp: string;
}

export interface DriverArrivalPayload {
  rideId: string;
  customerId: string;
  driverId: string;
  status: 'driverArrived';
  arrivalCodeExpiresAt?: string;
  timestamp: string;
}

export interface ArrivalCodeVerifiedPayload {
  rideId: string;
  customerId: string;
  driverId: string;
  arrivalCodeVerified: true;
  verifiedAt: string;
}

export interface RideStartedPayload {
  rideId: string;
  customerId: string;
  driverId: string;
  startedAt: string;
}

export interface RideCompletedPayload {
  rideId: string;
  customerId: string;
  driverId: string;
  finalFare: number;
  paymentStatus: PaymentStatus;
  completedAt: string;
}

export interface RideCancelledPayload {
  rideId: string;
  customerId: string;
  driverId?: string;
  cancelledByRole: 'customer' | 'driver';
  cancelledByUserId: string;
  reasonCode?: string;
  reason: string;
  cancelledAt: string;
}

export interface RideStateSyncPayload {
  ride: CustomerRideViewDto | DriverRideViewDto | null;
  driverLocation?: {
    rideId: string;
    driverId: string;
    latitude: number;
    longitude: number;
    h3Index: string;
    timestamp: string;
  };
  syncedAt: string;
}

export function toCamelRideStatus(status: RideStatus): string {
  switch (status) {
    case 'searching':
      return 'searching';
    case 'driver_assigned':
      return 'driverAssigned';
    case 'driver_arriving':
      return 'driverArriving';
    case 'driver_arrived':
      return 'driverArrived';
    case 'in_progress':
      return 'inProgress';
    case 'completed':
      return 'completed';
    case 'cancelled':
      return 'cancelled';
    case 'no_driver_available':
      return 'noDriverAvailable';
  }
}

export interface RealtimeRideNotifier {
  emitDispatchBatch(params: {
    ride: RideRecord;
    batch: RideDispatchBatchRecord;
    driverView: DriverRideViewDto;
    responseWindowSeconds: number;
    driverDistancesKm?: Record<string, number>;
  }): Promise<void>;

  emitDispatchExpired(params: {
    rideId: string;
    batchNumber: number;
    driverUserIds: string[];
    reason: 'expired' | 'declined' | 'accepted_by_other' | 'cancelled';
    expiredAt: string;
  }): Promise<void>;

  emitCustomerRideStatus(params: {
    rideId: string;
    customerUserId: string;
    status: RideStatus;
    batchNumber?: number;
    nextBatchDispatched?: boolean;
    timestamp: string;
  }): Promise<void>;

  emitDriverAccepted(params: {
    ride: RideRecord;
  }): Promise<void>;

  emitDriverLocationToCustomer(
    payload: CustomerDriverLocationPayload,
  ): Promise<void>;

  emitDriverArrived(params: {
    ride: RideRecord;
    timestamp: string;
  }): Promise<void>;

  emitArrivalCodeVerified(params: {
    ride: RideRecord;
    verifiedAt: string;
  }): Promise<void>;

  emitRideStarted(params: {
    ride: RideRecord;
  }): Promise<void>;

  emitRideCompleted(params: {
    ride: RideRecord;
  }): Promise<void>;

  emitRideCancelled(params: {
    ride: RideRecord;
    actorRole: 'customer' | 'driver';
    actorUserId: string;
    reasonCode?: string;
    reason?: string;
  }): Promise<void>;

  emitAdminSuspiciousCancellationAlert(
    alert: SuspiciousCancellationAlert,
  ): Promise<void>;
}

export class NoopRealtimeRideNotifier implements RealtimeRideNotifier {
  public async emitDispatchBatch(): Promise<void> {}
  public async emitDispatchExpired(): Promise<void> {}
  public async emitCustomerRideStatus(): Promise<void> {}
  public async emitDriverAccepted(): Promise<void> {}
  public async emitDriverLocationToCustomer(): Promise<void> {}
  public async emitDriverArrived(): Promise<void> {}
  public async emitArrivalCodeVerified(): Promise<void> {}
  public async emitRideStarted(): Promise<void> {}
  public async emitRideCompleted(): Promise<void> {}
  public async emitRideCancelled(): Promise<void> {}
  public async emitAdminSuspiciousCancellationAlert(): Promise<void> {}
}

