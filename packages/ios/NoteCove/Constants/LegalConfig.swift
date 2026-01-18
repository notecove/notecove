import Foundation

/**
 * Legal acceptance configuration for iOS
 *
 * Provides UserDefaults keys, environment-aware URLs, and debug logging
 * for the legal acceptance flow.
 */

/// UserDefaults keys for legal acceptance
enum LegalUserDefaultsKey {
    static let acceptedTermsVersion = "acceptedTermsVersion"
}

/// Legal document URLs based on environment
struct LegalURLs {
    let termsOfService: URL
    let privacyPolicy: URL

    /// Get legal URLs based on current environment
    static func current() -> LegalURLs {
        #if DEBUG
        // Development mode: use localhost
        return LegalURLs(
            termsOfService: URL(string: "http://localhost:5173/termsofservice.html")!,
            privacyPolicy: URL(string: "http://localhost:5173/privacypolicy.html")!
        )
        #else
        // Production mode: use notecove.io
        return LegalURLs(
            termsOfService: URL(string: "https://notecove.io/termsofservice.html")!,
            privacyPolicy: URL(string: "https://notecove.io/privacypolicy.html")!
        )
        #endif
    }
}

/// Debug logging utility for legal acceptance flow
func logLegal(_ message: String, _ data: [String: Any]? = nil) {
    let timestamp = ISO8601DateFormatter().string(from: Date())
    let logMessage = "[Legal \(timestamp)] \(message)"

    if let data = data {
        print(logMessage, data)
    } else {
        print(logMessage)
    }
}

/// Legal acceptance manager for checking and storing acceptance status
class LegalAcceptanceManager {
    /// Shared singleton instance
    static let shared = LegalAcceptanceManager()

    private let defaults = UserDefaults.standard
    private let versionManager = LegalVersionManager.shared

    private init() {}

    /// Check if user has accepted the current legal terms version
    ///
    /// - Returns: True if current version is accepted, false otherwise
    func hasAcceptedCurrentVersion() -> Bool {
        let currentVersion = versionManager.getCurrentLegalVersion()
        let acceptedVersion = defaults.string(forKey: LegalUserDefaultsKey.acceptedTermsVersion)

        logLegal("Checking legal acceptance", [
            "currentVersion": currentVersion,
            "acceptedVersion": acceptedVersion ?? "none"
        ])

        let accepted = versionManager.isLegalVersionCurrent(acceptedVersion)

        if !accepted {
            logLegal("Legal terms not accepted or version mismatch")
        }

        return accepted
    }

    /// Store user's acceptance of legal terms
    ///
    /// - Parameter version: Version being accepted (usually current version)
    func storeAcceptance(version: String? = nil) {
        let versionToStore = version ?? versionManager.getCurrentLegalVersion()

        logLegal("Storing legal acceptance", ["version": versionToStore])

        defaults.set(versionToStore, forKey: LegalUserDefaultsKey.acceptedTermsVersion)

        logLegal("Legal acceptance stored successfully")
    }

    /// Reset legal acceptance (for testing purposes)
    func resetAcceptance() {
        logLegal("Resetting legal acceptance")
        defaults.removeObject(forKey: LegalUserDefaultsKey.acceptedTermsVersion)
    }
}
