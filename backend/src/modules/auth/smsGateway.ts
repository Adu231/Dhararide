import { AppError } from '../../utils/appError';

export interface SmsOtpDispatchInput {
  phone: string;
  otp: string;
  purpose: 'app_login' | 'admin_2fa' | 'admin_step_up';
  ttlSeconds: number;
}

export interface SmsDispatchResult {
  accepted: boolean;
  providerMessageId?: string;
}

/**
 * Isolated gateway contract for SMSGate integration in a later phase.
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

