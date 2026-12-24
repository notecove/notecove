/* eslint-disable @typescript-eslint/no-unnecessary-type-assertion, @typescript-eslint/no-non-null-assertion */
// Non-null assertions required for desktop's noUncheckedIndexedAccess but flagged as unnecessary/forbidden by shared's looser settings

/**
 * Frame Protocol
 *
 * Binary length-prefixed frame format for the `notecove link` <-> `notecove sync-agent`
 * wire protocol (the `ssh-frame` Transport), reused by the `local-fs` Transport for
 * interface symmetry.
 *
 * Frame layout (big-endian throughout):
 * ```
 *   offset  size   field
 *   0       4      total frame length (everything after this field: header length
 *                  field + header bytes + payload bytes)
 *   4       4      header length (bytes of UTF-8 JSON that immediately follow)
 *   8       N      header (compact JSON, i.e. JSON.stringify output with no added
 *                  whitespace — message-type-specific shape, e.g. handshake,
 *                  sync-batch, ack, sync-request, sync-response, ping, pong)
 *   8+N     M       payload (raw binary, never base64-encoded)
 * ```
 *
 * `tryDecodeFrame` is designed for incremental/streaming use: given a buffer that may
 * contain zero, one, or more frames (with a possibly-partial frame at the end), it
 * returns `null` to mean "not enough data yet" rather than throwing, so callers can
 * keep buffering stdio/socket chunks. It throws only for frames that are structurally
 * present but corrupt (oversized, truncated header-length field, invalid JSON header).
 *
 * @see ADR/architecture/headless-disconnected-mode.md, "Component: `notecove link`
 *   — Wire Protocol (`ssh-frame` Transport)".
 */

export const FRAME_LENGTH_PREFIX_SIZE = 4;
export const FRAME_HEADER_LENGTH_SIZE = 4;

/**
 * Upper bound on a single frame's declared length (header + payload), checked before
 * any attempt to read or allocate based on an untrusted length prefix. Bounds memory
 * use against a corrupt or malicious peer; chosen to comfortably fit a batch of
 * typical activity-log/CRDT-log chunks or a single attachment chunk.
 */
export const MAX_FRAME_SIZE = 64 * 1024 * 1024; // 64 MiB

export interface Frame {
  header: unknown;
  payload: Uint8Array;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8');

function writeUint32BE(buffer: Uint8Array, offset: number, value: number): void {
  buffer[offset] = (value >>> 24) & 0xff;
  buffer[offset + 1] = (value >>> 16) & 0xff;
  buffer[offset + 2] = (value >>> 8) & 0xff;
  buffer[offset + 3] = value & 0xff;
}

function readUint32BE(buffer: Uint8Array, offset: number): number {
  return (
    ((buffer[offset]! << 24) |
      (buffer[offset + 1]! << 16) |
      (buffer[offset + 2]! << 8) |
      buffer[offset + 3]!) >>>
    0
  );
}

/**
 * Serializes a frame header (any JSON-serializable value) plus an optional raw binary
 * payload into the wire format described above.
 *
 * @throws if the encoded frame would exceed {@link MAX_FRAME_SIZE}
 */
export function encodeFrame(header: unknown, payload: Uint8Array = new Uint8Array(0)): Uint8Array {
  const headerBytes = textEncoder.encode(JSON.stringify(header));
  const totalLength = FRAME_HEADER_LENGTH_SIZE + headerBytes.length + payload.length;

  if (totalLength > MAX_FRAME_SIZE) {
    throw new Error(
      `Frame too large: encoded length ${totalLength} exceeds MAX_FRAME_SIZE (${MAX_FRAME_SIZE})`
    );
  }

  const buffer = new Uint8Array(FRAME_LENGTH_PREFIX_SIZE + totalLength);
  writeUint32BE(buffer, 0, totalLength);
  writeUint32BE(buffer, FRAME_LENGTH_PREFIX_SIZE, headerBytes.length);
  buffer.set(headerBytes, FRAME_LENGTH_PREFIX_SIZE + FRAME_HEADER_LENGTH_SIZE);
  buffer.set(payload, FRAME_LENGTH_PREFIX_SIZE + FRAME_HEADER_LENGTH_SIZE + headerBytes.length);
  return buffer;
}

/**
 * Attempts to decode a single frame starting at `offset` within `buffer`.
 *
 * @returns `null` if `buffer` does not yet contain a complete frame at `offset`
 *   (caller should buffer more data and retry); otherwise the decoded frame and the
 *   number of bytes consumed (`FRAME_LENGTH_PREFIX_SIZE + totalLength`), so the caller
 *   can decode the next frame starting at `offset + bytesRead`.
 * @throws if the frame is structurally present but corrupt: declared length exceeds
 *   {@link MAX_FRAME_SIZE}, declared length is too small to even hold the header-length
 *   field, the header length exceeds the frame's declared body, or the header bytes are
 *   not valid JSON.
 */
export function tryDecodeFrame(
  buffer: Uint8Array,
  offset: number
): { frame: Frame; bytesRead: number } | null {
  if (buffer.length - offset < FRAME_LENGTH_PREFIX_SIZE) {
    return null;
  }

  const totalLength = readUint32BE(buffer, offset);

  if (totalLength > MAX_FRAME_SIZE) {
    throw new Error(
      `Frame too large: declared length ${totalLength} exceeds MAX_FRAME_SIZE (${MAX_FRAME_SIZE})`
    );
  }

  if (totalLength < FRAME_HEADER_LENGTH_SIZE) {
    throw new Error(
      `Malformed frame: declared length ${totalLength} is smaller than the header length field (${FRAME_HEADER_LENGTH_SIZE})`
    );
  }

  const frameEnd = offset + FRAME_LENGTH_PREFIX_SIZE + totalLength;
  if (buffer.length < frameEnd) {
    return null;
  }

  const headerLengthOffset = offset + FRAME_LENGTH_PREFIX_SIZE;
  const headerLength = readUint32BE(buffer, headerLengthOffset);
  const maxHeaderLength = totalLength - FRAME_HEADER_LENGTH_SIZE;

  if (headerLength > maxHeaderLength) {
    throw new Error(
      `Malformed frame: header length ${headerLength} exceeds remaining frame body (${maxHeaderLength})`
    );
  }

  const headerStart = headerLengthOffset + FRAME_HEADER_LENGTH_SIZE;
  const headerBytes = buffer.slice(headerStart, headerStart + headerLength);

  let header: unknown;
  try {
    header = JSON.parse(textDecoder.decode(headerBytes));
  } catch (err) {
    throw new Error(`Malformed frame: header is not valid JSON (${(err as Error).message})`, {
      cause: err,
    });
  }

  const payloadStart = headerStart + headerLength;
  const payloadLength = maxHeaderLength - headerLength;
  const payload = buffer.slice(payloadStart, payloadStart + payloadLength);

  return {
    frame: { header, payload },
    bytesRead: FRAME_LENGTH_PREFIX_SIZE + totalLength,
  };
}
