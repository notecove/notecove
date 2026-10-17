import XCTest
@testable import NoteCove

final class InMemorySecretStore: SDSecretStore, @unchecked Sendable {
    var items: [String: Data] = [:]
    func save(_ data: Data, account: String) throws { items[account] = data }
    func load(account: String) throws -> Data? { items[account] }
    func delete(account: String) { items[account] = nil }
    func deleteAll() { items = [:] }
}

final class FakeAuthenticator: SDAuthenticator, @unchecked Sendable {
    var outcome: SDAuthOutcome = .success
    /// Keeps the prompt "on screen" so overlapping unlock attempts can be observed
    var promptDuration: UInt64 = 0
    private(set) var prompts = 0
    func authenticate(reason: String) async -> SDAuthOutcome {
        prompts += 1
        if promptDuration > 0 { try? await Task.sleep(nanoseconds: promptDuration) }
        return outcome
    }
}

final class SDUnlockManagerTests: XCTestCase {
    private var store: InMemorySecretStore!
    private var auth: FakeAuthenticator!
    private var registry: SDKeyRegistry!
    private var manager: SDUnlockManager!
    private let root = URL(fileURLWithPath: "/tmp/unlock-test-sd")
    private let keyId = Data(repeating: 3, count: 16)
    private let contentKey = Data((0..<32).map { UInt8($0) })

    override func setUp() {
        store = InMemorySecretStore()
        auth = FakeAuthenticator()
        registry = SDKeyRegistry()
        registry.registerLocked(root: root)
        manager = SDUnlockManager(
            store: store, registry: registry, authenticator: auth,
            localKdf: SDArgon2Params(memoryKiB: 64, iterations: 1, parallelism: 1))
    }

    private func isUnlocked() -> Bool {
        if case .unlocked = registry.resolve(root)?.state { return true }
        return false
    }

    // MARK: passwordless

    func testNothingRememberedMeansNotRemembered() async {
        XCTAssertNil(manager.mode(forSD: "sd1"))
        let r = await manager.autoUnlock(sdId: "sd1", root: root)
        XCTAssertEqual(r, .notRemembered)
        XCTAssertFalse(isUnlocked())
    }

    func testPasswordlessRoundTrip() async throws {
        try await manager.remember(sdId: "sd1", keyId: keyId, contentKey: contentKey, option: .passwordless)
        XCTAssertEqual(manager.mode(forSD: "sd1"), .passwordless)
        let r = await manager.autoUnlock(sdId: "sd1", root: root)
        XCTAssertEqual(r, .unlocked)
        guard case let .unlocked(id, key)? = registry.resolve(root)?.state else { return XCTFail("not unlocked") }
        XCTAssertEqual(id, keyId); XCTAssertEqual(key, contentKey)
        XCTAssertEqual(auth.prompts, 0, "no biometric gate by default")
    }

    func testForgetRemovesTheKeyAndSDStaysLocked() async throws {
        try await manager.remember(sdId: "sd1", keyId: keyId, contentKey: contentKey, option: .passwordless)
        manager.forget(sdId: "sd1")
        XCTAssertTrue(store.items.isEmpty, "nothing may remain in the store")
        let r = await manager.autoUnlock(sdId: "sd1", root: root)
        XCTAssertEqual(r, .notRemembered)
    }

    func testForgetDuringLocalPasswordDerivationIsNotUndone() async throws {
        // The SD is removed while remember() is still deriving the wrapping key
        manager.afterDerivationForTesting = { [manager] in manager!.forget(sdId: "sd1") }
        try await manager.remember(sdId: "sd1", keyId: keyId, contentKey: contentKey, option: .localPassword("local-pass"))
        XCTAssertTrue(store.items.isEmpty, "a removed SD's key must not be written back")
        XCTAssertNil(manager.mode(forSD: "sd1"))
    }

    func testStoredBytesDoNotContainTheKeyInLocalPasswordMode() async throws {
        try await manager.remember(sdId: "sd1", keyId: keyId, contentKey: contentKey, option: .localPassword("hunter2"))
        let b64 = Data(contentKey.base64EncodedString().utf8)
        for (_, v) in store.items {
            XCTAssertNil(v.range(of: contentKey), "content key must be wrapped")
            XCTAssertNil(v.range(of: b64), "content key must be wrapped")
        }
    }

    func testRememberReplacesPreviousMode() async throws {
        try await manager.remember(sdId: "sd1", keyId: keyId, contentKey: contentKey, option: .localPassword("pw"))
        try await manager.remember(sdId: "sd1", keyId: keyId, contentKey: contentKey, option: .passwordless)
        XCTAssertEqual(manager.mode(forSD: "sd1"), .passwordless)
        XCTAssertEqual(store.items.count, 1)
    }

