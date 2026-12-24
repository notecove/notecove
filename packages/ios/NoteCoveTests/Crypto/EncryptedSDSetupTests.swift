import XCTest
@testable import NoteCove

/// Creating, unlocking and re-keying an encrypted SD from the app: the logic behind the attach,
/// create and change-passphrase screens.
final class EncryptedSDSetupTests: XCTestCase {
    private var parent: URL!
    private var registry: SDKeyRegistry!
    private var manager: SDUnlockManager!
    private var setup: EncryptedSDSetup!
    private var sdURL: URL { parent.appendingPathComponent("NoteCove") }
    private let cheap = SDArgon2Params(memoryKiB: 1024, iterations: 1, parallelism: 1)

    override func setUp() {
        parent = FileManager.default.temporaryDirectory.appendingPathComponent("setup-\(UUID().uuidString)")
        try? FileManager.default.createDirectory(at: parent, withIntermediateDirectories: true)
        registry = SDKeyRegistry()
        manager = SDUnlockManager(
            store: InMemorySecretStore(), registry: registry, authenticator: FakeAuthenticator(),
            localKdf: SDArgon2Params(memoryKiB: 64, iterations: 1, parallelism: 1))
        setup = EncryptedSDSetup(registry: registry, unlockManager: manager, argon2: cheap)
    }

    override func tearDown() { try? FileManager.default.removeItem(at: parent) }

    private func files(under root: URL) -> [String] {
        let en = FileManager.default.enumerator(at: root, includingPropertiesForKeys: [.isDirectoryKey])!
        var out: [String] = []
        for case let u as URL in en {
            if (try? u.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) == true { continue }
            out.append(String(u.path.dropFirst(root.path.count + 1)))
        }
        return out.sorted()
    }

    private func isUnlocked(_ url: URL) -> Bool {
        if case .unlocked = registry.resolve(url)?.state { return true }
        return false
    }

    // MARK: create

    func testRefusesAFolderThatAlreadyHoldsOtherFilesAndLeavesItUntouched() async throws {
        let notes = sdURL.appendingPathComponent("notes")
        try FileManager.default.createDirectory(at: notes, withIntermediateDirectories: true)
        try Data("plain".utf8).write(to: notes.appendingPathComponent("a.yjson"))
        do {
            _ = try await setup.create(at: sdURL, passphrase: "correct horse")
            XCTFail("a non-empty folder must not become an encrypted storage")
        } catch {
            XCTAssertEqual(error as? SDCreateError, .notEmpty)
        }
        XCTAssertEqual(files(under: sdURL), ["notes/a.yjson"], "nothing was added or removed")
    }

    func testAnEmptyExistingFolderIsAccepted() async throws {
        try FileManager.default.createDirectory(at: sdURL, withIntermediateDirectories: true)
        let created = try await setup.create(at: sdURL, passphrase: "correct horse")
        XCTAssertTrue(FileManager.default.fileExists(atPath: sdURL.appendingPathComponent("SD_ID").path))
        XCTAssertFalse(created.sdId.isEmpty)
    }

    func testDiscardRemovesACreatedStorageAndForgetsItsKey() async throws {
        let created = try await setup.create(at: sdURL, passphrase: "correct horse")
        XCTAssertTrue(isUnlocked(sdURL))
        setup.discard(created)
        XCTAssertFalse(FileManager.default.fileExists(atPath: sdURL.path))
        XCTAssertNil(registry.resolve(sdURL), "the key is no longer registered")
    }

    func testCreatedSDIsEncryptedWithOnlyAllowlistedPlaintext() async throws {
        let created = try await setup.create(at: sdURL, passphrase: "correct horse")

        let names = files(under: sdURL)
        XCTAssertTrue(names.contains("SD_ID") && names.contains("SD_VERSION") && names.contains("keys/KEYINFO"), "\(names)")
        let slots = names.filter { $0.hasPrefix("keys/") && $0.hasSuffix(".slot") }
        XCTAssertEqual(slots.count, 2, "one passphrase slot and one recovery slot")
        XCTAssertEqual(names.count, 3 + 2, "nothing else may be written in plaintext: \(names)")

        XCTAssertEqual(try String(contentsOf: sdURL.appendingPathComponent("SD_VERSION"), encoding: .utf8)
            .trimmingCharacters(in: .whitespacesAndNewlines), "2")
        let sdId = try String(contentsOf: sdURL.appendingPathComponent("SD_ID"), encoding: .utf8)
            .trimmingCharacters(in: .whitespacesAndNewlines)
        XCTAssertEqual(sdId, created.sdId)
        XCTAssertFalse(sdId.isEmpty)
        XCTAssertFalse(created.recoveryKey.isEmpty)
        XCTAssertEqual(SDEncryptionDetector.inspect(sdURL).kind, .encrypted)
    }

