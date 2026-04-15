/**
 * EntitlementService
 *
 * Validates NoteCove license JWTs and exposes feature entitlement checks.
 *
 * Key loading strategy:
 *   - DEBUG builds: dev bypass — all features granted automatically.
 *   - Release builds: reads public key JWK from LicensePublicKey.json in app bundle.
 *     If the resource is absent the service stays inactive (no crash).
 *
 * JWT validation uses CryptoKit's Ed25519 (Curve25519.Signing).
 */

import CryptoKit
import Foundation

// MARK: - License status model

struct LicenseStatus {
    let active: Bool
    let email: String?
    let features: [String]
    let licenseType: String?
    let expiresAt: Date?

    static let inactive = LicenseStatus(
        active: false, email: nil, features: [], licenseType: nil, expiresAt: nil)
}

// MARK: - EntitlementService

@MainActor
final class EntitlementService: ObservableObject {
    static let shared = EntitlementService()

    @Published private(set) var status: LicenseStatus = .inactive

    var isActive: Bool { status.active }

    func isFeatureEntitled(_ feature: String) -> Bool {
        #if DEBUG
            return true
        #else
            return status.active && status.features.contains(feature)
        #endif
    }

    // MARK: - Initialization

    /// Load and validate the stored JWT (call once at app startup).
    func initialize() async {
        #if DEBUG
            status = LicenseStatus(
                active: true,
                email: "dev@notecove.app",
                features: ["bibtex"],
                licenseType: "dev",
                expiresAt: nil
            )
            return
        #else
            if let jwt = await KeychainService.shared.loadJWT() {
                status = (try? validate(jwt: jwt)) ?? .inactive
            }
        #endif
    }

    // MARK: - Activate

    func activate(jwt: String) async throws {
        let newStatus = try validate(jwt: jwt)
        try await KeychainService.shared.saveJWT(jwt)
        status = newStatus
    }

    // MARK: - Deactivate

    func deactivate() async {
        await KeychainService.shared.deleteJWT()
        status = .inactive
    }

    // MARK: - JWT Validation

    private func validate(jwt: String) throws -> LicenseStatus {
        let parts = jwt.split(separator: ".", omittingEmptySubsequences: false)
        guard parts.count == 3 else {
            throw EntitlementError.malformedJWT
        }

        let headerPayload = "\(parts[0]).\(parts[1])"
        guard let signatureData = Data(base64URLEncoded: String(parts[2])) else {
            throw EntitlementError.malformedJWT
        }
        guard let messageData = headerPayload.data(using: .utf8) else {
            throw EntitlementError.malformedJWT
        }

        // Load public key from bundle
        let publicKey = try loadPublicKey()

        // Verify signature
        guard publicKey.isValidSignature(signatureData, for: messageData) else {
            throw EntitlementError.invalidSignature
        }

        // Decode payload
        guard let payloadData = Data(base64URLEncoded: String(parts[1])),
            let payloadObj = try? JSONSerialization.jsonObject(with: payloadData),
            let payload = payloadObj as? [String: Any]
        else {
            throw EntitlementError.malformedJWT
        }

        // Check expiry (JWT `exp` is seconds since epoch; our custom `expiresAt` too)
        let nowSecs = Date().timeIntervalSince1970
        if let exp = payload["exp"] as? Double, nowSecs > exp {
            throw EntitlementError.expired
        }
        if let expiresAt = payload["expiresAt"] as? Double, expiresAt > 0, nowSecs > expiresAt {
            throw EntitlementError.expired
        }

        let features = payload["features"] as? [String] ?? []
        let expiresAtSecs = payload["expiresAt"] as? Double
        let expiresDate = expiresAtSecs.flatMap { $0 > 0 ? Date(timeIntervalSince1970: $0) : nil }

        return LicenseStatus(
            active: true,
            email: payload["email"] as? String,
            features: features,
            licenseType: payload["licenseType"] as? String,
            expiresAt: expiresDate
        )
    }

    private func loadPublicKey() throws -> Curve25519.Signing.PublicKey {
        guard let url = Bundle.main.url(forResource: "LicensePublicKey", withExtension: "json"),
            let data = try? Data(contentsOf: url),
            let jwk = try? JSONSerialization.jsonObject(with: data) as? [String: String],
            let xBase64 = jwk["x"],
            let rawKeyData = Data(base64URLEncoded: xBase64)
        else {
            throw EntitlementError.publicKeyMissing
        }
        return try Curve25519.Signing.PublicKey(rawRepresentation: rawKeyData)
    }
}

// MARK: - Errors

enum EntitlementError: LocalizedError {
    case malformedJWT
    case invalidSignature
    case expired
    case publicKeyMissing

    var errorDescription: String? {
        switch self {
        case .malformedJWT:
            return "The license key is not valid."
        case .invalidSignature:
            return "The license key signature is invalid."
        case .expired:
            return "This license has expired."
        case .publicKeyMissing:
            return "License verification is not configured."
        }
    }
}

// MARK: - Base64URL helpers

private extension Data {
    init?(base64URLEncoded string: String) {
        var base64 = string
            .replacingOccurrences(of: "-", with: "+")
            .replacingOccurrences(of: "_", with: "/")
        let remainder = base64.count % 4
        if remainder > 0 {
            base64 += String(repeating: "=", count: 4 - remainder)
        }
        self.init(base64Encoded: base64)
    }
}
