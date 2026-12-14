import crypto from 'node:crypto';
import { type Logger, sanitizeLogString } from '../logs/logger';
import { AppError } from '../utils/appError';
import {
  type HeadPrivateObjectResult,
  type PrivateStorageProvider,
  type PutPrivateObjectInput,
  type PutPrivateObjectResult,
  type SignedUrlResult,
} from './privateStorage';

export interface CloudflareR2Config {
  accountId?: string;
  bucketName?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  endpoint?: string;
  region?: string;
  defaultSignedUrlTtlSeconds?: number;
  requestTimeoutMs?: number;
  logger: Logger;
  fetchFn?: typeof fetch;
}

const DEFAULT_SIGNED_URL_TTL_SECONDS = 120;
const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

function formatAmzDates(date: Date): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8),
  };
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function encodeKeyPath(key: string): string {
  return key
    .split('/')
    .map((segment) => encodeRfc3986(segment))
    .join('/');
}

/**
 * Cloudflare R2 private S3-compatible object storage provider.
 * Uses AWS Signature Version 4 directly via Node crypto + native fetch without
 * introducing heavy cloud SDK dependencies or hardcoded credentials.
 */
export class CloudflareR2StorageProvider implements PrivateStorageProvider {
  public readonly providerName = 'cloudflare-r2';
  public readonly isConfigured: boolean;

  private readonly bucketName?: string;
  private readonly accessKeyId?: string;
  private readonly secretAccessKey?: string;
  private readonly endpointUrl?: URL;
  private readonly region: string;
  private readonly defaultSignedUrlTtlSeconds: number;
  private readonly requestTimeoutMs: number;
  private readonly logger: Logger;
  private readonly fetchFn: typeof fetch;

  constructor(config: CloudflareR2Config) {
    this.logger = config.logger;
    this.region = config.region?.trim() || 'auto';
    this.defaultSignedUrlTtlSeconds =
      config.defaultSignedUrlTtlSeconds ?? DEFAULT_SIGNED_URL_TTL_SECONDS;
    this.requestTimeoutMs = config.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
    this.fetchFn = config.fetchFn ?? globalThis.fetch;

    const hasAll = Boolean(
      config.accountId &&
        config.bucketName &&
        config.accessKeyId &&
        config.secretAccessKey,
    );

    if (hasAll) {
      this.bucketName = config.bucketName!.trim();
      this.accessKeyId = config.accessKeyId!.trim();
      this.secretAccessKey = config.secretAccessKey!.trim();
      const rawEndpoint =
        config.endpoint?.trim() ||
        `https://${config.accountId!.trim()}.r2.cloudflarestorage.com`;
      this.endpointUrl = new URL(rawEndpoint);
      this.isConfigured = true;
    } else {
      this.isConfigured = false;
    }
  }

  private assertConfigured(): {
    bucketName: string;
    accessKeyId: string;
    secretAccessKey: string;
    endpointUrl: URL;
  } {
    if (
      !this.isConfigured ||
      !this.bucketName ||
      !this.accessKeyId ||
      !this.secretAccessKey ||
      !this.endpointUrl
    ) {
      throw new AppError(
        'Private KYC storage provider (Cloudflare R2) is not configured.',
        503,
        'STORAGE_UNCONFIGURED',
      );
    }
    return {
      bucketName: this.bucketName,
      accessKeyId: this.accessKeyId,
      secretAccessKey: this.secretAccessKey,
      endpointUrl: this.endpointUrl,
    };
  }

  private deriveSigningKey(
    secretAccessKey: string,
    dateStamp: string,
  ): Buffer {
    const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
    const kRegion = hmacSha256(kDate, this.region);
    const kService = hmacSha256(kRegion, 's3');
    return hmacSha256(kService, 'aws4_request');
  }

  private buildObjectUriPath(bucketName: string, key: string): string {
    const cleanKey = key.replace(/^\/+/, '');
    return `/${encodeRfc3986(bucketName)}/${encodeKeyPath(cleanKey)}`;
  }

