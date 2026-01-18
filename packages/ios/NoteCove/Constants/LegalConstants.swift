import Foundation

/**
 * Legal terms version constants
 *
 * This file provides access to the current legal terms version.
 * The version is stored in legal-version.json at the repository root.
 *
 * When the Terms of Service or Privacy Policy changes, update the version
 * in legal-version.json and both desktop and iOS apps will detect the change
 * and prompt users to re-accept the updated terms.
 */

/// Legal version configuration from legal-version.json
struct LegalVersionConfig: Codable, Sendable {
    let version: String
    let lastUpdated: String
    let description: String
}

/// Legal version manager for reading and validating legal terms version
final class LegalVersionManager: Sendable {
    /// Shared singleton instance
    static let shared = LegalVersionManager()

    private init() {}

    /// Get the current legal terms version from legal-version.json
    ///
    /// This function reads the version from the legal-version.json file
    /// bundled with the app.
    ///
    /// - Returns: The legal version configuration
    func getLegalVersion() -> LegalVersionConfig {
        // Try to load legal-version.json from the bundle
        guard let url = Bundle.main.url(forResource: "legal-version", withExtension: "json") else {
            print("Warning: legal-version.json not found in bundle, using fallback")
            return fallbackVersion()
        }

        do {
            let data = try Data(contentsOf: url)
            let config = try JSONDecoder().decode(LegalVersionConfig.self, from: data)
            return config
        } catch {
            print("Error reading legal-version.json: \(error), using fallback")
            return fallbackVersion()
        }
    }

    /// Get just the version string (e.g., "1.0.0")
    ///
    /// This is a convenience function for cases where only the version string is needed.
    ///
    /// - Returns: The legal terms version string
    func getCurrentLegalVersion() -> String {
        return getLegalVersion().version
    }

    /// Check if a stored version matches the current version
    ///
    /// - Parameter storedVersion: The version string previously accepted by the user
    /// - Returns: True if versions match, false otherwise
    func isLegalVersionCurrent(_ storedVersion: String?) -> Bool {
        guard let storedVersion = storedVersion else {
            return false
        }

        return storedVersion == getCurrentLegalVersion()
    }

    /// Fallback version when legal-version.json cannot be read
    private func fallbackVersion() -> LegalVersionConfig {
        return LegalVersionConfig(
            version: "1.0.0",
            lastUpdated: "2026-01-18",
            description: "Legal terms version"
        )
    }
}
