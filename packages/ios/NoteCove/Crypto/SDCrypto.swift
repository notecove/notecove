import Argon2Swift
import CryptoKit
import Foundation
import Security

/// Errors from the crypto layer. Messages never contain key material.
enum SDCryptoError: Error, Equatable {
    case authenticationFailed
    case invalidInput(String)
    case randomFailed
}

/// Native crypto for encrypted storage directories.
///
/// Same contract as `CryptoProvider` in `packages/shared/src/crypto/crypto-provider.ts`
/// (AES-256-GCM returning `ciphertext || tag`, HKDF-SHA256, Argon2id), and verified against the
/// same known-answer vectors. Nonces are always random; never derive one (ADR
/// security/encryption-at-rest.md, invariant 2).
enum SDCrypto {
    static let keyBytes = 32
    static let nonceBytes = 12
    static let tagBytes = 16

    static func randomBytes(_ count: Int) -> Data {
        var bytes = [UInt8](repeating: 0, count: count)
        let status = SecRandomCopyBytes(kSecRandomDefault, count, &bytes)
        precondition(status == errSecSuccess, "SecRandomCopyBytes failed")
        return Data(bytes)
    }

    /// Returns `ciphertext || tag(16)`.
    static func aesGcmSeal(key: Data, nonce: Data, plaintext: Data, aad: Data = Data()) throws -> Data {
        guard key.count == keyBytes else { throw SDCryptoError.invalidInput("key must be 32 bytes") }
        guard nonce.count == nonceBytes else { throw SDCryptoError.invalidInput("nonce must be 12 bytes") }
        let box = try AES.GCM.seal(
            plaintext, using: SymmetricKey(data: key),
            nonce: AES.GCM.Nonce(data: nonce), authenticating: aad)
        return box.ciphertext + box.tag
    }

    /// Input is `ciphertext || tag(16)`.
    static func aesGcmOpen(key: Data, nonce: Data, sealed: Data, aad: Data = Data()) throws -> Data {
        guard key.count == keyBytes else { throw SDCryptoError.invalidInput("key must be 32 bytes") }
        guard nonce.count == nonceBytes else { throw SDCryptoError.invalidInput("nonce must be 12 bytes") }
        guard sealed.count >= tagBytes else { throw SDCryptoError.invalidInput("sealed data too short") }
        // Data slices keep their parent's indices; normalise so offsets below are zero-based.
        let sealed = Data(sealed)
        let split = sealed.count - tagBytes
        do {
            let box = try AES.GCM.SealedBox(
                nonce: AES.GCM.Nonce(data: nonce),
                ciphertext: sealed.prefix(split), tag: sealed.suffix(tagBytes))
            return try AES.GCM.open(box, using: SymmetricKey(data: key), authenticating: aad)
        } catch {
            throw SDCryptoError.authenticationFailed
        }
    }

    static func hkdfSha256(ikm: Data, salt: Data, info: Data, length: Int) -> Data {
        let derived = HKDF<SHA256>.deriveKey(
            inputKeyMaterial: SymmetricKey(data: ikm), salt: salt, info: info, outputByteCount: length)
        return derived.withUnsafeBytes { Data($0) }
    }

    /// Argon2id (RFC 9106, version 1.3). Runs off the calling actor: at the production cost
    /// (64 MiB, t=3) it takes long enough to block the main thread noticeably.
    static func argon2id(
        password: Data, salt: Data, memoryKiB: Int, iterations: Int, parallelism: Int, length: Int
    ) async throws -> Data {
        guard salt.count >= 8 else { throw SDCryptoError.invalidInput("salt must be at least 8 bytes") }
        return try await Task.detached(priority: .userInitiated) {
            let result = try Argon2Swift.hashPasswordBytes(
                password: password, salt: Salt(bytes: salt),
                iterations: iterations, memory: memoryKiB, parallelism: parallelism,
                length: length, type: .id, version: .V13)
            return result.hashData()
        }.value
    }
}
