/**
 * Crockford Base32 ID generation for case-insensitive filesystems.
 *
 * Uses lowercase Crockford Base32 alphabet (0-9, a-v, excluding i, l, o, u)
 * to ensure compatibility with case-insensitive filesystems (macOS APFS, Windows).
 *
 * Generates 26-character IDs with ~130 bits of entropy (more than EntityId's 128 bits).
 */

/**
 * Crockford Base32 alphabet (lowercase, 32 characters).
 * Excludes: i, l, o, u to avoid confusion with 1, 1, 0, v.
 * Includes: 0-9 (10) + a-z minus i,l,o,u (22) = 32 characters
 */
const CROCKFORD_BASE32_ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz';

/**
 * Generates a 26-character Crockford Base32 ID with ~130 bits of entropy.
 *
 * @returns A 26-character lowercase Base32 string (0-9, a-v, excluding i, l, o, u)
 *
 * @example
 * const id = generateBase32Id();
 * // => "0a1b2c3d4e5f6g7h8j9kmn0pqr"
 */
export function generateBase32Id(): string {
  // Generate 17 bytes (136 bits) of cryptographically secure random data
  // We need at least 130 bits, 17 bytes gives us 136 bits
  const bytes = new Uint8Array(17);
  crypto.getRandomValues(bytes);

  // Convert bytes to base32 encoding
  let result = '';
  let bits = 0;
  let value = 0;

  for (const byte of bytes) {
    // Accumulate bits from each byte
    value = (value << 8) | byte;
    bits += 8;

    // Extract 5-bit chunks and encode as base32 characters
    while (bits >= 5) {
      const index = (value >>> (bits - 5)) & 0x1f; // Extract top 5 bits
      result += CROCKFORD_BASE32_ALPHABET[index];
      bits -= 5;
    }
  }

  // Handle any remaining bits (should be < 5)
  if (bits > 0) {
    const index = (value << (5 - bits)) & 0x1f;
    result += CROCKFORD_BASE32_ALPHABET[index];
  }

  // Trim to exactly 26 characters (130 bits)
  return result.substring(0, 26);
}

/**
 * Validates a Crockford Base32 ID.
 *
 * Checks that the ID is:
 * - Exactly 26 characters long
 * - Contains only valid Base32 characters (0-9, a-v, excluding i, l, o, u)
 * - All lowercase (uppercase indicates invalid format)
 *
 * @param id The ID to validate
 * @returns true if valid, false otherwise
 *
 * @example
 * isValidBase32Id("0a1b2c3d4e5f6g7h8j9kmn0pqr") // => true
 * isValidBase32Id("invalid") // => false (wrong length)
 * isValidBase32Id("0A1B2C3D4E5F6G7H8J9KMN0PQR") // => false (uppercase)
 * isValidBase32Id("0a1b2c3d4e5f6g7h8j9kmn0pqi") // => false (contains 'i')
 */
export function isValidBase32Id(id: string): boolean {
  // Check length
  if (id.length !== 26) {
    return false;
  }

  // Check that all characters are valid Base32
  for (const char of id) {
    if (!CROCKFORD_BASE32_ALPHABET.includes(char)) {
      return false;
    }
  }

  return true;
}
