import Foundation

/// Manages the unique profile ID for this installation
/// Profile ID identifies the user/profile and persists across app updates
/// Format: 22-character base64url-encoded UUID (matches desktop format)
@MainActor
final class ProfileID {
    static let shared = ProfileID()

    private let userDefaultsKey = "NoteCove.ProfileID"

    private init() {}

    /// Get or create the profile ID for this installation
    var id: String {
        if let existing = UserDefaults.standard.string(forKey: userDefaultsKey) {
            return existing
        }

        // Generate new profile ID as compact UUID (22 chars base64url)
        let newId = generateCompactUUID()
        UserDefaults.standard.set(newId, forKey: userDefaultsKey)
        return newId
    }

    /// Reset the profile ID (for testing)
    func reset() {
        UserDefaults.standard.removeObject(forKey: userDefaultsKey)
    }

    /// Generate a compact UUID (22 characters, base64url encoded)
    /// Matches the format used by desktop: `generateCompactId()` in uuid-encoding.ts
    private func generateCompactUUID() -> String {
        let uuid = UUID()
        return uuidToCompact(uuid)
    }

    /// Convert a UUID to compact base64url format (22 characters)
    private func uuidToCompact(_ uuid: UUID) -> String {
        // Get the 16 bytes of the UUID
        let uuidBytes = uuid.uuid
        let bytes: [UInt8] = [
            uuidBytes.0, uuidBytes.1, uuidBytes.2, uuidBytes.3,
            uuidBytes.4, uuidBytes.5, uuidBytes.6, uuidBytes.7,
            uuidBytes.8, uuidBytes.9, uuidBytes.10, uuidBytes.11,
            uuidBytes.12, uuidBytes.13, uuidBytes.14, uuidBytes.15
        ]

        return bytesToBase64url(bytes)
    }

    /// Base64url alphabet (URL-safe, no padding)
    private static let base64urlChars = Array("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_")

    /// Convert 16 bytes to 22-character base64url string
    private func bytesToBase64url(_ bytes: [UInt8]) -> String {
        var result = ""
        var bits = 0
        var value: UInt32 = 0

        for byte in bytes {
            value = (value << 8) | UInt32(byte)
            bits += 8

            while bits >= 6 {
                bits -= 6
                let index = Int((value >> bits) & 0x3f)
                result.append(Self.base64urlChars[index])
            }
        }

        // Handle remaining bits (2 bits left from 128 bits / 6 = 21 r 2)
        if bits > 0 {
            let index = Int((value << (6 - bits)) & 0x3f)
            result.append(Self.base64urlChars[index])
        }

        return result
    }
}
