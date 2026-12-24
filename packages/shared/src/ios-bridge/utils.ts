/**
 * iOS Bridge Utilities
 *
 * Base64 encoding/decoding and binary utilities for the iOS bridge.
 */

/**
 * Convert a base64 string to Uint8Array.
 */
export function base64ToUint8Array(base64: string): Uint8Array {
  if (!base64) {
    console.log('[ios-bridge] base64ToUint8Array: received empty string');
    return new Uint8Array(0);
  }
  const binaryString = atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

/**
 * Convert a Uint8Array to base64 string.
 */
export function uint8ArrayToBase64(bytes: Uint8Array | undefined | null): string {
  if (!bytes) {
    console.log('[ios-bridge] uint8ArrayToBase64: received null/undefined');
    return '';
  }
  let binaryString = '';
  for (let i = 0; i < bytes.length; i++) {
    binaryString += String.fromCharCode(bytes[i]);
  }
  return btoa(binaryString);
}

/**
 * Decode LEB128 varint at a specific offset.
 */
export function decodeVarintAt(
  buffer: Uint8Array,
  offset: number
): { value: number; bytesRead: number } {
  let value = 0;
  let shift = 0;
  let bytesRead = 0;

  for (;;) {
    if (offset + bytesRead >= buffer.length) {
      throw new Error('Incomplete varint: buffer ends mid-encoding');
    }

    const byte = buffer[offset + bytesRead];
    bytesRead++;

    // Add the low 7 bits to our value
    value += (byte & 0x7f) * Math.pow(2, shift);
    shift += 7;

    // If high bit is not set, this is the last byte
    if ((byte & 0x80) === 0) {
      break;
    }

    // Safety check for overflow
    if (shift > 56) {
      throw new Error('Varint too large for safe JavaScript integer');
    }
  }

  return { value, bytesRead };
}
