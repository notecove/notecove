import Foundation

enum SDEncryptionKind: Equatable {
    case plain
    case encrypted
    /// `keys/` exists but `KEYINFO` has not arrived (cloud sync still in progress)
    case encryptedKeysMissing
    /// `KEYINFO` is an undownloaded cloud placeholder
    case encryptedKeysNotDownloaded

    var isEncrypted: Bool { self != .plain }
}

struct SDEncryptionInfo: Equatable, Sendable {
    let kind: SDEncryptionKind
    /// `MIGRATED_TO` is present: the SD was moved elsewhere and is read-only
    let isFrozen: Bool
}

/// Classifies a storage directory from its plaintext marker files (`keys/`, `keys/KEYINFO`,
/// `MIGRATED_TO`), which the encryption format leaves unencrypted. Looks at names only, never contents.
enum SDEncryptionDetector {
    static func inspect(_ url: URL) -> SDEncryptionInfo {
        let fm = FileManager.default
        let keysDir = url.appendingPathComponent("keys")
        let kind: SDEncryptionKind
        if fm.fileExists(atPath: keysDir.appendingPathComponent("KEYINFO").path) {
            kind = .encrypted
        } else if fm.fileExists(atPath: keysDir.appendingPathComponent(".KEYINFO.icloud").path) {
            kind = .encryptedKeysNotDownloaded
        } else if fm.fileExists(atPath: keysDir.path) {
            kind = .encryptedKeysMissing
        } else if declaresEncryptedVersion(url) {
            kind = .encryptedKeysMissing
        } else {
            kind = .plain
        }
        let frozen = fm.fileExists(atPath: url.appendingPathComponent("MIGRATED_TO").path)
            || fm.fileExists(atPath: url.appendingPathComponent(".MIGRATED_TO.icloud").path)
        return SDEncryptionInfo(kind: kind, isFrozen: frozen)
    }

    /// `SD_VERSION` 2 marks an encrypted SD even before `keys/` has arrived. SD_VERSION is plaintext.
    private static func declaresEncryptedVersion(_ url: URL) -> Bool {
        guard let text = try? SDFileGateway.shared.readText(url.appendingPathComponent("SD_VERSION")) else { return false }
        return Int(text.trimmingCharacters(in: .whitespacesAndNewlines)) == StorageDirectoryManager.encryptedSDVersion
    }

    /// Makes the registry match what was found: encrypted SDs become locked (unless already unlocked)
    /// so the gateway never treats them as plaintext; frozen SDs become read-only.
    static func apply(_ info: SDEncryptionInfo, to url: URL, registry: SDKeyRegistry = .shared) {
        if info.kind.isEncrypted {
            if case .unlocked = registry.state(forRoot: SDKeyRegistry.normalize(url)) {} else {
                registry.registerLocked(root: url)
            }
        }
        if info.isFrozen { registry.freeze(root: url) } else { registry.unfreeze(root: url) }
    }
}
