/**
 * iOS Editor Utilities
 *
 * Shared utility functions for the iOS editor.
 */

/**
 * Escape HTML entities in text
 */
export function escapeHtml(text: string): string {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

/**
 * Convert base64 string to Uint8Array
 */
export function base64ToUint8Array(base64: string): Uint8Array {
  const binaryString = atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

/**
 * Convert Uint8Array to base64 string
 */
export function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Performance instrumentation - logs timings > threshold to help identify lag sources
 */
const PERF_THRESHOLD_MS = 5; // Only log if operation takes longer than this

export function perfLog(label: string, startTime: number): void {
  const duration = performance.now() - startTime;
  if (duration > PERF_THRESHOLD_MS) {
    console.log(`[PERF] ${label}: ${duration.toFixed(1)}ms`);
  }
}

/**
 * Generate a unique request ID
 */
let requestIdCounter = 0;

export function generateRequestId(): string {
  return `req_${++requestIdCounter}`;
}
