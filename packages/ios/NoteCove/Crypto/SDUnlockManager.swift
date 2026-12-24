import Foundation

/// Remembers an encrypted SD's content key on this device so it can be unlocked without typing the
/// SD passphrase, and registers the key with `SDKeyRegistry`.
///
/// Two ways to remember (the SD files are never changed by either):
/// - passwordless: the content key sits in the Keychain; unlocking needs nothing from the user
///   unless the optional Face ID / Touch ID gate is on.
/// - local password: the content key is wrapped (AES-GCM) under a key derived with Argon2id from a
///   password chosen on this device; only the wrapped form is stored.
///
/// The biometric gate applies to passwordless mode; in local-password mode the password is the gate.
/// A cancelled, failed or unavailable biometric check never unlocks: the caller falls back to
/// asking for the SD passphrase.
final class SDUnlockManager: @unchecked Sendable {
    static let shared = SDUnlockManager(
        store: KeychainSecretStore(), registry: .shared, authenticator: BiometricAuthenticator())

    enum Mode: Equatable { case passwordless, localPassword }
    enum Option { case passwordless, localPassword(String) }
    enum AutoUnlockResult: Equatable { case unlocked, needsLocalPassword, needsPassphrase, notRemembered }
    /// `notPasswordProtected`: the SD is remembered passwordless, so there is no password to check; it
    /// opens only through `autoUnlock`, which applies the biometric gate.
    enum PasswordUnlockResult: Equatable { case unlocked, wrongPassword, notRemembered, notPasswordProtected }

    private struct Record: Codable {
        var keyId: Data
        var mode: String
        var requireBiometrics: Bool
        /// passwordless only
        var contentKey: Data?
        /// local password only
        var salt: Data?
        var nonce: Data?
        var wrapped: Data?
        var memoryKiB: Int?
        var iterations: Int?
        var parallelism: Int?
    }

    private let store: SDSecretStore
    private let registry: SDKeyRegistry
    private let authenticator: SDAuthenticator
    private let localKdf: SDArgon2Params
    /// Serialises every read-modify-write of a record (the Argon2 work happens outside it)
    private let lock = NSLock()
    static let installMarkerKey = "sdKeysInstallMarker"

    /// Argon2id cost for local passwords: lighter than the SD passphrase cost since the device
    /// itself (Keychain, passcode) already protects the wrapped key.
    static let defaultLocalKdf = SDArgon2Params(memoryKiB: 32 * 1024, iterations: 2, parallelism: 1)

    init(
        store: SDSecretStore, registry: SDKeyRegistry, authenticator: SDAuthenticator,
        localKdf: SDArgon2Params = SDUnlockManager.defaultLocalKdf
    ) {
        self.store = store
        self.registry = registry
        self.authenticator = authenticator
        self.localKdf = localKdf
    }

    private var forgetGenerations: [String: Int] = [:]
    /// Test seam: runs after a key has been derived and before the record is written
    var afterDerivationForTesting: (() -> Void)?

    // MARK: queries

    func mode(forSD sdId: String) -> Mode? {
        guard let r = record(sdId) else { return nil }
        return r.mode == "localPassword" ? .localPassword : .passwordless
    }

    func requiresBiometrics(sdId: String) -> Bool { record(sdId)?.requireBiometrics ?? false }

    // MARK: remembering

    /// Remember the key for `sdId`, replacing any earlier choice. The biometric setting is kept.
    func remember(sdId: String, keyId: Data, contentKey: Data, option: Option) async throws {
        // Deriving the local-password wrapping key is slow; if the SD is forgotten meanwhile (removed
        // from the app), the finished record must not be written back.
        let generation = lock.withLock { forgetGenerations[sdId, default: 0] }
        var r: Record
        switch option {
        case .passwordless:
            r = Record(keyId: keyId, mode: "passwordless", requireBiometrics: false, contentKey: contentKey)
        case .localPassword(let password):
            r = Record(keyId: keyId, mode: "localPassword", requireBiometrics: false)
            try await wrap(contentKey: contentKey, keyId: keyId, sdId: sdId, password: password, into: &r)
        }
        afterDerivationForTesting?()
        try lock.withLock {
            guard forgetGenerations[sdId, default: 0] == generation else { return }
            if case .passwordless = option { r.requireBiometrics = record(sdId)?.requireBiometrics ?? false }
            try write(r, sdId)
        }
    }

    func setRequireBiometrics(_ on: Bool, sdId: String) {
        lock.withLock {
            guard var r = record(sdId), r.mode == "passwordless" else { return }
            r.requireBiometrics = on
            try? write(r, sdId)
        }
    }