    func testCreatedSDHasTheStandardDirectoriesAndIsUnlocked() async throws {
        _ = try await setup.create(at: sdURL, passphrase: "pw")
        for dir in ["notes", "tasks", "folders", "activity", "profiles", "projects", "virtual-folders", "deleted", "media"] {
            var isDir: ObjCBool = false
            XCTAssertTrue(FileManager.default.fileExists(atPath: sdURL.appendingPathComponent(dir).path, isDirectory: &isDir) && isDir.boolValue, dir)
        }
        XCTAssertTrue(isUnlocked(sdURL))
    }

    func testFilesWrittenAfterCreationAreCiphertext() async throws {
        _ = try await setup.create(at: sdURL, passphrase: "pw")
        let gateway = SDFileGateway(registry: registry)
        let file = sdURL.appendingPathComponent("activity/probe.log")
        try gateway.writeFile(file, Data("secret".utf8))
        XCTAssertEqual(try Data(contentsOf: file).prefix(4), Data("NCE1".utf8))
    }

    func testCreatedSDUnlocksWithPassphraseAndRecoveryKey() async throws {
        let created = try await setup.create(at: sdURL, passphrase: "correct horse")
        registry.lock(root: sdURL)

        let byPass = await setup.unlock(root: sdURL, sdId: created.sdId, secret: .passphrase("correct horse"), remember: nil)
        guard case .unlocked = byPass else { return XCTFail("\(byPass)") }
        XCTAssertTrue(isUnlocked(sdURL))

        registry.lock(root: sdURL)
        let byRecovery = await setup.unlock(root: sdURL, sdId: created.sdId, secret: .recoveryKey(created.recoveryKey), remember: nil)
        guard case .unlocked = byRecovery else { return XCTFail("\(byRecovery)") }
    }

    /// SD_ID is what makes a folder attachable, so it is written last (temp file + rename) and leaves no temp behind
    func testSDIDIsWrittenLastViaRenameAndLeavesNoTempFile() async throws {
        let created = try await setup.create(at: sdURL, passphrase: "pw")
        let fm = FileManager.default
        func modified(_ rel: String) throws -> Date {
            try XCTUnwrap(fm.attributesOfItem(atPath: sdURL.appendingPathComponent(rel).path)[.modificationDate] as? Date)
        }
        let sdIdTime = try modified("SD_ID")
        for earlier in ["SD_VERSION", "keys/KEYINFO"] {
            XCTAssertLessThanOrEqual(try modified(earlier), sdIdTime, "\(earlier) must not be written after SD_ID")
        }
        let rootNames = try fm.contentsOfDirectory(atPath: sdURL.path)
        XCTAssertFalse(rootNames.contains { $0.contains(".tmp-") }, "no temp file left: \(rootNames)")
        XCTAssertEqual(try String(contentsOf: sdURL.appendingPathComponent("SD_ID"), encoding: .utf8), created.sdId)
    }

    func testCreateRefusesToOverwriteAnExistingSDID() async throws {
        try FileManager.default.createDirectory(at: sdURL, withIntermediateDirectories: true)
        let idFile = sdURL.appendingPathComponent("SD_ID")
        try "existing-id".write(to: idFile, atomically: true, encoding: .utf8)

        do {
            _ = try await setup.create(at: sdURL, passphrase: "pw")
            XCTFail("must not create over an existing storage directory")
        } catch {
            XCTAssertEqual(error as? SDCreateError, .alreadyExists)
        }
        XCTAssertEqual(try String(contentsOf: idFile, encoding: .utf8), "existing-id")
        XCTAssertFalse(FileManager.default.fileExists(atPath: sdURL.appendingPathComponent("keys").path))
    }

    func testCreateRefusesWhenKeysAlreadyExist() async throws {
        try FileManager.default.createDirectory(at: sdURL.appendingPathComponent("keys"), withIntermediateDirectories: true)
        do {
            _ = try await setup.create(at: sdURL, passphrase: "pw")
            XCTFail("must not mix new keys into an existing key directory")
        } catch {
            XCTAssertEqual(error as? SDCreateError, .alreadyExists)
        }
    }

    func testEmptyPassphraseCreatesNothing() async {
        do {
            _ = try await setup.create(at: sdURL, passphrase: "")
            XCTFail("an empty passphrase must be rejected")
        } catch {
            XCTAssertEqual(error as? SDCreateError, .emptyPassphrase)
        }
        XCTAssertFalse(FileManager.default.fileExists(atPath: sdURL.path))
    }

