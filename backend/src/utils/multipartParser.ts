import { type Request } from 'express';
import { AppError } from './appError';

export interface ParsedMultipartFile {
  fieldName: string;
  originalFilename?: string;
  declaredMimeType?: string;
  buffer: Buffer;
}

export interface ParsedMultipartPayload {
  fields: Record<string, string>;
  file?: ParsedMultipartFile;
}

function extractBoundary(contentType: string | undefined): string {
  if (!contentType || !contentType.toLowerCase().includes('multipart/form-data')) {
    throw new AppError(
      'Request must use multipart/form-data content type.',
      400,
      'INVALID_CONTENT_TYPE',
    );
  }
  const match = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType);
  const boundary = (match?.[1] ?? match?.[2] ?? '').trim();
  if (!boundary) {
    throw new AppError(
      'Missing multipart boundary header.',
      400,
      'INVALID_MULTIPART_PAYLOAD',
    );
  }
  return boundary;
}

function parseHeadersBlock(rawHeaderBlock: string): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const line of rawHeaderBlock.split('\r\n')) {
    const colonIndex = line.indexOf(':');
    if (colonIndex <= 0) continue;
    const key = line.slice(0, colonIndex).trim().toLowerCase();
    const val = line.slice(colonIndex + 1).trim();
    headers[key] = val;
  }
  return headers;
}

export async function parseSingleFileMultipart(
  req: Request,
  options: { maxFileSizeBytes: number; expectedFileField?: string },
): Promise<ParsedMultipartPayload> {
  const boundary = extractBoundary(req.header('content-type'));
  const maxBodyBytes = options.maxFileSizeBytes + 64 * 1024;
  const expectedField = options.expectedFileField ?? 'file';

  const contentLengthHeader = req.header('content-length');
  if (contentLengthHeader) {
    const declaredLength = Number(contentLengthHeader);
    if (Number.isFinite(declaredLength) && declaredLength > maxBodyBytes) {
      throw new AppError(
        `Uploaded payload exceeds the ${Math.round(options.maxFileSizeBytes / (1024 * 1024))} MB limit.`,
        413,
        'FILE_TOO_LARGE',
      );
    }
  }

  const rawBody = await new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    req.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes > maxBodyBytes) {
        req.pause();
        fail(
          new AppError(
            `Uploaded file exceeds the maximum allowed size (${options.maxFileSizeBytes} bytes).`,
            413,
            'FILE_TOO_LARGE',
          ),
        );
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks, totalBytes));
    });

    req.on('error', (err) => {
      fail(
        err instanceof AppError
          ? err
          : new AppError('Failed reading upload stream.', 400, 'UPLOAD_READ_FAILED'),
      );
    });
  });

  if (rawBody.length === 0) {
    throw new AppError('Multipart body cannot be empty.', 400, 'INVALID_MULTIPART_PAYLOAD');
  }

  const delimiter = Buffer.from(`--${boundary}`);
  const headerSep = Buffer.from('\r\n\r\n');
  const fields: Record<string, string> = {};
  let parsedFile: ParsedMultipartFile | undefined;

  let cursor = rawBody.indexOf(delimiter);
  if (cursor === -1) {
    throw new AppError('Invalid multipart payload structure.', 400, 'INVALID_MULTIPART_PAYLOAD');
  }

  while (cursor !== -1) {
    const partStart = cursor + delimiter.length;
    if (rawBody.subarray(partStart, partStart + 2).equals(Buffer.from('--'))) {
      break;
    }

    const contentStart = rawBody.subarray(partStart, partStart + 2).equals(Buffer.from('\r\n'))
      ? partStart + 2
      : partStart;

    const nextBoundary = rawBody.indexOf(delimiter, contentStart);
    if (nextBoundary === -1) {
      break;
    }

    const headerEnd = rawBody.indexOf(headerSep, contentStart);
    if (headerEnd === -1 || headerEnd >= nextBoundary) {
      cursor = nextBoundary;
      continue;
    }

    const headers = parseHeadersBlock(
      rawBody.subarray(contentStart, headerEnd).toString('utf8'),
    );
    const bodyStart = headerEnd + headerSep.length;
    const bodyEnd =
      nextBoundary >= 2 &&
      rawBody.subarray(nextBoundary - 2, nextBoundary).equals(Buffer.from('\r\n'))
        ? nextBoundary - 2
        : nextBoundary;
    const partBody = rawBody.subarray(bodyStart, bodyEnd);

    const disposition = headers['content-disposition'] ?? '';
    const nameMatch = /\bname="([^"]+)"/i.exec(disposition);
    const fieldName = nameMatch?.[1]?.trim();

    if (fieldName) {
      const filenameMatch = /\bfilename="([^"]*)"/i.exec(disposition);
      if (filenameMatch) {
        if (fieldName !== expectedField) {
          throw new AppError(
            `Unexpected file upload field '${fieldName}'. Expected '${expectedField}'.`,
            400,
            'INVALID_UPLOAD_FIELD',
          );
        }
        if (parsedFile) {
          throw new AppError(
            'Only one KYC file may be uploaded per request.',
            400,
            'MULTIPLE_FILES_NOT_ALLOWED',
          );
        }
        parsedFile = {
          fieldName,
          originalFilename: filenameMatch[1],
          declaredMimeType: headers['content-type'],
          buffer: partBody,
        };
      } else if (Object.keys(fields).length < 20) {
        fields[fieldName] = partBody.toString('utf8').trim();
      }
    }

    cursor = nextBoundary;
  }

  return { fields, file: parsedFile };
}

