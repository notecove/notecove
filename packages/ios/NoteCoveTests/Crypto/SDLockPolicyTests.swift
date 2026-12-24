import XCTest
@testable import NoteCove

@MainActor
final class SDLockPolicyTests: XCTestCase {
    private var store: InMemorySecretStore!
    private var auth: FakeAuthenticator!
    private var registry: SDKeyRegistry!
    private var manager: SDUnlockManager!
    private var clock = Date(timeIntervalSince1970: 1_000_000)
    private var delay: TimeInterval = 60
    private var unlockedCalls = 0
    private let rootA = URL(fileURLWithPath: "/tmp/lock-policy-a")
    private let rootB = URL(fileURLWithPath: "/tmp/lock-policy-b")
    private let key = Data(repeating: 5, count: 32)
    private let keyId = Data(repeating: 6, count: 16)

    override func setUp() {
        store = InMemorySecretStore(); auth = FakeAuthenticator(); registry = SDKeyRegistry()
        manager = SDUnlockManager(
            store: store, registry: registry, authenticator: auth,
            localKdf: SDArgon2Params(memoryKiB: 64, iterations: 1, parallelism: 1))
        unlockedCalls = 0; delay = 60
    }

    private func makePolicy() -> SDLockPolicy {
        SDLockPolicy(
            registry: registry, unlockManager: manager,
            targets: { [.init(sdId: "a", root: self.rootA), .init(sdId: "b", root: self.rootB)] },
            lockDelay: { self.delay }, now: { self.clock }, onUnlocked: { self.unlockedCalls += 1 })
    }

    private func unlocked(_ root: URL) -> Bool {
        if case .unlocked = registry.resolve(root)?.state { return true }
        return false
    }

    private func setUpBoth() async throws {
        registry.registerLocked(root: rootA); registry.registerLocked(root: rootB)
        try await manager.remember(sdId: "a", keyId: keyId, contentKey: key, option: .passwordless)
        try await manager.remember(sdId: "b", keyId: keyId, contentKey: key, option: .localPassword("pw"))
        _ = await manager.autoUnlock(sdId: "a", root: rootA)
        _ = await manager.unlock(sdId: "b", root: rootB, localPassword: "pw")
        XCTAssertTrue(unlocked(rootA) && unlocked(rootB))
    }

    func testOverlappingUnlockPassesPromptOnlyOnce() async throws {
        registry.registerLocked(root: rootA)
        try await manager.remember(sdId: "a", keyId: keyId, contentKey: key, option: .passwordless)
        manager.setRequireBiometrics(true, sdId: "a")
        auth.promptDuration = 100_000_000
        let p = makePolicy()
        // Launch does both: restore-access unlocks remembered SDs and the scene turns active
        async let restore: Void = p.unlockRemembered()
        async let active: Void = p.appWillEnterForeground()
        _ = await (restore, active)
        XCTAssertEqual(auth.prompts, 1, "one Face ID prompt, not one per caller")
        XCTAssertTrue(unlocked(rootA))
        XCTAssertEqual(unlockedCalls, 1)
    }

    func testUnlockPassRunsAgainAfterTheFirstFinishes() async throws {
        registry.registerLocked(root: rootA)
        try await manager.remember(sdId: "a", keyId: keyId, contentKey: key, option: .passwordless)
        manager.setRequireBiometrics(true, sdId: "a")
        let p = makePolicy()
        auth.outcome = .cancelled
        await p.unlockRemembered()
        XCTAssertFalse(unlocked(rootA))
        auth.outcome = .success
        await p.unlockRemembered()
        XCTAssertTrue(unlocked(rootA), "a finished pass must not block the next one")
        XCTAssertEqual(auth.prompts, 2)
    }

    func testRegistryIsLockedReportsLockedOnly() {
        XCTAssertFalse(registry.isLocked(rootA), "unregistered is plaintext, not locked")
        registry.registerLocked(root: rootA)
        XCTAssertTrue(registry.isLocked(rootA))
        XCTAssertTrue(registry.isLocked(rootA.appendingPathComponent("notes/x")))
        registry.registerUnlocked(root: rootA, keyId: keyId, contentKey: key)
        XCTAssertFalse(registry.isLocked(rootA))
    }

    func testStaysUnlockedWithinTheGracePeriod() async throws {
        try await setUpBoth()
        let p = makePolicy()
        p.appDidEnterBackground()
        clock = clock.addingTimeInterval(30)
        await p.appWillEnterForeground()
        XCTAssertTrue(unlocked(rootA) && unlocked(rootB))
    }

    func testLocksAfterTheGracePeriodThenReopensPasswordlessOnly() async throws {
        try await setUpBoth()
        let p = makePolicy()
        p.appDidEnterBackground()
        clock = clock.addingTimeInterval(61)
        await p.appWillEnterForeground()
        XCTAssertTrue(unlocked(rootA), "passwordless SD is reopened from the Keychain")
        XCTAssertFalse(unlocked(rootB), "a local-password SD needs the password")
        XCTAssertTrue(registry.isLocked(rootB))
        XCTAssertEqual(unlockedCalls, 1)
    }

    func testZeroDelayLocksWhileStillInTheBackground() async throws {
        try await setUpBoth()
        delay = 0
        makePolicy().appDidEnterBackground()
        XCTAssertTrue(registry.isLocked(rootA) && registry.isLocked(rootB))
    }

