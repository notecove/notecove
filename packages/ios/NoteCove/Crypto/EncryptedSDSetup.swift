import Foundation

enum SDCreateError: Error, Equatable {
    /// There is already a storage directory (or key material) at the target; nothing was changed
    case alreadyExists
    /// The target folder already holds other files; an encrypted storage must start empty
    case notEmpty
    case emptyPassphrase
    case invalidKeyId
}

struct SDCreatedStorage: Equatable {
    let sdId: String
    let root: URL
    let keyId: String
    /// Shown to the user exactly once; never stored
    let recoveryKey: String
}

enum SDSetupUnlockResult: Equatable {
    /// `rememberFailed`: unlocked, but the key could not be saved on this device (Keychain error)
    case unlocked(rememberFailed: Bool)
    case cancelled
    /// Retryable: the key files have not (all) arrived through sync yet
    case notSynced(SDNotSyncedReason)
    case wrongSecret
}

enum ChangePassphraseResult: Equatable {
    case changed
    case wrongPassphrase
    case notSynced
    case failed
}

/// What the create, unlock and change-passphrase screens do, without any UI: creates an encrypted
/// storage directory, unlocks one (registering its key and optionally remembering it on this device)
/// and replaces its passphrase. Removing slots and regenerating the recovery key stay on desktop/CLI.
final class EncryptedSDSetup: @unchecked Sendable {
    static let shared = EncryptedSDSetup()

    private let registry: SDKeyRegistry
    private let unlockManager: SDUnlockManager
    private let argon2: SDArgon2Params

    /// Directories a new SD starts with; the same set the desktop creates (plus `media`)
    static let standardDirectories = [
        "notes", "tasks", "folders", "activity", "profiles", "projects", "virtual-folders", "deleted", "media",
    ]

    init(
        registry: SDKeyRegistry = .shared, unlockManager: SDUnlockManager = .shared,
        argon2: SDArgon2Params = .default
    ) {
        self.registry = registry
        self.unlockManager = unlockManager
        self.argon2 = argon2
    }

    // MARK: create

    /// Make `sdURL` an encrypted storage directory and leave it unlocked.
    ///
    /// Write order: directories, key material (KEYINFO last), `SD_VERSION` 2, and `SD_ID` last via
    /// temp file + rename, so a folder only becomes attachable once everything else is in place.
    /// Refuses to touch an existing SD or key directory. On failure it removes what it created.
    func create(at sdURL: URL, passphrase: String) async throws -> SDCreatedStorage {
        guard !passphrase.isEmpty else { throw SDCreateError.emptyPassphrase }
        let fm = FileManager.default
        for existing in ["SD_ID", ".SD_ID.icloud", "keys"] where fm.fileExists(atPath: sdURL.appendingPathComponent(existing).path) {
            throw SDCreateError.alreadyExists
        }

        if let existing = try? fm.contentsOfDirectory(atPath: sdURL.path), existing.contains(where: { $0 != ".DS_Store" }) {
            throw SDCreateError.notEmpty
        }

        let madeRoot = !fm.fileExists(atPath: sdURL.path)
        var madeEntries: [URL] = []
        func cleanUp() {
            if madeRoot { try? fm.removeItem(at: sdURL); return }
            for u in madeEntries { try? fm.removeItem(at: u) }
        }

        do {
            if madeRoot { try fm.createDirectory(at: sdURL, withIntermediateDirectories: true) }
            for name in Self.standardDirectories {
                let dir = sdURL.appendingPathComponent(name)
                if !fm.fileExists(atPath: dir.path) {
                    try fm.createDirectory(at: dir, withIntermediateDirectories: false)
                    madeEntries.append(dir)
                }
            }
            madeEntries.append(sdURL.appendingPathComponent("keys"))
            let material = try await SDKeyMaterial(sdURL: sdURL, argon2: argon2).create(passphrase: passphrase)
            guard let keyIdBytes = SDKeyMaterial.keyIdToBytes(material.keyId) else { throw SDCreateError.invalidKeyId }

            let versionURL = sdURL.appendingPathComponent("SD_VERSION")
            madeEntries.append(versionURL)
            try Data(String(StorageDirectoryManager.encryptedSDVersion).utf8).write(to: versionURL, options: .atomic)

            let sdId = Base32IdGenerator.generate()
            try Self.writeNewFile(Data(sdId.utf8), at: sdURL.appendingPathComponent("SD_ID"))

            registry.registerUnlocked(root: sdURL, keyId: keyIdBytes, contentKey: material.contentKey)
            return SDCreatedStorage(sdId: sdId, root: sdURL, keyId: material.keyId, recoveryKey: material.recoveryKey)
        } catch {
            cleanUp()
            throw error
        }
    }

