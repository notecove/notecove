/**
 * NCE1: the on-disk format for encrypted storage-directory files.
 *
 * Layout (all integers little-endian):
 *
 *   header (HEADER_BYTES = 53)
 *     magic    "NCE1"   4
 *     version  u8       1   (currently 1)
 *     keyId             16  (identifies the content key; supports rotation)
 *     salt              32  (random per file; feeds the per-file key derivation)
 *   frame*
 *     length   u32      4   PLAINTEXT length of this frame
 *     nonce             12  random per frame
 *     sealed            length + 16   AES-256-GCM ciphertext || tag
 *
 * fileKey = HKDF-SHA256(contentKey, salt, "notecove-nce1-file", 32).
 * AAD for every frame = header bytes || length field, so a frame cannot be
 * replayed into a file with a different keyId, and the length prefix is
 * authenticated even though it is stored in the clear.
 *
 * Because the length field is the plaintext length, the logical (decrypted)
 * size and every frame's logical offset can be computed by scanning lengths
 * alone, without decrypting. A log gets one frame per append; a blob is split
 * into BLOB_FRAME_BYTES frames so ranged reads decrypt only what they overlap.
 *
 * A final frame that is incomplete (crash mid-append) is dropped and reported.
 * Anything else that fails authentication is an error.
 *
 * This module must stay free of Node imports: shared also runs in iOS
 * JavaScriptCore.
 */

import {
  AES_256_KEY_BYTES,
  AES_GCM_NONCE_BYTES,
  AES_GCM_TAG_BYTES,
  CryptoError,
  type CryptoProvider,
} from './crypto-provider.js';

export const NCE1_MAGIC = new Uint8Array([0x4e, 0x43, 0x45, 0x31]); // "NCE1"
export const NCE1_VERSION = 1;
export const KEY_ID_BYTES = 16;
export const SALT_BYTES = 32;
export const HEADER_BYTES = 4 + 1 + KEY_ID_BYTES + SALT_BYTES;
const LENGTH_FIELD_BYTES = 4;
export const FRAME_OVERHEAD_BYTES = LENGTH_FIELD_BYTES + AES_GCM_NONCE_BYTES + AES_GCM_TAG_BYTES;
export const MAX_FRAME_PLAINTEXT_BYTES = 16 * 1024 * 1024;
export const BLOB_FRAME_BYTES = 64 * 1024;
export const FILE_KEY_INFO = 'notecove-nce1-file';

export class Nce1FormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'Nce1FormatError';
  }
}

export class Nce1AuthError extends Error {
  constructor(message = 'NCE1 authentication failed') {
    super(message);
    this.name = 'Nce1AuthError';
  }
}

export interface Nce1Header {
  keyId: Uint8Array;
  salt: Uint8Array;
}

export interface FrameInfo {
  /** Byte offset of the frame's length field within the file */
  physicalOffset: number;
  /** Offset of the frame's first plaintext byte in the logical stream */
  logicalOffset: number;
  plaintextLength: number;
}

export interface ScanResult {
  header: Nce1Header;
  frames: FrameInfo[];
  /** Total plaintext bytes in all complete frames */
  logicalSize: number;
  /** Physical length of header plus all complete frames (where a writer may resume) */
  validLength: number;
  /** True if bytes follow the last complete frame */
  torn: boolean;
}

export interface DecodeResult {
  plaintext: Uint8Array;
  logicalSize: number;
  validLength: number;
  tornTail: { reason: 'incomplete' | 'auth' } | null;
}

export interface DecodeOptions {
  /**
   * Treat a complete final frame that fails authentication as a torn tail
   * instead of throwing. Only safe once the key is known to be right
   * (e.g. an earlier frame, or a prior open, authenticated).
   */
  tolerateFinalFrameAuthFailure?: boolean;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

function u32le(n: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, n, true);
  return out;
}

