import { type NextFunction, type Request, type Response } from 'express';
import { ADMIN_AUTH_COOKIE_NAME } from '../../middleware/authMiddleware';
import { AppError } from '../../utils/appError';
import { type AuthService } from './auth.service';
import { type AppLanguage } from './auth.types';

function getClientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

export class AuthController {
  private readonly authService: AuthService;
  private readonly secureCookies: boolean;
  private readonly accessTokenTtlSeconds: number;

  constructor(options: {
    authService: AuthService;
    secureCookies: boolean;
    accessTokenTtlSeconds: number;
  }) {
    this.authService = options.authService;
    this.secureCookies = options.secureCookies;
    this.accessTokenTtlSeconds = options.accessTokenTtlSeconds;
  }

  private setAdminCookie(res: Response, accessToken: string): void {
    res.cookie(ADMIN_AUTH_COOKIE_NAME, accessToken, {
      httpOnly: true,
      secure: this.secureCookies,
      sameSite: 'strict',
      path: '/',
      maxAge: this.accessTokenTtlSeconds * 1000,
    });
  }

  private clearAdminCookie(res: Response): void {
    res.clearCookie(ADMIN_AUTH_COOKIE_NAME, {
      httpOnly: true,
      secure: this.secureCookies,
      sameSite: 'strict',
      path: '/',
    });
  }

  public readonly sendAppOtp = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const body = req.body as { phone: string };
      const result = await this.authService.sendAppOtp({
        phone: body.phone,
        ipAddress: getClientIp(req),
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

  public readonly verifyAppOtp = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const body = req.body as {
        phone: string;
        otp: string;
        deviceFingerprint?: string;
      };
      const result = await this.authService.verifyAppOtp({
        phone: body.phone,
        otp: body.otp,
        deviceFingerprint:
          body.deviceFingerprint ?? req.header('x-device-fingerprint'),
        ipAddress: getClientIp(req),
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

  public readonly registerCustomer = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const body = req.body as {
        verifiedPhoneToken: string;
        name: string;
        language: AppLanguage;
        deviceFingerprint?: string;
      };
      const result = await this.authService.registerCustomer({
        verifiedPhoneToken: body.verifiedPhoneToken,
        name: body.name,
        language: body.language,
        deviceFingerprint:
          body.deviceFingerprint ?? req.header('x-device-fingerprint'),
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

  public readonly refreshTokens = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const body = req.body as { refreshToken: string };
      const tokens = await this.authService.refreshTokens({
        refreshToken: body.refreshToken,
      });
      res.status(200).json({
        success: true,
        ...tokens,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly getAppMe = (req: Request, res: Response): void => {
    if (!req.auth) {
      throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
    }
    res.status(200).json({
      ...req.auth.user,
      success: true,
      requestId: req.requestId,
    });
  };

  public readonly updateAppMe = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const body = req.body as { name?: string; language?: AppLanguage };
      const updated = await this.authService.updateAppProfile({
        auth: req.auth,
        name: body.name,
        language: body.language,
      });
      res.status(200).json({
        ...updated,
        success: true,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly logout = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const body = (req.body ?? {}) as { refreshToken?: string };
      await this.authService.logout({
        auth: req.auth,
        refreshToken: body.refreshToken,
      });
      this.clearAdminCookie(res);
      res.status(200).json({
        success: true,
        message: 'Logged out successfully.',
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly logoutAll = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      await this.authService.logoutAll(req.auth.userId);
      if (req.auth.role === 'admin') {
        this.clearAdminCookie(res);
      }
      res.status(200).json({
        success: true,
        message: 'All active sessions revoked.',
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly adminDirectLoginRejected = (_req: Request, _res: Response): void => {
    throw new AppError(
      'Direct password-only Admin login is disabled. Complete mandatory SMS OTP 2FA via /login-step1 and /verify-otp.',
      403,
      'ADMIN_2FA_REQUIRED',
    );
  };

  public readonly adminLoginStep1 = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const body = req.body as {
        identifier: string;
        password: string;
        deviceFingerprint?: string;
      };
      const result = await this.authService.requestAdminLoginChallenge({
        identifier: body.identifier,
        password: body.password,
        deviceFingerprint:
          body.deviceFingerprint ?? req.header('x-device-fingerprint'),
        ipAddress: getClientIp(req),
      });
      res.status(200).json({
        ...result,
        success: true,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly adminVerifyOtp = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const body = req.body as {
        challengeToken: string;
        otp: string;
        deviceFingerprint?: string;
      };
      const result = await this.authService.verifyAdminLoginOtp({
        challengeToken: body.challengeToken,
        otp: body.otp,
        deviceFingerprint:
          body.deviceFingerprint ?? req.header('x-device-fingerprint'),
      });
      this.setAdminCookie(res, result.accessToken);
      res.status(200).json({
        ...result,
        success: true,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly adminResendOtp = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const body = req.body as { challengeToken: string };
      const result = await this.authService.resendAdminLoginOtp({
        challengeToken: body.challengeToken,
        ipAddress: getClientIp(req),
      });
      res.status(200).json({
        ...result,
        success: true,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly getAdminMe = (req: Request, res: Response): void => {
    if (!req.auth) {
      throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
    }
    res.status(200).json({
      admin: req.auth.user,
      success: true,
      requestId: req.requestId,
    });
  };

  public readonly adminRequestStepUp = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const body = (req.body ?? {}) as { deviceFingerprint?: string };
      const result = await this.authService.requestAdminStepUpChallenge({
        auth: req.auth,
        deviceFingerprint:
          body.deviceFingerprint ?? req.header('x-device-fingerprint'),
        ipAddress: getClientIp(req),
      });
      res.status(200).json({
        ...result,
        success: true,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };

  public readonly adminVerifyStepUp = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      if (!req.auth) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }
      const body = req.body as {
        challengeToken: string;
        otp: string;
        deviceFingerprint?: string;
      };
      const result = await this.authService.verifyAdminStepUpChallenge({
        auth: req.auth,
        challengeToken: body.challengeToken,
        otp: body.otp,
        deviceFingerprint:
          body.deviceFingerprint ?? req.header('x-device-fingerprint'),
      });
      this.setAdminCookie(res, result.accessToken);
      res.status(200).json({
        ...result,
        success: true,
        requestId: req.requestId,
      });
    } catch (error) {
      next(error);
    }
  };
}

