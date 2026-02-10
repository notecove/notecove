/**
 * Mock for fractional-indexing package
 *
 * Provides jest-compatible mock of the fractional-indexing library.
 * Uses the actual implementation but re-exports it for jest compatibility.
 */

// Simple counter-based implementation for testing
let counter = 0;

/**
 * Generate a fractional index between two keys
 * For tests, we use a simple incrementing string
 */
export function generateKeyBetween(_a: string | null, _b: string | null): string {
  counter++;
  // Generate keys that sort lexicographically
  // Format: "a0", "a1", "a2", ..., "a9", "b0", ...
  const letter = String.fromCharCode(97 + Math.floor(counter / 10));
  const digit = counter % 10;
  return `${letter}${digit}`;
}

/**
 * Generate N keys between two keys
 */
export function generateNKeysBetween(_a: string | null, _b: string | null, n: number): string[] {
  const keys: string[] = [];
  for (let i = 0; i < n; i++) {
    keys.push(generateKeyBetween(_a, _b));
  }
  return keys;
}
