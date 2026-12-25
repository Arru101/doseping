import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export interface ValidatedUpload {
  safeMime: string;
  extension: string;
  sanitizedBuffer: Buffer;
  sha256Hash: string;
  exifStripped: boolean;
  sizeBytes: number;
}

/**
 * Inspects raw file magic bytes (never trusts client Content-Type or filename extension).
 */
function detectMimeByMagicBytes(buf: Buffer): { mime: string; ext: string } | null {
  if (buf.length < 12) return null;

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: 'image/jpeg', ext: '.jpg' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { mime: 'image/png', ext: '.png' };
  }
  // WEBP: RIFF....WEBP
  if (
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return { mime: 'image/webp', ext: '.webp' };
  }
  // PDF: %PDF
  if (buf.toString('ascii', 0, 4) === '%PDF') {
    return { mime: 'application/pdf', ext: '.pdf' };
  }
  return null;
}

/**
 * Pure-binary JPEG EXIF/IPTC/XMP stripper (removes APP1..APP15 & COM markers).
 * Eliminates GPS coordinates and camera metadata without requiring native image libs.
 */
function stripJpegMetadata(buf: Buffer): { buffer: Buffer; stripped: boolean } {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) {
    return { buffer: buf, stripped: false };
  }
  const chunks: Buffer[] = [buf.subarray(0, 2)];
  let offset = 2;
  let stripped = false;

  while (offset + 4 <= buf.length) {
    if (buf[offset] !== 0xff) break;
    const marker = buf[offset + 1];
    // Start of Scan (SOS) or EOI -> copy remainder verbatim
    if (marker === 0xda || marker === 0xd9) {
      chunks.push(buf.subarray(offset));
      return { buffer: Buffer.concat(chunks), stripped };
    }
    const segLen = buf.readUInt16BE(offset + 2);
    if (segLen < 2 || offset + 2 + segLen > buf.length) break;
    // Strip APP1 (EXIF/XMP), APP2-APP15 (ICC/IPTC/etc.), COM (comment)
    const shouldStrip = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (shouldStrip) {
      stripped = true;
    } else {
      chunks.push(buf.subarray(offset, offset + 2 + segLen));
    }
    offset += 2 + segLen;
  }

  return { buffer: buf, stripped: false };
}

/**
 * Pure-binary PNG metadata chunk stripper (removes eXIf, tEXt, zTXt, iTXt).
 */
function stripPngMetadata(buf: Buffer): { buffer: Buffer; stripped: boolean } {
  const STRIP_TYPES = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt']);
  const chunks: Buffer[] = [buf.subarray(0, 8)];
  let offset = 8;
  let stripped = false;

  while (offset + 12 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    const totalChunkLen = 12 + length;
    if (offset + totalChunkLen > buf.length) break;

    if (STRIP_TYPES.has(type)) {
      stripped = true;
    } else {
      chunks.push(buf.subarray(offset, offset + totalChunkLen));
    }
    offset += totalChunkLen;
    if (type === 'IEND') break;
  }

  return { buffer: Buffer.concat(chunks), stripped };
}

export function validateAndSanitizeUpload(
  rawBuffer: Buffer,
  options: { maxBytes: number; allowPdf?: boolean }
): ValidatedUpload {
  if (!rawBuffer || rawBuffer.length === 0) {
    throw new Error('Uploaded file is empty.');
  }
  if (rawBuffer.length > options.maxBytes) {
    throw new Error(
      `File exceeds maximum allowed size of ${(options.maxBytes / (1024 * 1024)).toFixed(1)} MB.`
    );
  }

  const detected = detectMimeByMagicBytes(rawBuffer);
  if (!detected) {
    throw new Error('Unsupported or disguised file format. Allowed: JPEG, PNG, WEBP' + (options.allowPdf ? ', PDF.' : '.'));
  }
  if (detected.mime === 'application/pdf' && !options.allowPdf) {
    throw new Error('PDF files are not allowed for this upload slot.');
  }

  let sanitizedBuffer = rawBuffer;
  let exifStripped = false;

  if (detected.mime === 'image/jpeg') {
    const res = stripJpegMetadata(rawBuffer);
    sanitizedBuffer = res.buffer;
    exifStripped = res.stripped;
  } else if (detected.mime === 'image/png') {
    const res = stripPngMetadata(rawBuffer);
    sanitizedBuffer = res.buffer;
    exifStripped = res.stripped;
  } else {
    exifStripped = detected.mime === 'image/webp';
  }

  const sha256Hash = crypto.createHash('sha256').update(sanitizedBuffer).digest('hex');

  return {
    safeMime: detected.mime,
    extension: detected.ext,
    sanitizedBuffer,
    sha256Hash,
    exifStripped,
    sizeBytes: sanitizedBuffer.length,
  };
}

export function saveSanitizedFile(
  baseDir: string,
  subFolder: string,
  validated: ValidatedUpload
): string {
  const dir = path.join(baseDir, subFolder);
  fs.mkdirSync(dir, { recursive: true });
  const filename = `${Date.now()}-${crypto.randomBytes(10).toString('hex')}${validated.extension}`;
  const fullPath = path.join(dir, filename);
  fs.writeFileSync(fullPath, validated.sanitizedBuffer);
  // Return portable forward-slash relative path
  return `${subFolder}/${filename}`.replace(/\\/g, '/');
}
