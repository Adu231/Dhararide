import crypto from 'node:crypto';
import { type EnvConfig } from '../../config/env';
import { type Logger } from '../../logs/logger';
import { AppError } from '../../utils/appError';

export interface SmsOtpDispatchInput {
  phone: string;
  otp: string;
  purpose: 'app_login' | 'admin_2fa' | 'admin_step_up';
  ttlSeconds: number;
  clientReferenceId?: string;
}

export interface SmsDispatchResult {
  accepted: boolean;
  providerMessageId?: string;
}

/**
 * Isolated gateway contract for SMSGate integration.
 *
 * Implementations MUST never log OTPs, simulate delivery, or return false
 * success when the upstream gateway is unavailable or unconfigured.
 */
export interface SmsGatewayAdapter {
  readonly isConfigured: boolean;
  readonly providerName: string;
  sendOtp(input: SmsOtpDispatchInput): Promise<SmsDispatchResult>;
}

export class UnconfiguredSmsGatewayAdapter implements SmsGatewayAdapter {
  public readonly isConfigured = false;
  public readonly providerName = 'unconfigured';

  public async sendOtp(_input: SmsOtpDispatchInput): Promise<SmsDispatchResult> {
    throw new AppError(
      'SMS gateway is not configured yet. OTP delivery is currently unavailable.',
      503,
      'SERVICE_UNAVAILABLE',
    );
  }
}

export type FetchLike = typeof fetch;

export interface HttpSmsGatewayAdapterOptions {
  baseUrl: string;
  dispatchSecret: string;
  timeoutMs?: number;
  logger?: Logger;
  fetchImpl?: FetchLike;
}

/**
 * Production SMSGate Dispatch-Only API adapter.
 * Calls POST /api/dispatch/sms with Bearer DISPATCH_API_SECRET authentication.
 */
export class HttpSmsGatewayAdapter implements SmsGatewayAdapter {
  public readonly isConfigured = true;
  public readonly providerName = 'smsgate-dispatch';

  private readonly baseUrl: string;
  private readonly dispatchSecret: string;
  private readonly timeoutMs: number;
  private readonly logger?: Logger;
  private readonly fetchImpl: FetchLike;

  constructor(options: HttpSmsGatewayAdapterOptions) {
    this.baseUrl = options.baseUrl.trim().replace(/\/+$/, '');
    this.dispatchSecret = options.dispatchSecret.trim();
    this.timeoutMs = options.timeoutMs ?? 15000;
    this.logger = options.logger;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  public static buildClientReferenceId(input: SmsOtpDispatchInput): string {
    if (input.clientReferenceId && input.clientReferenceId.trim().length > 0) {
      return input.clientReferenceId.trim();
    }
    const digest = crypto
      .createHash('sha256')
      .update(`${input.purpose}:${input.phone}:${input.otp}`, 'utf8')
      .digest('hex');
    return `dharride_${digest.slice(0, 32)}`;
  }

  private static isConfirmedPreConnectFailure(error: unknown): boolean {
    if (!(error instanceof Error)) return false;
    const cause = (error as Error & { cause?: { code?: string } }).cause;
    const code = cause?.code ?? (error as Error & { code?: string }).code;
    return code === 'ECONNREFUSED' || code === 'ENOTFOUND' || code === 'EAI_AGAIN';
  }

  private static formatOtpMessage(input: SmsOtpDispatchInput): string {
    // Uppercase alphabetic OTPs ([A-Z]{6}) are transmitted verbatim; SIM operator/provider must support alphabetic OTP content.
    return `Your DharRide token is: ${input.otp}.`;
  }

  public async sendOtp(input: SmsOtpDispatchInput): Promise<SmsDispatchResult> {
    const clientReferenceId = HttpSmsGatewayAdapter.buildClientReferenceId(input);
    const message = HttpSmsGatewayAdapter.formatOtpMessage(input);
    const endpoint = `${this.baseUrl}/api/dispatch/sms`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${this.dispatchSecret}`,
        },
        body: JSON.stringify({
          to: input.phone,
          message,
          clientReferenceId,
        }),
        signal: controller.signal,
      });

      let payload: Record<string, unknown> | null = null;
      try {
        payload = (await response.json()) as Record<string, unknown>;
      } catch {
        payload = null;
      }

      if (response.status === 429) {
        this.logger?.warn('SMSGate dispatch rate-limited', {
          purpose: input.purpose,
          status: response.status,
        });
        throw new AppError(
          'Too many SMS dispatch requests. Please try again shortly.',
          429,
          'RATE_LIMIT_EXCEEDED',
        );
      }

      if (response.status === 502 || response.status === 504) {
        this.logger?.warn('SMSGate dispatch gateway/proxy error', {
          purpose: input.purpose,
          status: response.status,
        });
        throw new AppError(
          'Unable to confirm OTP delivery via SMS gateway. Please try again later.',
          503,
          'SMS_DISPATCH_AMBIGUOUS',
        );
      }

      if (response.status >= 200 && response.status < 300) {
        const isExpected202 = response.status === 202;
        const accepted = payload?.success === true;
        const messageId =
          typeof payload?.messageId === 'string' && payload.messageId.trim().length > 0
            ? payload.messageId.trim()
            : undefined;

        if (!isExpected202 || !accepted || !messageId) {
          this.logger?.warn('SMSGate dispatch returned malformed or schema-invalid 2xx response', {
            purpose: input.purpose,
            status: response.status,
          });
          throw new AppError(
            'Unable to confirm OTP delivery via SMS gateway. Please try again later.',
            503,
            'SMS_DISPATCH_AMBIGUOUS',
          );
        }

        return {
          accepted: true,
          providerMessageId: messageId,
        };
      }

      this.logger?.warn('SMSGate dispatch rejected', {
        purpose: input.purpose,
        status: response.status,
      });
      throw new AppError(
        'Unable to deliver OTP via SMS gateway. Please try again later.',
        503,
        'SERVICE_UNAVAILABLE',
      );
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }
      const isTimeout = error instanceof Error && error.name === 'AbortError';
      const isConfirmedNoConnect =
        !isTimeout && HttpSmsGatewayAdapter.isConfirmedPreConnectFailure(error);
      const code = isTimeout
        ? 'SMS_DISPATCH_TIMEOUT'
        : isConfirmedNoConnect
          ? 'SERVICE_UNAVAILABLE'
          : 'SMS_DISPATCH_AMBIGUOUS';

      this.logger?.warn('SMSGate dispatch request failed', {
        purpose: input.purpose,
        reason: isTimeout
          ? 'timeout'
          : isConfirmedNoConnect
            ? 'connection_refused_or_dns'
            : 'ambiguous_transport_error',
      });
      throw new AppError(
        'Unable to deliver OTP via SMS gateway. Please try again later.',
        503,
        code,
      );
    } finally {
      clearTimeout(timer);
    }
  }
}

export function createSmsGatewayFromConfig(
  options: Pick<
    EnvConfig,
    'smsGatewayEnabled' | 'smsgateBaseUrl' | 'smsgateDispatchSecret' | 'smsgateTimeoutMs'
  > & { logger?: Logger },
): SmsGatewayAdapter {
  if (
    !options.smsGatewayEnabled ||
    !options.smsgateBaseUrl ||
    !options.smsgateDispatchSecret
  ) {
    return new UnconfiguredSmsGatewayAdapter();
  }

  return new HttpSmsGatewayAdapter({
    baseUrl: options.smsgateBaseUrl,
    dispatchSecret: options.smsgateDispatchSecret,
    timeoutMs: options.smsgateTimeoutMs,
    logger: options.logger,
  });
}

