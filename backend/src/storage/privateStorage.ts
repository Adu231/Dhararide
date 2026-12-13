export interface PutPrivateObjectInput {
  key: string;
  body: Buffer;
  contentType: string;
  metadata?: Record<string, string>;
}

export interface PutPrivateObjectResult {
  key: string;
  etag?: string;
  sizeBytes: number;
}

export interface SignedUrlResult {
  signedUrl: string;
  expiresInSeconds: number;
}

/**
 * Isolated storage abstraction for private KYC documents and future encrypted
 * backup artifacts. Business modules must depend only on this interface and
 * never write files into public directories or log object keys/signed URLs.
 */
export interface PrivateStorageProvider {
  readonly isConfigured: boolean;
  readonly providerName: string;
  putPrivateObject(input: PutPrivateObjectInput): Promise<PutPrivateObjectResult>;
  deleteObject(key: string): Promise<void>;
  createSignedReadUrl(
    key: string,
    expiresInSeconds?: number,
  ): Promise<SignedUrlResult>;
}

