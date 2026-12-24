import Foundation

/// When encrypted SDs lock and re-open.
///
/// The app locks every encrypted SD once it has been in the background for `lockDelay` seconds
/// (0 = as soon as it backgrounds). Back in the foreground, SDs that were remembered passwordless are
/// re-opened from the Keychain (behind Face ID if that gate is on); local-password SDs and any SD whose
/// biometric check fails stay locked until the user unlocks them. Locking drops the key from the
/// registry, which clears the gateway's decrypted caches and the exported plaintext copies.
@MainActor
final class SDLockPolicy {
    struct Target {
        let sdId: String
        let root: URL
    }

    static let delayDefaultsKey = "encryptedSDLockDelaySeconds"
    static let defaultDelay: TimeInterval = 60

    static let shared = SDLockPolicy(
        registry: .shared, unlockManager: .shared,
        targets: {
            StorageDirectoryManager.shared.concurrentRegisteredDirectories.compactMap { sd in
                guard let url = sd.url, SDKeyRegistry.shared.resolve(url) != nil else { return nil }
                return Target(sdId: sd.id, root: url)
            }
        },
        lockDelay: {
            let stored = UserDefaults.standard.object(forKey: delayDefaultsKey) as? Double
            return stored ?? defaultDelay
        },
        onUnlocked: { Task { @MainActor in await SyncMonitor.shared.triggerSync() } })

    private let registry: SDKeyRegistry
    private let unlockManager: SDUnlockManager
    private let targets: () -> [Target]
    private let lockDelay: () -> TimeInterval
    private let now: () -> Date
    private let onUnlocked: () -> Void
    private var backgroundedAt: Date?
    private var unlockPass: Task<Void, Never>?

    init(
        registry: SDKeyRegistry, unlockManager: SDUnlockManager,
        targets: @escaping () -> [Target], lockDelay: @escaping () -> TimeInterval,
        now: @escaping () -> Date = Date.init, onUnlocked: @escaping () -> Void = {}
    ) {
        self.registry = registry
        self.unlockManager = unlockManager
        self.targets = targets
        self.lockDelay = lockDelay
        self.now = now
        self.onUnlocked = onUnlocked
    }

    func appDidEnterBackground() {
        backgroundedAt = now()
        if lockDelay() <= 0 { lockAll() }
    }

    func appWillEnterForeground() async {
        let since = backgroundedAt
        backgroundedAt = nil
        if let since, now().timeIntervalSince(since) >= lockDelay() { lockAll() }
        await unlockRemembered()
    }

    /// Re-open every locked SD that can be opened without typing anything.
    /// Only one pass runs at a time: a second caller (launch triggers it from both restore-access and
    /// the scene turning active) waits for the running pass instead of prompting for Face ID again.
    func unlockRemembered() async {
        if let running = unlockPass { return await running.value }
        let pass = Task { @MainActor in
            for t in self.targets() where self.registry.isLocked(t.root) {
                if await self.unlockManager.autoUnlock(sdId: t.sdId, root: t.root) == .unlocked { self.onUnlocked() }
            }
        }
        unlockPass = pass
        await pass.value
        unlockPass = nil
    }

    func lockAll() {
        for t in targets() { registry.lock(root: t.root) }
    }
}

/// Calls `onUnlock(root)` whenever an SD in the registry becomes unlocked, so sync resumes however the
/// unlock happened (Keychain, password, passphrase).
final class SDUnlockSyncTrigger: @unchecked Sendable {
    private let registry: SDKeyRegistry
    private var token: UUID?

    init(registry: SDKeyRegistry, onUnlock: @escaping (String) -> Void) {
        self.registry = registry
        token = registry.subscribe { [weak registry] root in
            if case .unlocked? = registry?.state(forRoot: root) { onUnlock(root) }
        }
    }

    deinit { if let token { registry.unsubscribe(token) } }
}