    /// Undo `create` when a later step fails (the storage could not be registered): forget the key and
    /// remove the folder. `create` only accepts an empty or absent folder, so everything in it is ours.
    func discard(_ created: SDCreatedStorage) {
        registry.unregister(root: created.root)
        try? FileManager.default.removeItem(at: created.root)
    }

    /// Temp file + rename. `moveItem` fails if the destination exists, so this never overwrites.
    private static func writeNewFile(_ data: Data, at url: URL) throws {
        let fm = FileManager.default
        let temp = url.deletingLastPathComponent().appendingPathComponent(".\(url.lastPathComponent).tmp-\(UUID().uuidString)")
        try data.write(to: temp, options: .atomic)
        do {
            try fm.moveItem(at: temp, to: url)
        } catch {
            try? fm.removeItem(at: temp)
            throw SDCreateError.alreadyExists
        }
    }

    // MARK: unlock / attach

    /// Try `secret` against the SD's key files. On success the key is registered (the SD opens) and,
    /// if `remember` is set, saved on this device. A wrong secret or missing key files leave the SD locked.
    func unlock(
        root: URL, sdId: String, secret: SDUnlockSecret, remember: SDUnlockManager.Option?,
        onProgress: (@Sendable (SDUnlockProgress) -> Void)? = nil
    ) async -> SDSetupUnlockResult {
        switch await SDKeyMaterial(sdURL: root, argon2: argon2).unlock(secret, onProgress: onProgress) {
        case let .unlocked(contentKey, keyId, _):
            guard let keyIdBytes = SDKeyMaterial.keyIdToBytes(keyId) else { return .wrongSecret }
            registry.registerUnlocked(root: root, keyId: keyIdBytes, contentKey: contentKey)
            var rememberFailed = false
            if let remember {
                do {
                    try await unlockManager.remember(sdId: sdId, keyId: keyIdBytes, contentKey: contentKey, option: remember)
                } catch {
                    NSLog("[EncryptedSDSetup] could not remember key for %@: %@", sdId, "\(error)")
                    rememberFailed = true
                }
            }
            return .unlocked(rememberFailed: rememberFailed)
        case .cancelled: return .cancelled
        case let .notSynced(reason): return .notSynced(reason)
        case .wrongSecret: return .wrongSecret
        }
    }

    // MARK: change passphrase

    /// Replace the SD passphrase. `current` must be a passphrase (the recovery key is not accepted).
    /// The recovery slot is never touched.
    func changePassphrase(root: URL, current: String, new: String) async -> ChangePassphraseResult {
        guard !new.isEmpty else { return .failed }
        let material = SDKeyMaterial(sdURL: root, argon2: argon2)
        switch await material.unlock(.passphrase(current)) {
        case let .unlocked(contentKey, _, slotId):
            do {
                _ = try await material.changePassphrase(oldSlotId: slotId, contentKey: contentKey, newPassphrase: new)
                return .changed
            } catch {
                NSLog("[EncryptedSDSetup] change passphrase failed: %@", "\(error)")
                return .failed
            }
        case .wrongSecret: return .wrongPassphrase
        case .notSynced: return .notSynced
        case .cancelled: return .failed
        }
    }
}
