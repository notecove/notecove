import Foundation

/// Global helper to check if paranoid mode is enabled
/// Paranoid mode disables all network features for privacy
enum ParanoidMode {
    /// UserDefaults key for paranoid mode setting
    static let key = "paranoidMode"

    /// Check if paranoid mode is currently enabled
    static var isEnabled: Bool {
        UserDefaults.standard.bool(forKey: key)
    }
}
