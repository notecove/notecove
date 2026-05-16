import Foundation
import Security
import os.log

private let authLogger = Logger(subsystem: "io.notecove.NoteCoveMacShortcuts", category: "Auth")

/// Errors from the auth flow.
public enum AuthError: Error {
    case denied
    case noInstance
    case keychainError(OSStatus)
}

/// Stored credentials linking this companion to a specific Notecove Desktop instance.
public struct NotecoveCredentials: Sendable {
    public let profileId: String
    public let sharedSecret: String
}

/// Manages Keychain-backed credentials for the macOS companion app.
/// Thread-safe: all Keychain APIs are synchronous and Keychain handles concurrent access.
public final class AuthManager: Sendable {
    private let keychainService: String

    public init(keychainService: String = "io.notecove.NoteCoveMacShortcuts") {
        self.keychainService = keychainService
    }

    public var isAuthorized: Bool { loadCredentials() != nil }

    // MARK: - Keychain

    public func saveCredentials(profileId: String, sharedSecret: String) throws {
        // Encode as JSON so we can store both fields in one Keychain item
        let payload = try JSONEncoder().encode(["profileId": profileId, "sharedSecret": sharedSecret])

        // Delete existing item first (SecItemUpdate is fussier about attributes)
        deleteCredentials()

        let query: [CFString: Any] = [
            kSecClass: kSecClassGenericPassword,
            kSecAttrService: keychainService,
            kSecAttrAccount: "credentials",
            kSecValueData: payload,
            kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        ]
        let status = SecItemAdd(query as CFDictionary, nil)
        guard status == errSecSuccess else {
            throw AuthError.keychainError(status)
        }
    }

    public func loadCredentials() -> NotecoveCredentials? {
        let query: [CFString: Any] = [
            kSecClass: kSecClassGenericPassword,
            kSecAttrService: keychainService,
            kSecAttrAccount: "credentials",
            kSecReturnData: true,
            kSecMatchLimit: kSecMatchLimitOne
        ]
        var result: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        guard status == errSecSuccess, let data = result as? Data else { return nil }
        guard let dict = try? JSONDecoder().decode([String: String].self, from: data),
              let profileId = dict["profileId"],
              let sharedSecret = dict["sharedSecret"] else { return nil }
        return NotecoveCredentials(profileId: profileId, sharedSecret: sharedSecret)
    }

    @discardableResult
    public func deleteCredentials() -> Bool {
        let query: [CFString: Any] = [
            kSecClass: kSecClassGenericPassword,
            kSecAttrService: keychainService,
            kSecAttrAccount: "credentials"
        ]
        let status = SecItemDelete(query as CFDictionary)
        return status == errSecSuccess || status == errSecItemNotFound
    }

    // MARK: - Auth flow

    /// Initiates the auth handshake with the Electron desktop app.
    /// On success, saves the returned credentials to Keychain.
    /// - Parameter profileId: The profileId from the running instance registry (InstanceInfo),
    ///   used when saving credentials. The desktop response does not include profileId.
    public func performAuth(client: CLIAPIClient, profileId: String) async throws {
        // Desktop response: { approved: bool, sharedSecret: string, resolvedScope: object }
        struct AuthResponse: Decodable {
            let sharedSecret: String
        }

        // Send a proper CLIAccessScope object — full access for the macOS Shortcuts companion.
        // Previously sent {"scope": "full"} (a string), which broke when scope validation
        // (commit 5371d075) was added: validateAndResolveScope throws a TypeError on a
        // non-object input, silently swallowed by startCompanion's catch {}.
        let scope: [String: Any] = [
            "projects": ["mode": "all", "allowedSlugs": [String]()],
            "storage": ["mode": "all"],
            "sdAdmin": true
        ]
        let body: [String: Any] = [
            "scope": scope,
            "cwd": "macOS Shortcuts Companion"
        ]
        let headers = ["Content-Type": "application/json"]
        let bodyData = try JSONSerialization.data(withJSONObject: body)
        let response = try await client.transport.send(
            method: "POST", path: "/cli/auth", headers: headers, body: bodyData
        )

        authLogger.info("performAuth: status=\(response.statusCode), bodyLen=\(response.body.count)")
        let hexPrefix = response.body.prefix(16).map { String(format: "%02x", $0) }.joined(separator: " ")
        authLogger.info("performAuth: body[0..15]=\(hexPrefix, privacy: .public)")

        if response.statusCode == 403 { throw AuthError.denied }
        if response.statusCode < 200 || response.statusCode >= 300 {
            throw CLIAPIError.httpError(statusCode: response.statusCode, message: "Auth failed")
        }

        do {
            let auth = try JSONDecoder().decode(AuthResponse.self, from: response.body)
            authLogger.info("performAuth: decoded sharedSecret ok, saving credentials")
            try saveCredentials(profileId: profileId, sharedSecret: auth.sharedSecret)
            authLogger.info("performAuth: credentials saved successfully")
        } catch let error as AuthError {
            authLogger.error("performAuth: AuthError \(error)")
            throw error
        } catch {
            authLogger.error("performAuth: non-auth error \(error)")
            throw CLIAPIError.decodingError(underlying: error)
        }
    }
}
