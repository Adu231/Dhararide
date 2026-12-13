import { stdin, stdout } from 'node:process';
import { loadEnvConfig } from '../config/env';
import { DatabaseConnectionManager } from '../database/connectionManager';
import { createLogger, sanitizeLogString } from '../logs/logger';
import {
  bootstrapInitialAdmin,
  MongooseAdminBootstrapRepository,
} from '../modules/auth/adminBootstrap';
import { maskPhoneNumber } from '../modules/auth/cryptoService';

async function promptHiddenPassword(promptLabel: string): Promise<string> {
  if (!stdin.isTTY) {
    return '';
  }

  stdout.write(promptLabel);
  stdin.setRawMode(true);
  stdin.resume();

  return new Promise<string>((resolve) => {
    let buffer = '';
    const onData = (chunk: Buffer) => {
      const char = chunk.toString('utf8');
      if (char === '\r' || char === '\n') {
        stdin.setRawMode(false);
        stdin.pause();
        stdin.off('data', onData);
        stdout.write('\n');
        resolve(buffer);
        return;
      }
      if (char === '\u0003') {
        stdin.setRawMode(false);
        stdin.pause();
        stdout.write('\n');
        process.exit(130);
      }
      if (char === '\u007f' || char === '\b') {
        buffer = buffer.slice(0, -1);
        return;
      }
      buffer += char;
    };
    stdin.on('data', onData);
  });
}

async function run(): Promise<void> {
  const env = loadEnvConfig();
  const logger = createLogger(env.logLevel, 'dharride-admin-bootstrap');

  if (!env.profileMongoUri) {
    throw new Error(
      'PROFILE_MONGODB_URI must be configured in environment before running Admin bootstrap.',
    );
  }

  const phone = process.env.ADMIN_BOOTSTRAP_PHONE?.trim() ?? '';
  const email = process.env.ADMIN_BOOTSTRAP_EMAIL?.trim() || undefined;
  const name = process.env.ADMIN_BOOTSTRAP_NAME?.trim() || 'DharRide Admin';
  const password =
    process.env.ADMIN_BOOTSTRAP_PASSWORD ??
    (await promptHiddenPassword('Enter initial Admin password: '));

  const databaseManager = new DatabaseConnectionManager({
    profileMongoUri: env.profileMongoUri,
    logger,
  });

  try {
    await databaseManager.connectAll();
    const repo = new MongooseAdminBootstrapRepository(() =>
      databaseManager.getProfileConnection(),
    );

    const createdAdmin = await bootstrapInitialAdmin(
      {
        name,
        email,
        phone,
        password,
      },
      repo,
    );

    logger.info('Initial Admin account bootstrapped successfully', {
      adminId: createdAdmin.id,
      maskedPhone: maskPhoneNumber(createdAdmin.phone),
      hasEmail: Boolean(createdAdmin.email),
    });
  } finally {
    await databaseManager.closeAll();
  }
}

run().catch((error: unknown) => {
  const safeReason =
    error instanceof Error ? sanitizeLogString(error.message) : 'Bootstrap failed';
  process.stderr.write(
    `${JSON.stringify({
      timestamp: new Date().toISOString(),
      level: 'error',
      service: 'dharride-admin-bootstrap',
      message: 'Admin bootstrap aborted',
      reason: safeReason,
    })}\n`,
  );
  process.exit(1);
});