    // MARK: unlock / attach

    func testWrongSecretStaysLocked() async throws {
        let created = try await setup.create(at: sdURL, passphrase: "right")
        registry.lock(root: sdURL)
        let wrong = await setup.unlock(root: sdURL, sdId: created.sdId, secret: .passphrase("wrong"), remember: nil)
        XCTAssertEqual(wrong, .wrongSecret)
        XCTAssertTrue(registry.isLocked(sdURL))
    }

    func testKeysNotSyncedYetIsReportedAndStaysLocked() async throws {
        try FileManager.default.createDirectory(at: sdURL.appendingPathComponent("keys"), withIntermediateDirectories: true)
        registry.registerLocked(root: sdURL)
        let r = await setup.unlock(root: sdURL, sdId: "sd", secret: .passphrase("pw"), remember: nil)
        XCTAssertEqual(r, .notSynced(.noKeyInfo))
        XCTAssertTrue(registry.isLocked(sdURL))
    }

    func testUnlockCanRememberTheKeyOnThisDevice() async throws {
        let created = try await setup.create(at: sdURL, passphrase: "pw")
        registry.lock(root: sdURL)
        _ = await setup.unlock(root: sdURL, sdId: created.sdId, secret: .passphrase("pw"), remember: .passwordless)
        XCTAssertEqual(manager.mode(forSD: created.sdId), .passwordless)

        registry.lock(root: sdURL)
        let again = await manager.autoUnlock(sdId: created.sdId, root: sdURL)
        XCTAssertEqual(again, .unlocked)
    }

    func testUnlockWithoutRememberStoresNothing() async throws {
        let created = try await setup.create(at: sdURL, passphrase: "pw")
        registry.lock(root: sdURL)
        _ = await setup.unlock(root: sdURL, sdId: created.sdId, secret: .passphrase("pw"), remember: nil)
        XCTAssertNil(manager.mode(forSD: created.sdId))
    }

    func testWrongSecretDoesNotRemember() async throws {
        let created = try await setup.create(at: sdURL, passphrase: "pw")
        registry.lock(root: sdURL)
        _ = await setup.unlock(root: sdURL, sdId: created.sdId, secret: .passphrase("nope"), remember: .passwordless)
        XCTAssertNil(manager.mode(forSD: created.sdId))
    }

    // MARK: change passphrase

    func testChangePassphraseReplacesTheOldOne() async throws {
        let created = try await setup.create(at: sdURL, passphrase: "old pass")
        let r = await setup.changePassphrase(root: sdURL, current: "old pass", new: "new pass")
        XCTAssertEqual(r, .changed)

        registry.lock(root: sdURL)
        let old = await setup.unlock(root: sdURL, sdId: created.sdId, secret: .passphrase("old pass"), remember: nil)
        XCTAssertEqual(old, .wrongSecret)
        let new = await setup.unlock(root: sdURL, sdId: created.sdId, secret: .passphrase("new pass"), remember: nil)
        guard case .unlocked = new else { return XCTFail("\(new)") }
        let recovery = await setup.unlock(root: sdURL, sdId: created.sdId, secret: .recoveryKey(created.recoveryKey), remember: nil)
        guard case .unlocked = recovery else { return XCTFail("the recovery key must keep working: \(recovery)") }
    }

    func testChangePassphraseWithWrongCurrentChangesNothing() async throws {
        let created = try await setup.create(at: sdURL, passphrase: "old pass")
        let before = files(under: sdURL.appendingPathComponent("keys"))
        let r = await setup.changePassphrase(root: sdURL, current: "not it", new: "new pass")
        XCTAssertEqual(r, .wrongPassphrase)
        XCTAssertEqual(files(under: sdURL.appendingPathComponent("keys")), before)

        registry.lock(root: sdURL)
        let still = await setup.unlock(root: sdURL, sdId: created.sdId, secret: .passphrase("old pass"), remember: nil)
        guard case .unlocked = still else { return XCTFail("\(still)") }
    }

    func testChangePassphraseRejectsEmptyNewPassphrase() async throws {
        _ = try await setup.create(at: sdURL, passphrase: "old pass")
        let r = await setup.changePassphrase(root: sdURL, current: "old pass", new: "")
        XCTAssertEqual(r, .failed)
    }

    func testRecoveryKeyIsNotAcceptedAsTheCurrentPassphrase() async throws {
        // The recovery key unlocks but cannot be used as the "current passphrase"
        let created = try await setup.create(at: sdURL, passphrase: "old pass")
        let r = await setup.changePassphrase(root: sdURL, current: created.recoveryKey, new: "new pass")
        XCTAssertEqual(r, .wrongPassphrase)
    }
}
