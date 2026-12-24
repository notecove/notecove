import Foundation

/// Manages the unique instance ID for this device
/// Used to identify CRDT updates from this device
///
/// Instance IDs are 26-character Crockford Base32 strings with ~130 bits of entropy.
/// No platform prefix is used (per Storage Implementation Tenets).
/// Existing legacy IDs (e.g., "ios-xxxxxxxx-timestamp") are still accepted.
@MainActor
final class InstanceID {
    static let shared = InstanceID()

    /// Non-isolated reference for access from the CRDT actor queue.
    /// Set once during init() — safe to read nonisolated thereafter.
    nonisolated(unsafe) static var sharedForCRDT: InstanceID?

    private let userDefaultsKey = "NoteCove.InstanceID"

    private init() {
        Self.sharedForCRDT = self
    }

    /// Get or create the instance ID for this device
    nonisolated var id: String {
        if let existing = UserDefaults.standard.string(forKey: userDefaultsKey) {
            return existing
        }

        // Generate new 26-character Crockford Base32 instance ID
        let newId = Base32IdGenerator.generate()

        UserDefaults.standard.set(newId, forKey: userDefaultsKey)
        return newId
    }

    /// Reset the instance ID (for testing)
    func reset() {
        UserDefaults.standard.removeObject(forKey: userDefaultsKey)
    }
}
