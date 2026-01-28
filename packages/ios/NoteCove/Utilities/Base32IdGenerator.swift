import Foundation
import Security

/// Generates Crockford Base32 IDs for use throughout the app.
/// Provides 26-character IDs with ~130 bits of entropy.
///
/// Used for:
/// - Instance IDs
/// - Attachment IDs (Phase 8)
/// - Any other unique identifiers
///
/// @see ADR/Storage_Implementation_Tenets.md - ID format requirements
enum Base32IdGenerator {
    /// Crockford Base32 alphabet (32 characters).
    /// Excludes: i, l, o, u to avoid confusion with 1, 1, 0, v.
    private static let crockfordAlphabet = Array("0123456789abcdefghjkmnpqrstvwxyz")

    /// Generate a 26-character Crockford Base32 ID with ~130 bits of entropy.
    /// Matches the format used by desktop (see packages/shared/src/utils/id-generation.ts).
    static func generate() -> String {
        // Generate 17 bytes (136 bits) of cryptographically secure random data
        var bytes = [UInt8](repeating: 0, count: 17)
        let status = SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes)
        if status != errSecSuccess {
            // Fallback to arc4random if SecRandomCopyBytes fails
            for i in 0..<bytes.count {
                bytes[i] = UInt8(arc4random_uniform(256))
            }
        }

        // Convert bytes to base32 encoding
        var result = ""
        var bits = 0
        var value: UInt32 = 0

        for byte in bytes {
            // Accumulate bits from each byte
            value = (value << 8) | UInt32(byte)
            bits += 8

            // Extract 5-bit chunks and encode as base32 characters
            while bits >= 5 {
                let index = Int((value >> (bits - 5)) & 0x1f)
                result.append(crockfordAlphabet[index])
                bits -= 5
            }
        }

        // Handle any remaining bits (should be < 5)
        if bits > 0 {
            let index = Int((value << (5 - bits)) & 0x1f)
            result.append(crockfordAlphabet[index])
        }

        // Return exactly 26 characters (130 bits)
        return String(result.prefix(26))
    }

    /// Check if a string is a valid Crockford Base32 ID (26 characters, valid alphabet).
    static func isValidBase32Id(_ id: String) -> Bool {
        guard id.count == 26 else { return false }

        for char in id {
            if !crockfordAlphabet.contains(char) {
                return false
            }
        }

        return true
    }

    /// Check if a string is an ordinal attachment ID (legacy format).
    /// Ordinals are numeric strings like "0", "1", "42".
    static func isOrdinalId(_ id: String) -> Bool {
        guard !id.isEmpty else { return false }
        return id.allSatisfy { $0.isNumber }
    }
}