    func testBiometricCancelKeepsPasswordlessSDLockedAfterTimeout() async throws {
        try await setUpBoth()
        manager.setRequireBiometrics(true, sdId: "a")
        auth.outcome = .cancelled
        let p = makePolicy()
        p.appDidEnterBackground()
        clock = clock.addingTimeInterval(120)
        await p.appWillEnterForeground()
        XCTAssertTrue(registry.isLocked(rootA))
        XCTAssertEqual(unlockedCalls, 0)
    }

    func testLockingDropsTheKeyFromTheRegistry() async throws {
        try await setUpBoth()
        delay = 0
        makePolicy().appDidEnterBackground()
        if case .unlocked? = registry.resolve(rootA)?.state { XCTFail("key must be gone") }
    }

    func testUnlockRunsTheCallbackOnlyForLockedSDs() async throws {
        try await setUpBoth()
        await makePolicy().unlockRemembered()
        XCTAssertEqual(unlockedCalls, 0, "nothing was locked, nothing newly unlocked")
    }

    // MARK: sync trigger

    func testSyncTriggerFiresOnUnlockNotOnLock() {
        var fired: [String] = []
        let trigger = SDUnlockSyncTrigger(registry: registry) { fired.append($0) }
        registry.registerLocked(root: rootA)
        XCTAssertTrue(fired.isEmpty)
        registry.registerUnlocked(root: rootA, keyId: keyId, contentKey: key)
        XCTAssertEqual(fired, [SDKeyRegistry.normalize(rootA)])
        registry.lock(root: rootA)
        XCTAssertEqual(fired.count, 1)
        withExtendedLifetime(trigger) {}
    }
}

/// Sync entry points must not touch a locked SD: no reads, no watermark or catch-up changes.
@MainActor
final class LockedSDSyncGatingTests: XCTestCase {
    private var dir: URL!
    private let sdId = "locked-sd-gating"

    override func setUp() async throws {
        dir = FileManager.default.temporaryDirectory.appendingPathComponent("gate-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        StorageDirectoryManager.shared.setTestDirectory(url: dir, id: sdId)
        SDKeyRegistry.shared.registerLocked(root: dir)
    }

    override func tearDown() async throws {
        SDKeyRegistry.shared.unregister(root: dir)
        StorageDirectoryManager.shared.clearTestDirectory()
        try? FileManager.default.removeItem(at: dir)
    }

    func testManagerReportsLockedSD() {
        XCTAssertTrue(StorageDirectoryManager.shared.isLocked(sdId: sdId))
        SDKeyRegistry.shared.unregister(root: dir)
        XCTAssertFalse(StorageDirectoryManager.shared.isLocked(sdId: sdId))
    }

    func testResolveSDURLHidesLockedSD() async {
        let locked = await CRDTManager.shared.resolveSDURL(sdId: sdId)
        XCTAssertNil(locked)
        SDKeyRegistry.shared.unregister(root: dir)
        let open = await CRDTManager.shared.resolveSDURL(sdId: sdId)
        XCTAssertNotNil(open)
    }

    func testFullSyncAndIncrementalSyncSkipALockedActiveSD() async throws {
        let before = BackgroundSyncService.shared.lockedSkipCount
        let count = try await BackgroundSyncService.shared.fullSync()
        XCTAssertEqual(count, 0)
        try await BackgroundSyncService.shared.incrementalSync()
        XCTAssertEqual(BackgroundSyncService.shared.lockedSkipCount, before + 2)
    }

    func testActivityAndChangedNoteSyncSkipALockedSD() async {
        let before = BackgroundSyncService.shared.lockedSkipCount
        let entry = ActivityEntry(itemType: "note", itemId: "n1", profileId: "p", sequence: 1, instanceId: "i")
        await BackgroundSyncService.shared.syncFromActivity([entry], sdId: sdId)
        XCTAssertEqual(BackgroundSyncService.shared.lockedSkipCount, before + 1)
        await BackgroundSyncService.shared.syncChangedNotes(["n1"], sdId: sdId)
        XCTAssertEqual(BackgroundSyncService.shared.lockedSkipCount, before + 2)
    }

    func testSingleNoteAndTaskSyncThrowLockedNotMissing() async {
        for op in ["note", "task"] {
            do {
                if op == "note" {
                    _ = try await BackgroundSyncService.shared.syncNote(noteId: "n1", sdId: sdId, sdURL: dir)
                } else {
                    _ = try await BackgroundSyncService.shared.syncTask(taskId: "t1", sdId: sdId, sdURL: dir)
                }
                XCTFail("\(op) sync of a locked SD must not succeed")
            } catch let e as SDGatewayError {
                XCTAssertEqual(e, .locked(root: dir.path))
            } catch {
                XCTFail("\(op): expected the locked error, got \(error)")
            }
        }
    }

    func testSyncMonitorFiltersLockedDirectories() {
        let locked = StorageDirectoryInfo(id: "l", type: "local", url: dir, name: "L")
        let other = FileManager.default.temporaryDirectory.appendingPathComponent("plain-\(UUID().uuidString)")
        let plain = StorageDirectoryInfo(id: "p", type: "local", url: other, name: "P")
        let kept = SyncMonitor.syncableDirectories([locked, plain], registry: .shared)
        XCTAssertEqual(kept.map(\.id), ["p"])
    }
}