    /// Forget everything remembered for the SD (call when it is removed from the app).
    func forget(sdId: String) {
        lock.withLock {
            forgetGenerations[sdId, default: 0] += 1
            store.delete(account: Self.account(sdId))
        }
    }

    /// iOS keeps Keychain items when an app is deleted, but UserDefaults go with it. If the marker is
    /// missing this is a fresh install, so anything the Keychain still holds belongs to a previous
    /// install and must not unlock the SDs of a new one. Returns true when it purged.
    @discardableResult
    func purgeStaleKeysIfFreshInstall(defaults: UserDefaults = .standard) -> Bool {
        if defaults.bool(forKey: Self.installMarkerKey) { return false }
        lock.withLock { store.deleteAll() }
        defaults.set(true, forKey: Self.installMarkerKey)
        return true
    }

    // MARK: unlocking

    func autoUnlock(sdId: String, root: URL) async -> AutoUnlockResult {
        guard let r = record(sdId) else { return .notRemembered }
        guard r.mode == "passwordless", let key = r.contentKey else { return .needsLocalPassword }
        if r.requireBiometrics {
            let outcome = await authenticator.authenticate(reason: "Unlock your encrypted notes")
            guard outcome == .success else { return .needsPassphrase }
        }
        registry.registerUnlocked(root: root, keyId: r.keyId, contentKey: key)
        return .unlocked
    }

    func unlock(sdId: String, root: URL, localPassword: String) async -> PasswordUnlockResult {
        guard let r = record(sdId) else { return .notRemembered }
        if r.mode == "passwordless" { return .notPasswordProtected }
        guard let key = await unwrap(r, sdId: sdId, password: localPassword) else { return .wrongPassword }
        registry.registerUnlocked(root: root, keyId: r.keyId, contentKey: key)
        return .unlocked
    }

    func changeLocalPassword(sdId: String, old: String, new: String) async -> Bool {
        guard var r = record(sdId), r.mode == "localPassword",
              let key = await unwrap(r, sdId: sdId, password: old) else { return false }
        let before = r.wrapped
        do {
            try await wrap(contentKey: key, keyId: r.keyId, sdId: sdId, password: new, into: &r)
            // Only write if nobody changed the record while the key was being derived
            return try lock.withLock {
                guard record(sdId)?.wrapped == before else { return false }
                try write(r, sdId)
                return true
            }
        } catch {
            return false
        }
    }

    // MARK: private

    private static func account(_ sdId: String) -> String { "sd-key.\(sdId)" }

    private func record(_ sdId: String) -> Record? {
        guard let data = try? store.load(account: Self.account(sdId)) else { return nil }
        return try? JSONDecoder().decode(Record.self, from: data)
    }

    private func write(_ r: Record, _ sdId: String) throws {
        try store.save(JSONEncoder().encode(r), account: Self.account(sdId))
    }

    private static func aad(sdId: String, keyId: Data) -> Data {
        Data("nc-ios-local-key-v1|\(sdId)|\(keyId.map { String(format: "%02x", $0) }.joined())".utf8)
    }

    private func wrap(contentKey: Data, keyId: Data, sdId: String, password: String, into r: inout Record) async throws {
        let salt = SDCrypto.randomBytes(16), nonce = SDCrypto.randomBytes(SDCrypto.nonceBytes)
        let kek = try await SDCrypto.argon2id(
            password: Data(password.utf8), salt: salt, memoryKiB: localKdf.memoryKiB,
            iterations: localKdf.iterations, parallelism: localKdf.parallelism, length: SDCrypto.keyBytes)
        r.salt = salt; r.nonce = nonce
        r.wrapped = try SDCrypto.aesGcmSeal(key: kek, nonce: nonce, plaintext: contentKey, aad: Self.aad(sdId: sdId, keyId: keyId))
        r.memoryKiB = localKdf.memoryKiB; r.iterations = localKdf.iterations; r.parallelism = localKdf.parallelism
        r.contentKey = nil
    }

    private func unwrap(_ r: Record, sdId: String, password: String) async -> Data? {
        guard let salt = r.salt, let nonce = r.nonce, let wrapped = r.wrapped,
              let m = r.memoryKiB, let i = r.iterations, let p = r.parallelism,
              let kek = try? await SDCrypto.argon2id(
                password: Data(password.utf8), salt: salt, memoryKiB: m, iterations: i, parallelism: p,
                length: SDCrypto.keyBytes)
        else { return nil }
        return try? SDCrypto.aesGcmOpen(key: kek, nonce: nonce, sealed: wrapped, aad: Self.aad(sdId: sdId, keyId: r.keyId))
    }
}