    // MARK: local password

    func testLocalPasswordUnlockAndWrongPassword() async throws {
        try await manager.remember(sdId: "sd1", keyId: keyId, contentKey: contentKey, option: .localPassword("hunter2"))
        XCTAssertEqual(manager.mode(forSD: "sd1"), .localPassword)

        let auto = await manager.autoUnlock(sdId: "sd1", root: root)
        XCTAssertEqual(auto, .needsLocalPassword)
        XCTAssertFalse(isUnlocked())

        let wrong = await manager.unlock(sdId: "sd1", root: root, localPassword: "nope")
        XCTAssertEqual(wrong, .wrongPassword)
        XCTAssertFalse(isUnlocked())

        let ok = await manager.unlock(sdId: "sd1", root: root, localPassword: "hunter2")
        XCTAssertEqual(ok, .unlocked)
        guard case let .unlocked(id, key)? = registry.resolve(root)?.state else { return XCTFail("not unlocked") }
        XCTAssertEqual(id, keyId); XCTAssertEqual(key, contentKey)
    }

    func testChangeLocalPassword() async throws {
        try await manager.remember(sdId: "sd1", keyId: keyId, contentKey: contentKey, option: .localPassword("old"))
        let bad = await manager.changeLocalPassword(sdId: "sd1", old: "wrong", new: "new")
        XCTAssertFalse(bad)
        let good = await manager.changeLocalPassword(sdId: "sd1", old: "old", new: "new")
        XCTAssertTrue(good)
        let oldNow = await manager.unlock(sdId: "sd1", root: root, localPassword: "old")
        XCTAssertEqual(oldNow, .wrongPassword)
        let newNow = await manager.unlock(sdId: "sd1", root: root, localPassword: "new")
        XCTAssertEqual(newNow, .unlocked)
    }

    func testPasswordUnlockRefusesAPasswordlessSD() async throws {
        try await manager.remember(sdId: "sd1", keyId: keyId, contentKey: contentKey, option: .passwordless)
        manager.setRequireBiometrics(true, sdId: "sd1")
        let r = await manager.unlock(sdId: "sd1", root: root, localPassword: "anything")
        XCTAssertEqual(r, .notPasswordProtected)
        XCTAssertFalse(isUnlocked(), "the password path must not bypass the biometric gate")
        XCTAssertEqual(auth.prompts, 0)
    }

    // MARK: biometric gate

    func testBiometricGateSuccessUnlocks() async throws {
        try await manager.remember(sdId: "sd1", keyId: keyId, contentKey: contentKey, option: .passwordless)
        manager.setRequireBiometrics(true, sdId: "sd1")
        let r = await manager.autoUnlock(sdId: "sd1", root: root)
        XCTAssertEqual(r, .unlocked)
        XCTAssertEqual(auth.prompts, 1)
    }

    func testBiometricCancelKeepsLockedAndAsksForPassphrase() async throws {
        try await manager.remember(sdId: "sd1", keyId: keyId, contentKey: contentKey, option: .passwordless)
        manager.setRequireBiometrics(true, sdId: "sd1")
        auth.outcome = .cancelled
        let r = await manager.autoUnlock(sdId: "sd1", root: root)
        XCTAssertEqual(r, .needsPassphrase)
        XCTAssertFalse(isUnlocked())
    }

    func testBiometricFailureFallsBackToPassphrase() async throws {
        try await manager.remember(sdId: "sd1", keyId: keyId, contentKey: contentKey, option: .passwordless)
        manager.setRequireBiometrics(true, sdId: "sd1")
        auth.outcome = .failed
        let r = await manager.autoUnlock(sdId: "sd1", root: root)
        XCTAssertEqual(r, .needsPassphrase)
        XCTAssertFalse(isUnlocked())
    }

    func testBiometricUnavailableFallsBackToPassphrase() async throws {
        try await manager.remember(sdId: "sd1", keyId: keyId, contentKey: contentKey, option: .passwordless)
        manager.setRequireBiometrics(true, sdId: "sd1")
        auth.outcome = .unavailable
        let r = await manager.autoUnlock(sdId: "sd1", root: root)
        XCTAssertEqual(r, .needsPassphrase)
    }

