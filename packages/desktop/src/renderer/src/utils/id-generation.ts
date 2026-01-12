/**
 * Crockford Base32 ID generation for renderer process.
 *
 * This is a copy of the shared id-generation utils for use in the renderer process.
 * Using crypto.getRandomValues() which is available in browser contexts.
 */

const CROCKFORD_BASE32_ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz';

/**
 * Generates a 26-character Crockford Base32 ID with ~130 bits of entropy.
 */
export function generateBase32Id(): string {
  const bytes = new Uint8Array(17);
  crypto.getRandomValues(bytes);

  let result = '';
  let bits = 0;
  let value = 0;

  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;

    while (bits >= 5) {
      const index = (value >>> (bits - 5)) & 0x1f;
      result += CROCKFORD_BASE32_ALPHABET[index];
      bits -= 5;
    }
  }

  if (bits > 0) {
    const index = (value << (5 - bits)) & 0x1f;
    result += CROCKFORD_BASE32_ALPHABET[index];
  }

  return result.substring(0, 26);
}
