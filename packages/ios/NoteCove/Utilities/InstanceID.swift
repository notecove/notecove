import Foundation
import Security

/// Manages the unique instance ID for this device
/// Used to identify CRDT updates from this device
///
/// Instance IDs are 26-character Crockford Base32 strings with ~130 bits of entropy.
/// No platform prefix is used (per Storage Implementation Tenets).
/// Existing legacy IDs (e.g., "ios-xxxxxxxx-timestamp") are still accepted.
@MainActor
final class InstanceID {
    static let shared = InstanceID()

    private let userDefaultsKey = "NoteCove.InstanceID"

    /// Crockford Base32 alphabet (32 characters).
    /// Excludes: i, l, o, u to avoid confusion with 1, 1, 0, v.
    private static let crockfordAlphabet = Array("0123456789abcdefghjkmnpqrstvwxyz")

    private init() {}

    /// Get or create the instance ID for this device
    var id: String {
        if let existing = UserDefaults.standard.string(forKey: userDefaultsKey) {
            return existing
        }

        // Generate new 26-character Crockford Base32 instance ID
        let newId = Self.generateBase32Id()

        UserDefaults.standard.set(newId, forKey: userDefaultsKey)
        return newId
    }

    /// Reset the instance ID (for testing)
    func reset() {
        UserDefaults.standard.removeObject(forKey: userDefaultsKey)
    }

    /// Generate a 26-character Crockford Base32 ID with ~130 bits of entropy.
    /// Matches the format used by desktop (see packages/shared/src/utils/id-generation.ts).
    private static func generateBase32Id() -> String {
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
}
