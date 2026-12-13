import { type NextFunction, type Request, type Response } from 'express';
import { type HealthService } from './health.service';

export class HealthController {
  private readonly healthService: HealthService;

  constructor(healthService: HealthService) {
    this.healthService = healthService;
  }

  public readonly getLiveness = (_req: Request, res: Response): void => {
    const payload = this.healthService.getLiveness();
    res.status(200).json({
      success: true,
      data: payload,
      requestId: _req.requestId,
    });
  };

  public readonly getReadiness = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const { httpStatus, payload } = await this.healthService.getReadiness();
      res.status(httpStatus).json({
        success: httpStatus === 200,
        data: payload,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };
}