    func testBiometricGateOffMeansNoPrompt() async throws {
        try await manager.remember(sdId: "sd1", keyId: keyId, contentKey: contentKey, option: .passwordless)
        manager.setRequireBiometrics(true, sdId: "sd1")
        manager.setRequireBiometrics(false, sdId: "sd1")
        _ = await manager.autoUnlock(sdId: "sd1", root: root)
        XCTAssertEqual(auth.prompts, 0)
    }

    func testConcurrentRememberAndSetBiometricsNeverLoseTheSetting() async throws {
        for _ in 0..<100 {
            try await manager.remember(sdId: "sd1", keyId: keyId, contentKey: contentKey, option: .passwordless)
            manager.setRequireBiometrics(false, sdId: "sd1")
            let m = manager!, k = keyId, c = contentKey
            async let remembered: Void = m.remember(sdId: "sd1", keyId: k, contentKey: c, option: .passwordless)
            async let flipped: Void = Task.detached { m.setRequireBiometrics(true, sdId: "sd1") }.value
            _ = try await (remembered, flipped)
            XCTAssertTrue(manager.requiresBiometrics(sdId: "sd1"))
        }
    }

    func testForgetUsesTheSameLockAsOtherUpdates() async throws {
        try await manager.remember(sdId: "sd1", keyId: keyId, contentKey: contentKey, option: .passwordless)
        manager.forget(sdId: "sd1")
        XCTAssertNil(manager.mode(forSD: "sd1"))
    }

    // MARK: fresh install

    func testRemembersAreDroppedOnFirstLaunchOfAFreshInstall() async throws {
        let defaults = UserDefaults(suiteName: "nc-fresh-\(UUID().uuidString)")!
        try await manager.remember(sdId: "sd1", keyId: keyId, contentKey: contentKey, option: .passwordless)

        XCTAssertTrue(manager.purgeStaleKeysIfFreshInstall(defaults: defaults), "no marker means this is a fresh install")
        XCTAssertNil(manager.mode(forSD: "sd1"), "keys left in the Keychain by a deleted install must not unlock anything")

        try await manager.remember(sdId: "sd1", keyId: keyId, contentKey: contentKey, option: .passwordless)
        XCTAssertFalse(manager.purgeStaleKeysIfFreshInstall(defaults: defaults))
        XCTAssertEqual(manager.mode(forSD: "sd1"), .passwordless, "later launches keep the remembered keys")
    }

    func testBiometricSettingSurvivesRememberingAgain() async throws {
        try await manager.remember(sdId: "sd1", keyId: keyId, contentKey: contentKey, option: .passwordless)
        manager.setRequireBiometrics(true, sdId: "sd1")
        try await manager.remember(sdId: "sd1", keyId: keyId, contentKey: contentKey, option: .passwordless)
        XCTAssertTrue(manager.requiresBiometrics(sdId: "sd1"))
    }
}

/// The real Keychain (the unit tests run inside the app on the simulator)
final class KeychainSecretStoreTests: XCTestCase {
    private let store = KeychainSecretStore(service: "notecove.tests.\(UUID().uuidString)")
    private let account = "acct"

    override func tearDown() { store.delete(account: account) }

    func testSaveLoadReplaceDelete() throws {
        XCTAssertNil(try store.load(account: account))
        try store.save(Data([1, 2, 3]), account: account)
        XCTAssertEqual(try store.load(account: account), Data([1, 2, 3]))
        try store.save(Data([9]), account: account)
        XCTAssertEqual(try store.load(account: account), Data([9]))
        store.delete(account: account)
        XCTAssertNil(try store.load(account: account))
    }

    func testReplacingAnItemUpdatesItInPlace() throws {
        try store.save(Data([1]), account: account)
        let created = store.creationDate(account: account)
        XCTAssertNotNil(created)
        Thread.sleep(forTimeInterval: 0.05)
        try store.save(Data([2]), account: account)
        XCTAssertEqual(store.creationDate(account: account), created, "a delete-then-add would give a new item")
        XCTAssertEqual(store.accessibility(account: account), kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly as String)
    }

    func testDeleteAllRemovesOnlyThisService() throws {
        let other = KeychainSecretStore(service: "notecove.tests.other.\(UUID().uuidString)")
        defer { other.delete(account: account) }
        try store.save(Data([1]), account: account)
        try other.save(Data([2]), account: account)
        store.deleteAll()
        XCTAssertNil(try store.load(account: account))
        XCTAssertEqual(try other.load(account: account), Data([2]))
    }

    func testItemIsDeviceOnlyAfterFirstUnlock() throws {
        try store.save(Data([1]), account: account)
        XCTAssertEqual(store.accessibility(account: account), kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly as String)
    }
}
