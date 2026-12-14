import fs from 'node:fs';
import path from 'node:path';
import {
  cert,
  getApps,
  initializeApp,
  type App,
  type ServiceAccount,
} from 'firebase-admin/app';
import { getMessaging, type Messaging } from 'firebase-admin/messaging';
import { type Logger, sanitizeLogString } from '../../logs/logger';
import {
  type FcmGateway,
  type FcmTokenSendInput,
  type FcmTokenSendResult,
} from './push.types';

const PERMANENT_INVALID_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
  'messaging/mismatched-credential',
]);

const RETRYABLE_ERROR_CODES = new Set([
  'messaging/internal-error',
  'messaging/server-unavailable',
  'messaging/message-rate-exceeded',
  'messaging/device-message-rate-exceeded',
  'messaging/topics-message-rate-exceeded',
  'messaging/quota-exceeded',
  'messaging/unavailable',
]);

export class UnconfiguredFcmGateway implements FcmGateway {
  public readonly isConfigured = false;
  public readonly providerName = 'unconfigured';

  public async sendToToken(_input: FcmTokenSendInput): Promise<FcmTokenSendResult> {
    return {
      ok: false,
      errorCode: 'FCM_NOT_CONFIGURED',
      errorMessage: 'Firebase Cloud Messaging Admin SDK is not configured.',
      permanentInvalidToken: false,
      retryable: false,
    };
  }
}

export interface FirebaseAdminConfig {
  enabled: boolean;
  projectId?: string;
  clientEmail?: string;
  privateKey?: string;
  serviceAccountPath?: string;
}

function loadServiceAccountFromFile(
  filePath: string,
  logger: Logger,
): ServiceAccount | null {
  try {
    const resolved = path.resolve(filePath);
    if (!fs.existsSync(resolved)) {
      logger.warn('Firebase service account file path does not exist; FCM disabled safely');
      return null;
    }
    const raw = fs.readFileSync(resolved, 'utf8');
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const projectId =
      typeof parsed.project_id === 'string'
        ? parsed.project_id
        : typeof parsed.projectId === 'string'
          ? parsed.projectId
          : '';
    const clientEmail =
      typeof parsed.client_email === 'string'
        ? parsed.client_email
        : typeof parsed.clientEmail === 'string'
          ? parsed.clientEmail
          : '';
    const privateKey =
      typeof parsed.private_key === 'string'
        ? parsed.private_key
        : typeof parsed.privateKey === 'string'
          ? parsed.privateKey
          : '';
    if (!projectId || !clientEmail || !privateKey) {
      logger.warn('Firebase service account JSON is incomplete; FCM disabled safely');
      return null;
    }
    return { projectId, clientEmail, privateKey };
  } catch (error) {
    logger.warn('Unable to read Firebase service account credentials file; FCM disabled safely', {
      reason:
        error instanceof Error
          ? sanitizeLogString(error.message)
          : 'Invalid credentials file',
    });
    return null;
  }
}

export class FirebaseAdminFcmGateway implements FcmGateway {
  public readonly isConfigured: boolean;
  public readonly providerName = 'firebase-admin';
  private readonly messaging: Messaging | null;
  private readonly logger: Logger;

  constructor(options: { config: FirebaseAdminConfig; logger: Logger }) {
    this.logger = options.logger;

    if (!options.config.enabled) {
      this.isConfigured = false;
      this.messaging = null;
      return;
    }

    let serviceAccount: ServiceAccount | null = null;
    if (options.config.serviceAccountPath) {
      serviceAccount = loadServiceAccountFromFile(
        options.config.serviceAccountPath,
        this.logger,
      );
    } else if (
      options.config.projectId &&
      options.config.clientEmail &&
      options.config.privateKey
    ) {
      serviceAccount = {
        projectId: options.config.projectId,
        clientEmail: options.config.clientEmail,
        privateKey: options.config.privateKey.replace(/\\n/g, '\n'),
      };
    }

    if (!serviceAccount) {
      this.logger.warn(
        'FCM_ENABLED=true but Firebase Admin credentials are missing; FCM gateway disabled safely',
      );
      this.isConfigured = false;
      this.messaging = null;
      return;
    }

    try {
      const appName = 'dharride-fcm';
      const existing = getApps().find((a) => a.name === appName);
      const app: App =
        existing ??
        initializeApp(
          {
            credential: cert(serviceAccount),
          },
          appName,
        );
      this.messaging = getMessaging(app);
      this.isConfigured = true;
      this.logger.info('Firebase Admin FCM gateway initialized', {
        projectId: serviceAccount.projectId,
      });
    } catch (error) {
      this.logger.warn(
        'Failed to initialize Firebase Admin SDK; FCM gateway disabled safely',
        {
          reason:
            error instanceof Error
              ? sanitizeLogString(error.message)
              : 'Firebase init error',
        },
      );
      this.messaging = null;
      this.isConfigured = false;
    }
  }

  public async sendToToken(input: FcmTokenSendInput): Promise<FcmTokenSendResult> {
    if (!this.isConfigured || !this.messaging) {
      return {
        ok: false,
        errorCode: 'FCM_NOT_CONFIGURED',
        errorMessage: 'Firebase Cloud Messaging Admin SDK is not configured.',
        permanentInvalidToken: false,
        retryable: false,
      };
    }

    try {
      const messageId = await this.messaging.send({
        token: input.token,
        notification: {
          title: input.title,
          body: input.body,
        },
        data: input.data,
        android: {
          priority: 'high',
          notification: {
            channelId: input.androidChannelId ?? 'dharride_silent_updates',
          },
        },
      });
      return {
        ok: true,
        messageId,
        permanentInvalidToken: false,
        retryable: false,
      };
    } catch (error) {
      const code =
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        typeof (error as { code?: unknown }).code === 'string'
          ? (error as { code: string }).code
          : 'messaging/unknown';
      const rawMessage =
        error instanceof Error ? sanitizeLogString(error.message) : 'FCM send error';

      const permanentInvalid =
        PERMANENT_INVALID_TOKEN_CODES.has(code) ||
        (code === 'messaging/invalid-argument' &&
          rawMessage.toLowerCase().includes('registration token'));

      const retryable = !permanentInvalid && RETRYABLE_ERROR_CODES.has(code);

      return {
        ok: false,
        errorCode: code,
        errorMessage: rawMessage,
        permanentInvalidToken: permanentInvalid,
        retryable,
      };
    }
  }
}

export function createFcmGatewayFromConfig(options: {
  config: FirebaseAdminConfig;
  logger: Logger;
}): FcmGateway {
  if (!options.config.enabled) {
    return new UnconfiguredFcmGateway();
  }
  return new FirebaseAdminFcmGateway(options);
}

