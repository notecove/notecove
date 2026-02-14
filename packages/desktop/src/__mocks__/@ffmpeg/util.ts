/**
 * Mock for @ffmpeg/util library
 * Used in Jest tests to avoid WASM/webpack issues
 */

/* eslint-disable @typescript-eslint/require-await */

export async function fetchFile(_source: string | File): Promise<Uint8Array> {
  // Mock implementation - return empty buffer
  return new Uint8Array();
}
