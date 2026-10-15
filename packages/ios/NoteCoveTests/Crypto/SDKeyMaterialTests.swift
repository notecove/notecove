import XCTest
@testable import NoteCove

final class SDKeyMaterialTests: XCTestCase {
    private var dirs: [URL] = []

    override func tearDown() {
        for d in dirs { try? FileManager.default.removeItem(at: d) }
        dirs = []
        super.tearDown()
    }

    private func keySetCopy() throws -> URL {
        let d = try EncryptedFixtures.copyKeySet()
        dirs.append(d)
        return d
    }

    private func emptySd() throws -> URL {
        let d = FileManager.default.temporaryDirectory.appendingPathComponent("sd-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        dirs.append(d)
        return d
    }

    private let cheap = SDArgon2Params(memoryKiB: 1024, iterations: 1, parallelism: 1)

    // MARK: Unlocking key sets written by TypeScript

    func testUnlocksDesktopMadeKeySetWithPassphrase() async throws {
        let m = try EncryptedFixtures.manifest()
        let keys = SDKeyMaterial(sdURL: try keySetCopy())
        let result = await keys.unlock(.passphrase(m.passphrase))
        guard case let .unlocked(contentKey, keyId, _) = result else { return XCTFail("\(result)") }
        XCTAssertEqual(contentKey.hex, m.contentKey)
        XCTAssertEqual(keyId, m.keyId)
    }

    func testUnlocksDesktopMadeKeySetWithRecoveryKey() async throws {
        let m = try EncryptedFixtures.manifest()
        let keys = SDKeyMaterial(sdURL: try keySetCopy())
        // Recovery keys are typed by hand: case, dashes and look-alike characters are forgiven
        let sloppy = m.recoveryKey.lowercased().replacingOccurrences(of: "-", with: " ")
        let result = await keys.unlock(.recoveryKey(sloppy))
        guard case let .unlocked(contentKey, _, _) = result else { return XCTFail("\(result)") }
        XCTAssertEqual(contentKey.hex, m.contentKey)
    }

    func testWrongSecretsAreReportedNotThrown() async throws {
        let keys = SDKeyMaterial(sdURL: try keySetCopy())
        let wrongPass = await keys.unlock(.passphrase("nope"))
        XCTAssertEqual(wrongPass, .wrongSecret)
        let wrongRecovery = await keys.unlock(.recoveryKey("AAAA-BBBB"))
        XCTAssertEqual(wrongRecovery, .wrongSecret)
        let junk = await keys.unlock(.recoveryKey("not a recovery key!"))
        XCTAssertEqual(junk, .wrongSecret)
    }

    func testKeysNotYetSyncedAreRetryableStates() async throws {
        let m = try EncryptedFixtures.manifest()
        let sd = try emptySd()
        let none = await SDKeyMaterial(sdURL: sd).unlock(.passphrase(m.passphrase))
        XCTAssertEqual(none, .notSynced(.noKeyInfo))

        // KEYINFO arrived but no slot yet
        let withInfoOnly = try emptySd()
        let keysDir = withInfoOnly.appendingPathComponent("keys")
        try FileManager.default.createDirectory(at: keysDir, withIntermediateDirectories: true)
        try FileManager.default.copyItem(
            at: EncryptedFixtures.root().appendingPathComponent("key-set/keys/KEYINFO"),
            to: keysDir.appendingPathComponent("KEYINFO"))
        let noSlots = await SDKeyMaterial(sdURL: withInfoOnly).unlock(.passphrase(m.passphrase))
        XCTAssertEqual(noSlots, .notSynced(.noSlots))
    }

    func testPartiallySyncedSlotFileIsSkippedNotFatal() async throws {
        let m = try EncryptedFixtures.manifest()
        let sd = try keySetCopy()
        let keysDir = sd.appendingPathComponent("keys")
        try Data("{\"version\":1,\"kind\":\"passphr".utf8)
            .write(to: keysDir.appendingPathComponent("\(Base32IdGenerator.generate()).slot"))
        let result = await SDKeyMaterial(sdURL: sd).unlock(.passphrase(m.passphrase))
        guard case .unlocked = result else { return XCTFail("\(result)") }
    }

    func testListsSlots() async throws {
        let keys = SDKeyMaterial(sdURL: try keySetCopy())
        let slots = keys.listSlots()
        XCTAssertEqual(Set(slots.map(\.kind)), [.passphrase, .recovery])
        XCTAssertEqual(slots.count, 2)
        XCTAssertEqual(keys.readKeyId(), try EncryptedFixtures.manifest().keyId)
    }

    func testRefusesSlotWithOutOfBoundsKdfParameters() async throws {
        let m = try EncryptedFixtures.manifest()
        let sd = try keySetCopy()
        let keysDir = sd.appendingPathComponent("keys")
        for name in try FileManager.default.contentsOfDirectory(atPath: keysDir.path) where name.hasSuffix(".slot") {
            let url = keysDir.appendingPathComponent(name)
            var json = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
            guard json["kind"] as? String == "passphrase" else { continue }
            var kdf = try XCTUnwrap(json["kdf"] as? [String: Any])
            kdf["memoryKiB"] = 4 * 1024 * 1024 // above the 1 GiB cap: a hostile slot must not burn memory
            json["kdf"] = kdf
            try JSONSerialization.data(withJSONObject: json).write(to: url)
        }
        let keys = SDKeyMaterial(sdURL: sd)
        XCTAssertEqual(keys.listSlots().map(\.kind), [.recovery])
        let result = await keys.unlock(.passphrase(m.passphrase))
        XCTAssertEqual(result, .wrongSecret)
    }

    func testSlotWithNonAsciiHexIsSkippedNotACrash() async throws {
        let m = try EncryptedFixtures.manifest()
        let sd = try keySetCopy()
        let keysDir = sd.appendingPathComponent("keys")
        // Fullwidth digits satisfy Character.isHexDigit but are not valid hex
        let evil = "{\"version\":1,\"kind\":\"recovery\",\"keyId\":\"\(m.keyId)\",\"createdAt\":1,"
            + "\"kdf\":{\"name\":\"hkdf-sha256\",\"salt\":\"０００１\"},"
            + "\"nonce\":\"\(String(repeating: "０", count: 24))\",\"wrapped\":\"００\"}"
        try Data(evil.utf8).write(to: keysDir.appendingPathComponent("\(Base32IdGenerator.generate()).slot"))
        let keys = SDKeyMaterial(sdURL: sd)
        XCTAssertEqual(keys.listSlots().count, 2)
        let result = await keys.unlock(.recoveryKey(m.recoveryKey))
        guard case .unlocked = result else { return XCTFail("\(result)") }
    }

    // MARK: Creating and changing

    func testCreateThenUnlockWithBothSecrets() async throws {
        let sd = try emptySd()
        let keys = SDKeyMaterial(sdURL: sd, argon2: cheap)
        let created = try await keys.create(passphrase: "correct horse")
        XCTAssertEqual(created.contentKey.count, 32)
        XCTAssertTrue(Base32IdGenerator.isValidBase32Id(created.keyId))
        XCTAssertEqual(keys.readKeyId(), created.keyId)
        XCTAssertEqual(keys.listSlots().count, 2)

        let byPass = await keys.unlock(.passphrase("correct horse"))
        guard case let .unlocked(k1, _, _) = byPass else { return XCTFail("\(byPass)") }
        XCTAssertEqual(k1, created.contentKey)
        let byRecovery = await keys.unlock(.recoveryKey(created.recoveryKey))
        guard case let .unlocked(k2, _, _) = byRecovery else { return XCTFail("\(byRecovery)") }
        XCTAssertEqual(k2, created.contentKey)

        // Recovery key format: groups of 4, uppercase base32 (32 bytes = 52 chars, last group short)
        XCTAssertTrue(created.recoveryKey.components(separatedBy: "-").dropLast().allSatisfy { $0.count == 4 })
        XCTAssertEqual(created.recoveryKey, created.recoveryKey.uppercased())
    }

    func testCreateRefusesAnAlreadyInitialisedSd() async throws {
        let keys = SDKeyMaterial(sdURL: try keySetCopy(), argon2: cheap)
        do {
            _ = try await keys.create(passphrase: "x")
            XCTFail("expected alreadyInitialised")
        } catch {
            XCTAssertEqual(error as? SDKeyError, .alreadyInitialised)
        }
    }

    func testPassphraseIsUnicodeNormalised() async throws {
        let keys = SDKeyMaterial(sdURL: try emptySd(), argon2: cheap)
        _ = try await keys.create(passphrase: "caf\u{e9}") // precomposed é
        let result = await keys.unlock(.passphrase("cafe\u{301}")) // e + combining acute
        guard case .unlocked = result else { return XCTFail("\(result)") }
    }

    func testChangePassphraseWritesNewSlotFirstThenDeletesOnlyTheOldOne() async throws {
        let sd = try emptySd()
        let keys = SDKeyMaterial(sdURL: sd, argon2: cheap)
        let created = try await keys.create(passphrase: "old pass")
        guard case let .unlocked(contentKey, _, oldSlot) = await keys.unlock(.passphrase("old pass")) else {
            return XCTFail("unlock")
        }
        let before = Set(keys.listSlots().map(\.slotId))

        let newSlot = try await keys.changePassphrase(oldSlotId: oldSlot, contentKey: contentKey, newPassphrase: "new pass")

        let after = keys.listSlots()
        XCTAssertFalse(after.contains { $0.slotId == oldSlot })
        XCTAssertTrue(after.contains { $0.slotId == newSlot && $0.kind == .passphrase })
        XCTAssertTrue(before.subtracting([oldSlot]).isSubset(of: Set(after.map(\.slotId))), "recovery slot untouched")
        let oldFails = await keys.unlock(.passphrase("old pass"))
        XCTAssertEqual(oldFails, .wrongSecret)
        let newWorks = await keys.unlock(.passphrase("new pass"))
        guard case let .unlocked(k, _, _) = newWorks else { return XCTFail("\(newWorks)") }
        XCTAssertEqual(k, created.contentKey)
        let recovery = await keys.unlock(.recoveryKey(created.recoveryKey))
        guard case .unlocked = recovery else { return XCTFail("\(recovery)") }
    }

    func testChangePassphraseNeverReplacesTheRecoverySlot() async throws {
        let keys = SDKeyMaterial(sdURL: try emptySd(), argon2: cheap)
        let created = try await keys.create(passphrase: "p")
        let recoverySlot = try XCTUnwrap(keys.listSlots().first { $0.kind == .recovery })
        do {
            _ = try await keys.changePassphrase(oldSlotId: recoverySlot.slotId, contentKey: created.contentKey, newPassphrase: "q")
            XCTFail("expected recoverySlotProtected")
        } catch {
            XCTAssertEqual(error as? SDKeyError, .recoverySlotProtected)
        }
    }

    func testChangePassphraseRejectsABadContentKey() async throws {
        let keys = SDKeyMaterial(sdURL: try emptySd(), argon2: cheap)
        _ = try await keys.create(passphrase: "p")
        let slot = try XCTUnwrap(keys.listSlots().first { $0.kind == .passphrase })
        do {
            _ = try await keys.changePassphrase(oldSlotId: slot.slotId, contentKey: Data(count: 5), newPassphrase: "q")
            XCTFail("expected invalidContentKey")
        } catch {
            XCTAssertEqual(error as? SDKeyError, .invalidContentKey)
        }
    }

    func testChangePassphraseNeedsAnInitialisedSd() async throws {
        let keys = SDKeyMaterial(sdURL: try emptySd(), argon2: cheap)
        do {
            _ = try await keys.changePassphrase(oldSlotId: Base32IdGenerator.generate(), contentKey: Data(count: 32), newPassphrase: "q")
            XCTFail("expected notInitialised")
        } catch {
            XCTAssertEqual(error as? SDKeyError, .notInitialised)
        }
    }

    func testConcurrentChangesLeaveTwoPassphraseSlotsNeverZero() async throws {
        let keys = SDKeyMaterial(sdURL: try emptySd(), argon2: cheap)
        let created = try await keys.create(passphrase: "start")
        let first = try XCTUnwrap(keys.listSlots().first { $0.kind == .passphrase })
        // Two devices both replace the same slot; the second finds it already gone, which is fine
        _ = try await keys.changePassphrase(oldSlotId: first.slotId, contentKey: created.contentKey, newPassphrase: "A")
        _ = try await keys.changePassphrase(oldSlotId: first.slotId, contentKey: created.contentKey, newPassphrase: "B")
        let passphraseSlots = keys.listSlots().filter { $0.kind == .passphrase }
        XCTAssertEqual(passphraseSlots.count, 2)
        for secret in ["A", "B"] {
            let r = await keys.unlock(.passphrase(secret))
            guard case .unlocked = r else { return XCTFail("\(secret): \(r)") }
        }
    }

    // MARK: Interop in the other direction

    /// A key set written by Swift must be readable by the TypeScript SdKeyMaterial. This only checks
    /// the on-disk JSON has the fields its parser requires; the real round trip (desktop opening a
    /// Swift-created SD) is the cross-platform e2e in Phase 7.
    func testWrittenSlotJsonHasTheFieldsTheTypeScriptParserRequires() async throws {
        let sd = try emptySd()
        let keys = SDKeyMaterial(sdURL: sd, argon2: cheap)
        let created = try await keys.create(passphrase: "p")
        let keysDir = sd.appendingPathComponent("keys")

        let info = try XCTUnwrap(JSONSerialization.jsonObject(
            with: Data(contentsOf: keysDir.appendingPathComponent("KEYINFO"))) as? [String: Any])
        XCTAssertEqual(info["version"] as? Int, 1)
        XCTAssertEqual(info["keyId"] as? String, created.keyId)
        XCTAssertEqual(info["kdf"] as? String, "argon2id")
        XCTAssertEqual(info["wrap"] as? String, "aes-256-gcm")
        XCTAssertNotNil(info["createdAt"] as? Int)

        for slot in keys.listSlots() {
            let json = try XCTUnwrap(JSONSerialization.jsonObject(
                with: Data(contentsOf: keysDir.appendingPathComponent("\(slot.slotId).slot"))) as? [String: Any])
            XCTAssertEqual(json["version"] as? Int, 1)
            XCTAssertEqual(json["keyId"] as? String, created.keyId)
            XCTAssertEqual((json["nonce"] as? String)?.count, 24)
            XCTAssertEqual((json["wrapped"] as? String)?.count, 96) // 32-byte key + 16-byte tag, hex
            let kdf = try XCTUnwrap(json["kdf"] as? [String: Any])
            XCTAssertEqual((kdf["salt"] as? String)?.count, 32)
            XCTAssertEqual(kdf["name"] as? String, slot.kind == .passphrase ? "argon2id" : "hkdf-sha256")
        }
    }
}
