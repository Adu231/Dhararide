import { type NextFunction, type Request, type Response } from 'express';
import { AppError } from '../../utils/appError';
import { parseSingleFileMultipart } from '../../utils/multipartParser';
import { type DriverService } from './driver.service';
import { type DriverAvailability } from './driver.types';
import { adminListDriversQuerySchema } from './driver.validators';

function getClientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

export class DriverController {
  private readonly driverService: DriverService;
  private readonly maxFileSizeBytes: number;

  constructor(options: {
    driverService: DriverService;
    maxFileSizeBytes: number;
  }) {
    this.driverService = options.driverService;
    this.maxFileSizeBytes = options.maxFileSizeBytes;
  }

  public readonly registerDriver = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const body = req.body as {
        name: string;
        autoNumber: string;
        upiId?: string;
      };
      const result = await this.driverService.registerDriver({
        auth: req.auth,
        name: body.name,
        autoNumber: body.autoNumber,
        upiId: body.upiId,
        ipAddress: getClientIp(req),
        requestId: req.requestId,
      });

      res.status(201).json({
        success: true,
        ...result,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly getMyProfile = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const driver = await this.driverService.getMyDriverProfile(req.auth.userId);
      res.status(200).json({
        ...driver,
        success: true,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly updateMyDisplayName = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const body = req.body as { name: string };
      const driver = await this.driverService.updateMyDisplayName({
        auth: req.auth,
        name: body.name,
      });
      res.status(200).json({
        ...driver,
        success: true,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly updateMyAvailability = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const body = req.body as { availability: DriverAvailability };
      const driver = await this.driverService.updateMyAvailability({
        auth: req.auth,
        availability: body.availability,
      });
      res.status(200).json({
        ...driver,
        success: true,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly uploadKycDocument = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }

      const multipart = await parseSingleFileMultipart(req, {
        maxFileSizeBytes: this.maxFileSizeBytes,
        expectedFileField: 'file',
      });

      const docTypeRaw = multipart.fields.documentType;
      const isMasked =
        multipart.fields.isMasked?.trim().toLowerCase() === 'true';
      const documentConsentGiven =
        multipart.fields.documentConsentGiven?.trim().toLowerCase() === 'true';

      const uploaded = await this.driverService.uploadKycDocument({
        auth: req.auth,
        documentTypeRaw: docTypeRaw,
        fileBuffer: multipart.file?.buffer,
        declaredFilename: multipart.file?.originalFilename,
        declaredMimeType:
          multipart.file?.declaredMimeType ?? multipart.fields.mimeType,
        isMasked,
        documentConsentGiven,
        ipAddress: getClientIp(req),
        requestId: req.requestId,
      });

      res.status(200).json({
        success: true,
        ...uploaded,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly getMyKycStatus = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const status = await this.driverService.getMyKycStatus(req.auth.userId);
      res.status(200).json({
        ...status,
        success: true,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly resubmitKyc = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const body = req.body as { documentConsentGiven: boolean };
      const driver = await this.driverService.resubmitKyc({
        auth: req.auth,
        documentConsentGiven: body.documentConsentGiven,
        requestId: req.requestId,
      });
      res.status(200).json({
        ...driver,
        success: true,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly adminListDrivers = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const parsed = adminListDriversQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new AppError(
          'Invalid status filter value.',
          400,
          'VALIDATION_ERROR',
        );
      }
      const drivers = await this.driverService.listDriversForAdmin(
        parsed.data.status,
      );
      res.status(200).json({
        success: true,
        drivers,
        count: drivers.length,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly adminGetDriverDetails = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const driverId = req.params.driverId?.trim() ?? '';
      const result = await this.driverService.getDriverDetailsForAdmin(driverId);
      res.status(200).json({
        success: true,
        ...result,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly adminGetSignedKycDocument = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const driverId = req.params.driverId?.trim() ?? '';
      const documentTypeRaw = req.params.documentType?.trim() ?? '';
      const result = await this.driverService.getAdminSignedKycDocumentUrl({
        adminAuth: req.auth,
        driverId,
        documentTypeRaw,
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

  public readonly adminApproveDriver = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const driverId = req.params.driverId?.trim() ?? '';
      const driver = await this.driverService.approveDriverByAdmin({
        adminAuth: req.auth,
        driverId,
        requestId: req.requestId,
      });
      res.status(200).json({
        success: true,
        driver,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly adminRejectDriver = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const driverId = req.params.driverId?.trim() ?? '';
      const body = req.body as { reason: string };
      const driver = await this.driverService.rejectDriverByAdmin({
        adminAuth: req.auth,
        driverId,
        reason: body.reason,
        requestId: req.requestId,
      });
      res.status(200).json({
        success: true,
        driver,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly adminSuspendDriver = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const driverId = req.params.driverId?.trim() ?? '';
      const body = req.body as { reason: string };
      const driver = await this.driverService.suspendDriverByAdmin({
        adminAuth: req.auth,
        driverId,
        reason: body.reason,
        requestId: req.requestId,
      });
      res.status(200).json({
        success: true,
        driver,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly adminReactivateDriver = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const driverId = req.params.driverId?.trim() ?? '';
      const body = (req.body ?? {}) as { reason?: string };
      const driver = await this.driverService.reactivateDriverByAdmin({
        adminAuth: req.auth,
        driverId,
        reason: body.reason,
        requestId: req.requestId,
      });
      res.status(200).json({
        success: true,
        driver,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };
}

