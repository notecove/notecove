import Foundation

/// Manages the unique profile ID for this installation
/// Profile ID identifies the user/profile and persists across app updates
///
/// Phase 9: Changed from compact UUID (22-char base64url) to Crockford Base32 (26-char)
/// to match the Storage Implementation Tenets. Existing profile IDs are still accepted.
@MainActor
final class ProfileID {
    static let shared = ProfileID()

    /// Non-isolated reference for access from the CRDT actor queue.
    /// Set once during init() — safe to read nonisolated thereafter.
    nonisolated(unsafe) static var sharedForCRDT: ProfileID?

    private let userDefaultsKey = "NoteCove.ProfileID"

    private init() {
        Self.sharedForCRDT = self
    }

    /// Get or create the profile ID for this installation
    nonisolated var id: String {
        if let existing = UserDefaults.standard.string(forKey: userDefaultsKey) {
            return existing
        }

        // Generate new profile ID as 26-char Crockford Base32 (Phase 9)
        let newId = Base32IdGenerator.generate()
        UserDefaults.standard.set(newId, forKey: userDefaultsKey)
        return newId
    }

    /// Reset the profile ID (for testing)
    func reset() {
        UserDefaults.standard.removeObject(forKey: userDefaultsKey)
    }
}
