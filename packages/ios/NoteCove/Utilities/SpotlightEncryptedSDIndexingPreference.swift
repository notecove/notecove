import Foundation

/// Whether to index content from unlocked encrypted Storage Directories in Spotlight.
/// Encrypted-SD content is excluded from Spotlight by default; this lets the user opt in while
/// the SD is unlocked (de-indexed again on lock). Single global toggle, not per-SD.
/// Forced off, non-interactive, whenever paranoid mode is enabled, regardless of the stored value
/// (Plan Questions 2, Q10).
enum SpotlightEncryptedSDIndexingPreference {
    /// UserDefaults key for this preference
    static let key = "indexEncryptedSDsInSpotlight"

    /// Check if indexing encrypted-SD content in Spotlight is currently enabled
    static var isEnabled: Bool {
        if ParanoidMode.isEnabled {
            return false
        }
        return UserDefaults.standard.bool(forKey: key)
    }
}
