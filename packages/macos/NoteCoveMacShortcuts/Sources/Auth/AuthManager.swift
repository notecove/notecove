import Foundation
import Security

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
    public func performAuth(client: CLIAPIClient) async throws {
        struct AuthResponse: Decodable {
            let sharedSecret: String
            let profileId: String
        }

        let body: [String: Any] = ["scope": "full"]
        let headers = ["Content-Type": "application/json"]
        let bodyData = try JSONSerialization.data(withJSONObject: body)
        let response = try await client.transport.send(
            method: "POST", path: "/cli/auth", headers: headers, body: bodyData
        )

        if response.statusCode == 403 { throw AuthError.denied }
        if response.statusCode < 200 || response.statusCode >= 300 {
            throw CLIAPIError.httpError(statusCode: response.statusCode, message: "Auth failed")
        }

        do {
            let auth = try JSONDecoder().decode(AuthResponse.self, from: response.body)
            try saveCredentials(profileId: auth.profileId, sharedSecret: auth.sharedSecret)
        } catch let error as AuthError {
            throw error
        } catch {
            throw CLIAPIError.decodingError(underlying: error)
        }
    }
}
