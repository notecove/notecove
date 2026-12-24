/**
 * iOS Bridge Zstd Operations
 *
 * Zstd decompression for the iOS bridge.
 * Note: Compression is handled natively in Swift using the zstd.swift package.
 * Decompression uses the pure-JS fzstd library (no WASM needed for JavaScriptCore).
 */

import { decompress as zstdDecompress } from 'fzstd';
import { base64ToUint8Array, uint8ArrayToBase64 } from './utils.js';

/**
 * Decompress zstd-compressed data.
 * @param base64Data - Compressed data as base64 string
 * @returns Decompressed data as base64 string
 */
export function decompressZstd(base64Data: string): string {
  const data = base64ToUint8Array(base64Data);
  const decompressed = zstdDecompress(data);
  return uint8ArrayToBase64(decompressed);
}

/**
 * Check if data is zstd-compressed (starts with zstd magic number).
 * @param base64Data - Data as base64 string
 * @returns true if data appears to be zstd-compressed
 */
export function isZstdCompressed(base64Data: string): boolean {
  const data = base64ToUint8Array(base64Data);
  if (data.length < 4) return false;
  // zstd magic: 0x28 0xB5 0x2F 0xFD
  return data[0] === 0x28 && data[1] === 0xb5 && data[2] === 0x2f && data[3] === 0xfd;
}
