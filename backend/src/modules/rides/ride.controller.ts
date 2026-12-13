import { type NextFunction, type Request, type Response } from 'express';
import { AppError } from '../../utils/appError';
import { type RideService } from './ride.service';
import { type PaymentMethod, type RideLocationPoint } from './ride.types';
import { listRidesQuerySchema } from './ride.validators';

function getClientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function getIdempotencyKey(req: Request, bodyKey?: string): string | undefined {
  const raw = req.header('idempotency-key')?.trim() || bodyKey?.trim();
  if (!raw) return undefined;
  if (raw.length < 8 || raw.length > 128) {
    throw new AppError(
      'Idempotency-Key must be between 8 and 128 characters.',
      400,
      'INVALID_IDEMPOTENCY_KEY',
    );
  }
  return raw;
}

export class RideController {
  private readonly rideService: RideService;

  constructor(rideService: RideService) {
    this.rideService = rideService;
  }

  public readonly updateDriverLocation = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const body = req.body as { latitude: number; longitude: number };
      const loc = await this.rideService.updateDriverLiveLocation({
        auth: req.auth,
        latitude: body.latitude,
        longitude: body.longitude,
      });
      res.status(200).json({
        success: true,
        location: loc,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly getDriverRideRequests = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const result = await this.rideService.getDriverPendingRequests({
        auth: req.auth,
        requestId: req.requestId,
      });
      res.status(200).json({
        success: true,
        ...result,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly createRide = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const body = req.body as {
        pickup: RideLocationPoint;
        destination: RideLocationPoint;
        passengerCount: number;
        paymentMethod: PaymentMethod;
        offeredFare?: number;
        idempotencyKey?: string;
      };
      const idempotencyKey = getIdempotencyKey(req, body.idempotencyKey);
      const { ride, idempotentReplay } = await this.rideService.createRide({
        auth: req.auth,
        pickup: body.pickup,
        destination: body.destination,
        passengerCount: body.passengerCount,
        paymentMethod: body.paymentMethod,
        offeredFare: body.offeredFare,
        idempotencyKey,
        ipAddress: getClientIp(req),
        requestId: req.requestId,
      });
      res.status(idempotentReplay ? 200 : 201).json({
        success: true,
        ride,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly getActiveRide = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const ride = await this.rideService.getActiveRide({
        auth: req.auth,
        requestId: req.requestId,
      });
      res.status(200).json({
        success: true,
        ride,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly getRideById = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const rideId = req.params.rideId?.trim() ?? '';
      const ride = await this.rideService.getRideById({
        auth: req.auth,
        rideId,
        requestId: req.requestId,
      });
      res.status(200).json({
        success: true,
        ride,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly listMyRides = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const parsed = listRidesQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new AppError('Invalid ride history scope filter.', 400, 'VALIDATION_ERROR');
      }
      const rides = await this.rideService.listMyRides({
        auth: req.auth,
        scope: parsed.data.scope,
      });
      if (parsed.data.format === 'array') {
        res.status(200).json(rides);
        return;
      }
      res.status(200).json({
        success: true,
        rides,
        count: rides.length,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly acceptRide = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const body = (req.body ?? {}) as { agreedFare?: number };
      const ride = await this.rideService.acceptRide({
        auth: req.auth,
        rideId: req.params.rideId?.trim() ?? '',
        agreedFare: body.agreedFare,
        idempotencyKey: getIdempotencyKey(req),
        requestId: req.requestId,
      });
      res.status(200).json({
        success: true,
        ride,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly declineRide = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const result = await this.rideService.declineRide({
        auth: req.auth,
        rideId: req.params.rideId?.trim() ?? '',
        requestId: req.requestId,
      });
      res.status(200).json({
        success: true,
        ...result,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly markArrived = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const ride = await this.rideService.markDriverArrived({
        auth: req.auth,
        rideId: req.params.rideId?.trim() ?? '',
        idempotencyKey: getIdempotencyKey(req),
        requestId: req.requestId,
      });
      res.status(200).json({
        success: true,
        ride,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly verifyArrivalCode = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const body = req.body as { code: string };
      const ride = await this.rideService.verifyArrivalCode({
        auth: req.auth,
        rideId: req.params.rideId?.trim() ?? '',
        code: body.code,
        requestId: req.requestId,
      });
      res.status(200).json({
        success: true,
        ride,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly startRide = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const ride = await this.rideService.startRide({
        auth: req.auth,
        rideId: req.params.rideId?.trim() ?? '',
        idempotencyKey: getIdempotencyKey(req),
        requestId: req.requestId,
      });
      res.status(200).json({
        success: true,
        ride,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly completeRide = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const ride = await this.rideService.completeRide({
        auth: req.auth,
        rideId: req.params.rideId?.trim() ?? '',
        idempotencyKey: getIdempotencyKey(req),
        requestId: req.requestId,
      });
      res.status(200).json({
        success: true,
        ride,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly cancelRide = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const body = (req.body ?? {}) as { reason?: string; reasonCode?: string };
      const ride = await this.rideService.cancelRide({
        auth: req.auth,
        rideId: req.params.rideId?.trim() ?? '',
        reason: body.reason,
        reasonCode: body.reasonCode,
        idempotencyKey: getIdempotencyKey(req),
        requestId: req.requestId,
      });
      res.status(200).json({
        success: true,
        ride,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly submitRating = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const body = req.body as {
        ratingValue?: number;
        rating?: number;
        reviewText?: string;
        comment?: string;
      };
      const result = await this.rideService.submitRideRating({
        auth: req.auth,
        rideId: req.params.rideId?.trim() ?? '',
        ratingValue: (body.ratingValue ?? body.rating) as number,
        reviewText: body.reviewText ?? body.comment,
        requestId: req.requestId,
      });
      res.status(201).json({
        ...result.rating,
        rating: result.rating,
        ride: result.ride,
        success: true,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };
}

