import Foundation

/// Whether an encrypted storage directory can currently be read and written.
enum SDKeyState {
    case unlocked(keyId: Data, contentKey: Data)
    case locked
}

struct SDResolvedPath {
    /// Registered SD root the path lives under
    let root: String
    /// Path relative to the root, '/'-separated ('' for the root itself)
    let relative: String
    let state: SDKeyState
}

/// Failures of `SDFileGateway`. Locked and plaintext errors are distinct so callers never mistake
/// them for "file missing" and re-create or overwrite data.
enum SDGatewayError: Error, Equatable {
    case locked(root: String)
    /// The SD was migrated elsewhere (MIGRATED_TO) and is read-only
    case frozen(path: String)
    case plaintextInEncryptedSD(path: String)
    case keyMismatch(path: String)
    /// The file is a cloud placeholder that has not been downloaded yet
    case notDownloaded(path: String)
    case legacyYjson(path: String)
    /// The path is inside a folder that is an encrypted SD (it has `keys/KEYINFO`) but no registered
    /// root matched it, so writing would put plaintext beside the keys
    case unregisteredEncryptedSD(path: String)
    case crossSD(from: String, to: String)
    /// Damaged beyond a torn tail: authentication failed on a frame that is not the last, or the
    /// structure is invalid
    case corrupt(path: String, detail: String)
}

/// Which storage directories are encrypted, and whether each is unlocked. `SDFileGateway`
/// consults it on every operation; a root that is not registered is an ordinary plaintext SD.
/// Port of `packages/shared/src/crypto/sd-key-registry.ts`. Thread-safe.
///
/// Unlike the TypeScript registry, key bytes are not zeroed on lock: Swift `Data` is a copy-on-write
/// value, so overwriting "the" buffer cannot be guaranteed. Locking removes every reference and the
/// gateway drops its decrypted caches; the key is released by ARC.
final class SDKeyRegistry: @unchecked Sendable {
    /// The registry the app's storage code consults
    static let shared = SDKeyRegistry()

    private let lock = NSLock()
    private var roots: [String: SDKeyState] = [:]
    private var frozen: Set<String> = []
    private var listeners: [UUID: (String) -> Void] = [:]

    static func normalize(_ url: URL) -> String { normalize(path: url.path) }

    static func normalize(path: String) -> String {
        // Collapse `.` and `..` so every spelling of a path maps to one registry key
        let collapsed = path.contains("/.") ? URL(fileURLWithPath: path).standardized.path : path
        let trimmed = collapsed.count > 1 && collapsed.hasSuffix("/") ? String(collapsed.dropLast()) : collapsed
        // `/var`, `/tmp` and `/etc` are symlinks into `/private`, and directory listings hand back the resolved form.
        // Both spellings must find the same SD, or a write through one would skip the encryption.
        for link in ["/var", "/tmp", "/etc"] {
            let resolved = "/private" + link
            if trimmed == resolved || trimmed.hasPrefix(resolved + "/") { return String(trimmed.dropFirst("/private".count)) }
        }
        return trimmed
    }

    /// Register an encrypted SD as unlocked. The key bytes are copied.
    func registerUnlocked(root: URL, keyId: Data, contentKey: Data) {
        set(Self.normalize(root), .unlocked(keyId: Data(keyId), contentKey: Data(contentKey)))
    }

    func registerLocked(root: URL) {
        set(Self.normalize(root), .locked)
    }

    /// Forget the key and mark the SD locked.
    func lock(root: URL) { registerLocked(root: root) }

    /// The SD is no longer treated as encrypted.
    func unregister(root: URL) {
        let key = Self.normalize(root)
        lock.lock(); roots[key] = nil; lock.unlock()
        notify(key)
    }

    /// Make a storage directory (encrypted or not) read-only. Registration is not required.
    func freeze(root: URL) {
        lock.lock(); frozen.insert(Self.normalize(root)); lock.unlock()
    }

    func unfreeze(root: URL) {
        lock.lock(); frozen.remove(Self.normalize(root)); lock.unlock()
    }

    func isFrozen(_ url: URL) -> Bool {
        let p = Self.normalize(url)
        lock.lock(); defer { lock.unlock() }
        return frozen.contains { Self.contains(root: $0, path: p) }
    }

    /// The encrypted SD containing `url`, preferring the longest matching root.
    func resolve(_ url: URL) -> SDResolvedPath? {
        let p = Self.normalize(url)
        lock.lock(); defer { lock.unlock() }
        var best: String?
        for root in roots.keys where Self.contains(root: root, path: p) {
            if best == nil || root.count > best!.count { best = root }
        }
        guard let root = best, let state = roots[root] else { return nil }
        let relative = p == root ? "" : String(p.dropFirst(root == "/" ? 1 : root.count + 1))
        return SDResolvedPath(root: root, relative: relative, state: state)
    }

    /// Current state of a registered root, or nil if it is not registered.
    func state(forRoot root: String) -> SDKeyState? {
        lock.lock(); defer { lock.unlock() }
        return roots[root]
    }

    /// True when `url` is inside a registered encrypted SD that is currently locked. Plaintext
    /// (unregistered) paths are never locked.
    func isLocked(_ url: URL) -> Bool {
        if case .locked? = resolve(url)?.state { return true }
        return false
    }

    /// Called whenever a root's state changes (lock, unlock, unregister). Returns a token for `unsubscribe`.
    @discardableResult
    func subscribe(_ listener: @escaping (String) -> Void) -> UUID {
        let token = UUID()
        lock.lock(); listeners[token] = listener; lock.unlock()
        return token
    }

    func unsubscribe(_ token: UUID) {
        lock.lock(); listeners[token] = nil; lock.unlock()
    }

    // MARK: private

    private static func contains(root: String, path: String) -> Bool {
        path == root || path.hasPrefix(root == "/" ? "/" : root + "/")
    }

    private func set(_ key: String, _ state: SDKeyState) {
        lock.lock(); roots[key] = state; lock.unlock()
        notify(key)
    }

    /// Listeners run outside the registry lock, so they may call back into the registry or gateway.
    private func notify(_ root: String) {
        lock.lock(); let current = Array(listeners.values); lock.unlock()
        for l in current { l(root) }
    }
}