export function createHeader(crypto: CryptoProvider, keyId: Uint8Array): Nce1Header {
  if (keyId.length !== KEY_ID_BYTES) {
    throw new Nce1FormatError(`keyId must be ${KEY_ID_BYTES} bytes`);
  }
  return { keyId: keyId.slice(), salt: crypto.randomBytes(SALT_BYTES) };
}

export function encodeHeader(header: Nce1Header): Uint8Array {
  const out = new Uint8Array(HEADER_BYTES);
  out.set(NCE1_MAGIC, 0);
  out[4] = NCE1_VERSION;
  out.set(header.keyId, 5);
  out.set(header.salt, 5 + KEY_ID_BYTES);
  return out;
}

export function decodeHeader(file: Uint8Array): Nce1Header {
  if (file.length < HEADER_BYTES) {
    throw new Nce1FormatError('NCE1 header is incomplete');
  }
  for (let i = 0; i < NCE1_MAGIC.length; i++) {
    if (file[i] !== NCE1_MAGIC[i]) throw new Nce1FormatError('Not an NCE1 file');
  }
  if (file[4] !== NCE1_VERSION) {
    throw new Nce1FormatError(`Unsupported NCE1 version ${file[4]}`);
  }
  return {
    keyId: file.slice(5, 5 + KEY_ID_BYTES),
    salt: file.slice(5 + KEY_ID_BYTES, HEADER_BYTES),
  };
}

export function deriveFileKey(
  crypto: CryptoProvider,
  contentKey: Uint8Array,
  header: Nce1Header
): Uint8Array {
  return crypto.hkdfSha256(
    contentKey,
    header.salt,
    new TextEncoder().encode(FILE_KEY_INFO),
    AES_256_KEY_BYTES
  );
}

function frameAad(headerBytes: Uint8Array, length: Uint8Array): Uint8Array {
  return concatBytes([headerBytes, length]);
}

/** Encode one frame. The result is appended to the file as-is. */
export function encodeFrame(
  crypto: CryptoProvider,
  fileKey: Uint8Array,
  header: Nce1Header,
  plaintext: Uint8Array
): Uint8Array {
  if (plaintext.length > MAX_FRAME_PLAINTEXT_BYTES) {
    throw new Nce1FormatError(
      `Frame plaintext of ${plaintext.length} bytes exceeds ${MAX_FRAME_PLAINTEXT_BYTES}`
    );
  }
  const length = u32le(plaintext.length);
  const nonce = crypto.randomBytes(AES_GCM_NONCE_BYTES);
  const sealed = crypto.aesGcmSeal(
    fileKey,
    nonce,
    plaintext,
    frameAad(encodeHeader(header), length)
  );
  return concatBytes([length, nonce, sealed]);
}

/** Encode a whole blob body (no header) as BLOB_FRAME_BYTES frames. Empty input gives no frames. */
export function encodeBlob(
  crypto: CryptoProvider,
  fileKey: Uint8Array,
  header: Nce1Header,
  plaintext: Uint8Array
): Uint8Array {
  const frames: Uint8Array[] = [];
  for (let pos = 0; pos < plaintext.length; pos += BLOB_FRAME_BYTES) {
    frames.push(
      encodeFrame(crypto, fileKey, header, plaintext.subarray(pos, pos + BLOB_FRAME_BYTES))
    );
  }
  return concatBytes(frames);
}

/** Walk frame lengths without decrypting. */
export function scanFrames(file: Uint8Array): ScanResult {
  const header = decodeHeader(file);
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const frames: FrameInfo[] = [];
  let pos = HEADER_BYTES;
  let logical = 0;
  let torn = false;

  while (pos < file.length) {
    if (file.length - pos < LENGTH_FIELD_BYTES) {
      torn = true;
      break;
    }
    const plaintextLength = view.getUint32(pos, true);
    if (plaintextLength > MAX_FRAME_PLAINTEXT_BYTES) {
      throw new Nce1FormatError(`Impossible frame length ${plaintextLength} at offset ${pos}`);
    }
    const frameBytes = plaintextLength + FRAME_OVERHEAD_BYTES;
    if (file.length - pos < frameBytes) {
      torn = true;
      break;
    }
    frames.push({ physicalOffset: pos, logicalOffset: logical, plaintextLength });
    logical += plaintextLength;
    pos += frameBytes;
  }

  return { header, frames, logicalSize: logical, validLength: pos, torn };
}