  public async putPrivateObject(
    input: PutPrivateObjectInput,
  ): Promise<PutPrivateObjectResult> {
    const creds = this.assertConfigured();
    const uriPath = this.buildObjectUriPath(creds.bucketName, input.key);
    const now = new Date();
    const { amzDate, dateStamp } = formatAmzDates(now);
    const payloadHash = sha256Hex(input.body);

    const headerMap: Record<string, string> = {
      'content-type': input.contentType,
      host: creds.endpointUrl.host,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
    };

    if (input.metadata) {
      for (const [metaKey, metaVal] of Object.entries(input.metadata)) {
        const cleanMetaKey = metaKey.trim().toLowerCase().replace(/[^a-z0-9-]/g, '');
        if (cleanMetaKey) {
          headerMap[`x-amz-meta-${cleanMetaKey}`] = metaVal.trim();
        }
      }
    }

    const sortedKeys = Object.keys(headerMap).sort();
    const canonicalHeaders = sortedKeys
      .map((k) => `${k}:${headerMap[k]}\n`)
      .join('');
    const signedHeaders = sortedKeys.join(';');

    const canonicalRequest = [
      'PUT',
      uriPath,
      '',
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join('\n');

    const credentialScope = `${dateStamp}/${this.region}/s3/aws4_request`;
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      credentialScope,
      sha256Hex(canonicalRequest),
    ].join('\n');

    const signingKey = this.deriveSigningKey(creds.secretAccessKey, dateStamp);
    const signature = crypto
      .createHmac('sha256', signingKey)
      .update(stringToSign, 'utf8')
      .digest('hex');

    const authorization = `AWS4-HMAC-SHA256 Credential=${creds.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

    const targetUrl = new URL(uriPath, creds.endpointUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.requestTimeoutMs);

    try {
      const response = await this.fetchFn(targetUrl.toString(), {
        method: 'PUT',
        headers: {
          ...headerMap,
          authorization,
        },
        body: new Uint8Array(input.body),
        signal: controller.signal,
      });

      if (!response.ok) {
        this.logger.error('R2 object upload failed', {
          statusCode: response.status,
          bucket: creds.bucketName,
        });
        throw new AppError(
          'Failed to upload document to private object storage.',
          502,
          'STORAGE_UPLOAD_FAILED',
        );
      }

      return {
        key: input.key,
        etag: response.headers.get('etag')?.replace(/"/g, ''),
        sizeBytes: input.body.length,
      };
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }
      const safeReason =
        error instanceof Error ? sanitizeLogString(error.message) : 'Upload error';
      this.logger.error('R2 storage request error', { reason: safeReason });
      throw new AppError(
        'Private object storage service is unavailable.',
        502,
        'STORAGE_UPLOAD_FAILED',
      );
    } finally {
      clearTimeout(timer);
    }
  }

  public async headObject(key: string): Promise<HeadPrivateObjectResult | null> {
    const creds = this.assertConfigured();
    const uriPath = this.buildObjectUriPath(creds.bucketName, key);
    const now = new Date();
    const { amzDate, dateStamp } = formatAmzDates(now);
    const payloadHash = sha256Hex('');

    const headerMap: Record<string, string> = {
      host: creds.endpointUrl.host,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
    };

    const sortedKeys = Object.keys(headerMap).sort();
    const canonicalHeaders = sortedKeys
      .map((k) => `${k}:${headerMap[k]}\n`)
      .join('');
    const signedHeaders = sortedKeys.join(';');

    const canonicalRequest = [
      'HEAD',
      uriPath,
      '',
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join('\n');

    const credentialScope = `${dateStamp}/${this.region}/s3/aws4_request`;
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      credentialScope,
      sha256Hex(canonicalRequest),
    ].join('\n');

    const signingKey = this.deriveSigningKey(creds.secretAccessKey, dateStamp);
    const signature = crypto
      .createHmac('sha256', signingKey)
      .update(stringToSign, 'utf8')
      .digest('hex');

    const authorization = `AWS4-HMAC-SHA256 Credential=${creds.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

    const targetUrl = new URL(uriPath, creds.endpointUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.requestTimeoutMs);

    try {
      const response = await this.fetchFn(targetUrl.toString(), {
        method: 'HEAD',
        headers: { ...headerMap, authorization },
        signal: controller.signal,
      });
      if (response.status === 404) {
        return null;
      }
      if (!response.ok) {
        throw new AppError(
          'Failed to inspect object metadata in private storage.',
          502,
          'STORAGE_HEAD_FAILED',
        );
      }
      const len = Number(response.headers.get('content-length') ?? '0');
      return {
        key,
        sizeBytes: Number.isFinite(len) ? len : 0,
        etag: response.headers.get('etag')?.replace(/"/g, ''),
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      const safeReason =
        error instanceof Error ? sanitizeLogString(error.message) : 'Head error';
      this.logger.error('R2 head object failed', { reason: safeReason });
      throw new AppError(
        'Private object storage service is unavailable.',
        502,
        'STORAGE_HEAD_FAILED',
      );
    } finally {
      clearTimeout(timer);
    }
  }

  public async getObject(key: string): Promise<Buffer> {
    const creds = this.assertConfigured();
    const uriPath = this.buildObjectUriPath(creds.bucketName, key);
    const now = new Date();
    const { amzDate, dateStamp } = formatAmzDates(now);
    const payloadHash = sha256Hex('');

    const headerMap: Record<string, string> = {
      host: creds.endpointUrl.host,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
    };

    const sortedKeys = Object.keys(headerMap).sort();
    const canonicalHeaders = sortedKeys
      .map((k) => `${k}:${headerMap[k]}\n`)
      .join('');
    const signedHeaders = sortedKeys.join(';');

    const canonicalRequest = [
      'GET',
      uriPath,
      '',
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join('\n');

    const credentialScope = `${dateStamp}/${this.region}/s3/aws4_request`;
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      credentialScope,
      sha256Hex(canonicalRequest),
    ].join('\n');

    const signingKey = this.deriveSigningKey(creds.secretAccessKey, dateStamp);
    const signature = crypto
      .createHmac('sha256', signingKey)
      .update(stringToSign, 'utf8')
      .digest('hex');

    const authorization = `AWS4-HMAC-SHA256 Credential=${creds.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

    const targetUrl = new URL(uriPath, creds.endpointUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.requestTimeoutMs);

    try {
      const response = await this.fetchFn(targetUrl.toString(), {
        method: 'GET',
        headers: { ...headerMap, authorization },
        signal: controller.signal,
      });
      if (response.status === 404) {
        throw new AppError(
          'Backup artifact is missing from private storage.',
          404,
          'BACKUP_OBJECT_MISSING',
        );
      }
      if (!response.ok) {
        throw new AppError(
          'Failed to download object from private storage.',
          502,
          'STORAGE_DOWNLOAD_FAILED',
        );
      }
      const arr = await response.arrayBuffer();
      return Buffer.from(arr);
    } catch (error) {
      if (error instanceof AppError) throw error;
      const safeReason =
        error instanceof Error ? sanitizeLogString(error.message) : 'Download error';
      this.logger.error('R2 get object failed', { reason: safeReason });
      throw new AppError(
        'Private object storage service is unavailable.',
        502,
        'STORAGE_DOWNLOAD_FAILED',
      );
    } finally {
      clearTimeout(timer);
    }
  }

  public async deleteObject(key: string): Promise<void> {
    const creds = this.assertConfigured();
    const uriPath = this.buildObjectUriPath(creds.bucketName, key);
    const now = new Date();
    const { amzDate, dateStamp } = formatAmzDates(now);
    const payloadHash = sha256Hex('');

    const headerMap: Record<string, string> = {
      host: creds.endpointUrl.host,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
    };

    const sortedKeys = Object.keys(headerMap).sort();
    const canonicalHeaders = sortedKeys
      .map((k) => `${k}:${headerMap[k]}\n`)
      .join('');
    const signedHeaders = sortedKeys.join(';');

    const canonicalRequest = [
      'DELETE',
      uriPath,
      '',
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join('\n');

    const credentialScope = `${dateStamp}/${this.region}/s3/aws4_request`;
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      credentialScope,
      sha256Hex(canonicalRequest),
    ].join('\n');

    const signingKey = this.deriveSigningKey(creds.secretAccessKey, dateStamp);
    const signature = crypto
      .createHmac('sha256', signingKey)
      .update(stringToSign, 'utf8')
      .digest('hex');

    const authorization = `AWS4-HMAC-SHA256 Credential=${creds.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

    const targetUrl = new URL(uriPath, creds.endpointUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.requestTimeoutMs);

    try {
      const response = await this.fetchFn(targetUrl.toString(), {
        method: 'DELETE',
        headers: {
          ...headerMap,
          authorization,
        },
        signal: controller.signal,
      });

      if (!response.ok && response.status !== 404) {
        this.logger.warn('R2 object cleanup returned non-OK status', {
          statusCode: response.status,
        });
      }
    } catch (error) {
      const safeReason =
        error instanceof Error ? sanitizeLogString(error.message) : 'Delete error';
      this.logger.warn('R2 object delete failed', { reason: safeReason });
    } finally {
      clearTimeout(timer);
    }
  }

  public async createSignedReadUrl(
    key: string,
    expiresInSeconds = this.defaultSignedUrlTtlSeconds,
  ): Promise<SignedUrlResult> {
    const creds = this.assertConfigured();
    const boundedTtl = Math.min(Math.max(30, Math.floor(expiresInSeconds)), 600);
    const uriPath = this.buildObjectUriPath(creds.bucketName, key);
    const now = new Date();
    const { amzDate, dateStamp } = formatAmzDates(now);
    const credentialScope = `${dateStamp}/${this.region}/s3/aws4_request`;

    const queryParams: Record<string, string> = {
      'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
      'X-Amz-Credential': `${creds.accessKeyId}/${credentialScope}`,
      'X-Amz-Date': amzDate,
      'X-Amz-Expires': String(boundedTtl),
      'X-Amz-SignedHeaders': 'host',
    };

    const canonicalQuery = Object.keys(queryParams)
      .sort()
      .map((k) => `${encodeRfc3986(k)}=${encodeRfc3986(queryParams[k])}`)
      .join('&');

    const canonicalHeaders = `host:${creds.endpointUrl.host}\n`;
    const canonicalRequest = [
      'GET',
      uriPath,
      canonicalQuery,
      canonicalHeaders,
      'host',
      'UNSIGNED-PAYLOAD',
    ].join('\n');

    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      credentialScope,
      sha256Hex(canonicalRequest),
    ].join('\n');

    const signingKey = this.deriveSigningKey(creds.secretAccessKey, dateStamp);
    const signature = crypto
      .createHmac('sha256', signingKey)
      .update(stringToSign, 'utf8')
      .digest('hex');

    const signedUrl = `${creds.endpointUrl.origin}${uriPath}?${canonicalQuery}&X-Amz-Signature=${signature}`;

    return {
      signedUrl,
      expiresInSeconds: boundedTtl,
    };
  }
}