function openFrame(
  crypto: CryptoProvider,
  fileKey: Uint8Array,
  file: Uint8Array,
  headerBytes: Uint8Array,
  frame: FrameInfo
): Uint8Array {
  const start = frame.physicalOffset;
  const length = file.subarray(start, start + LENGTH_FIELD_BYTES);
  const nonce = file.subarray(
    start + LENGTH_FIELD_BYTES,
    start + LENGTH_FIELD_BYTES + AES_GCM_NONCE_BYTES
  );
  const sealed = file.subarray(
    start + LENGTH_FIELD_BYTES + AES_GCM_NONCE_BYTES,
    start + frame.plaintextLength + FRAME_OVERHEAD_BYTES
  );
  try {
    return crypto.aesGcmOpen(fileKey, nonce, sealed, frameAad(headerBytes, length));
  } catch (e) {
    if (e instanceof CryptoError) throw new Nce1AuthError();
    throw e;
  }
}

/** Decrypt one frame (as located by {@link scanFrames}) of an NCE1 file. */
export function decryptFrame(
  crypto: CryptoProvider,
  fileKey: Uint8Array,
  file: Uint8Array,
  frame: FrameInfo
): Uint8Array {
  return openFrame(crypto, fileKey, file, file.subarray(0, HEADER_BYTES), frame);
}

export function decodeFile(
  crypto: CryptoProvider,
  fileKey: Uint8Array,
  file: Uint8Array,
  options: DecodeOptions = {}
): DecodeResult {
  const scan = scanFrames(file);
  const headerBytes = file.subarray(0, HEADER_BYTES);
  const parts: Uint8Array[] = [];
  let validLength = scan.validLength;
  let tornTail: DecodeResult['tornTail'] = scan.torn ? { reason: 'incomplete' } : null;
  let logicalSize = scan.logicalSize;

  for (let i = 0; i < scan.frames.length; i++) {
    const frame = scan.frames.at(i);
    if (!frame) break;
    try {
      parts.push(openFrame(crypto, fileKey, file, headerBytes, frame));
    } catch (e) {
      const isFinal = i === scan.frames.length - 1 && !scan.torn;
      if (e instanceof Nce1AuthError && isFinal && options.tolerateFinalFrameAuthFailure) {
        validLength = frame.physicalOffset;
        logicalSize = frame.logicalOffset;
        tornTail = { reason: 'auth' };
        break;
      }
      throw e;
    }
  }

  return { plaintext: concatBytes(parts), logicalSize, validLength, tornTail };
}

/**
 * Decrypt only the frames overlapping logical range [start, end), clamped to
 * the file's logical size.
 */
export function readLogicalRange(
  crypto: CryptoProvider,
  fileKey: Uint8Array,
  file: Uint8Array,
  start: number,
  end: number
): Uint8Array {
  const scan = scanFrames(file);
  const from = Math.max(0, start);
  const to = Math.min(end, scan.logicalSize);
  if (to <= from) return new Uint8Array(0);

  const headerBytes = file.subarray(0, HEADER_BYTES);
  const parts: Uint8Array[] = [];
  for (const frame of scan.frames) {
    const frameEnd = frame.logicalOffset + frame.plaintextLength;
    if (frameEnd <= from) continue;
    if (frame.logicalOffset >= to) break;
    const plain = openFrame(crypto, fileKey, file, headerBytes, frame);
    parts.push(
      plain.subarray(
        Math.max(from, frame.logicalOffset) - frame.logicalOffset,
        Math.min(to, frameEnd) - frame.logicalOffset
      )
    );
  }
  return concatBytes(parts);
}
