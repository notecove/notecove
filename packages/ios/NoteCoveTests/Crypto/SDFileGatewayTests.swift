import XCTest
@testable import NoteCove

final class SDFileGatewayTests: XCTestCase {
    private var dirs: [URL] = []
    private var registry: SDKeyRegistry!
    private var gateway: SDFileGateway!

    override func setUp() {
        super.setUp()
        registry = SDKeyRegistry()
        gateway = SDFileGateway(registry: registry)
    }

    override func tearDown() {
        for d in dirs { try? FileManager.default.removeItem(at: d) }
        dirs = []
        super.tearDown()
    }

    // MARK: helpers

    private func newSD(unlocked: Bool = true) throws -> (root: URL, keyId: Data, contentKey: Data) {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("sd-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        dirs.append(root)
        let keyId = SDCrypto.randomBytes(16)
        let key = SDCrypto.randomBytes(32)
        if unlocked { registry.registerUnlocked(root: root, keyId: keyId, contentKey: key) }
        else { registry.registerLocked(root: root) }
        return (root, keyId, key)
    }

    private func bytes(_ s: String) -> Data { Data(s.utf8) }

    private func unlockFixture(_ kind: EncryptedSDFixtures.Kind) async throws -> URL {
        let manifest = try EncryptedSDFixtures.manifest()
        let root = try EncryptedSDFixtures.copy(kind)
        dirs.append(root)
        let result = await SDKeyMaterial(sdURL: root).unlock(.passphrase(manifest.passphrase))
        guard case let .unlocked(key, keyId, _) = result, let keyIdBytes = SDKeyMaterial.keyIdToBytes(keyId) else {
            XCTFail("unlock failed: \(result)"); throw CancellationError()
        }
        registry.registerUnlocked(root: root, keyId: keyIdBytes, contentKey: key)
        return root
    }

    /// Frame plaintext lengths and nonces of a raw NCE1 file
    private func rawFrames(_ url: URL) throws -> [(length: Int, nonce: Data)] {
        let raw = try Data(contentsOf: url)
        let scan = try NCE1.scanFrames(raw)
        return scan.frames.map {
            ($0.plaintextLength, raw.subdata(in: $0.physicalOffset + 4..<$0.physicalOffset + 16))
        }
    }

    // MARK: fixtures made by TypeScript

    func testReadsEveryFileOfTheDesktopMadeFixture() async throws {
        let root = try await unlockFixture(.desktopMade)
        try assertMatchesManifest(root, .desktopMade)
    }

    func testReadsEveryFileOfTheAdminMadeFixture() async throws {
        let root = try await unlockFixture(.adminMade)
        try assertMatchesManifest(root, .adminMade)
    }

    private func assertMatchesManifest(_ root: URL, _ kind: EncryptedSDFixtures.Kind) throws {
        let manifest = try EncryptedSDFixtures.manifest()
        let made = EncryptedSDFixtures.made(kind, manifest)
        XCTAssertFalse(made.files.isEmpty)
        for (relative, expected) in made.files {
            let url = root.appendingPathComponent(relative)
            let data = try gateway.readFile(url)
            XCTAssertEqual(EncryptedSDFixtures.sha256Hex(data), expected.sha256, relative)
            XCTAssertEqual(try gateway.stat(url).size, expected.logicalSize, relative)
            XCTAssertEqual(data.count, expected.logicalSize, relative)
        }
        // The note log holds exactly the records the generator wrote, readable at logical offsets
        let media = root.appendingPathComponent("media/\(manifest.mediaId).png")
        let range = try gateway.readRange(media, start: 70_000, end: 70_010)
        XCTAssertEqual(range.totalSize, manifest.mediaSize)
        XCTAssertEqual(range.data.count, 10)
    }

    // MARK: round trips at logical offsets

    func testAppendThenReadWorksAtLogicalOffsetsAndSizes() throws {
        let sd = try newSD()
        let log = sd.root.appendingPathComponent("activity/a.log")
        try gateway.createDirectory(log.deletingLastPathComponent())
        try gateway.appendFile(log, bytes("abc"))
        try gateway.appendFile(log, bytes("defg"))

        XCTAssertEqual(try gateway.stat(log).size, 7)
        XCTAssertEqual(try gateway.readFile(log), bytes("abcdefg"))
        let range = try gateway.readRange(log, start: 2, end: 5)
        XCTAssertEqual(range.data, bytes("cde"))
        XCTAssertEqual(range.totalSize, 7)

        // On disk it is ciphertext, bigger than the logical size, and never contains the plaintext
        let raw = try Data(contentsOf: log)
        XCTAssertEqual(raw.prefix(4), Data("NCE1".utf8))
        XCTAssertGreaterThan(raw.count, 7)
        XCTAssertNil(raw.range(of: bytes("abcdefg")))
        XCTAssertNil(raw.range(of: bytes("abc")))
    }

    /// `/var` and `/tmp` are symlinks to `/private/...`; `contentsOfDirectory` hands back the resolved form.
    /// A file reached that way must still land in the encrypted SD, never in plaintext beside its keys.
    func testAPathThroughTheVarSymlinkStillResolvesToTheEncryptedSD() throws {
        let name = "sd-symlink-\(UUID().uuidString)"
        let viaSymlink = URL(fileURLWithPath: "/tmp/\(name)")
        let resolved = URL(fileURLWithPath: "/private/tmp/\(name)")
        try FileManager.default.createDirectory(at: viaSymlink, withIntermediateDirectories: true)
        dirs.append(viaSymlink)
        registry.registerUnlocked(root: viaSymlink, keyId: SDCrypto.randomBytes(16), contentKey: SDCrypto.randomBytes(32))

        let file = resolved.appendingPathComponent("folders/logs/a.crdtlog.zst")
        try gateway.createDirectory(file.deletingLastPathComponent())
        try gateway.writeFile(file, bytes("secret text"))

        XCTAssertNil(try Data(contentsOf: file).range(of: bytes("secret text")), "ciphertext on disk")
        XCTAssertEqual(try gateway.readFile(viaSymlink.appendingPathComponent("folders/logs/a.crdtlog.zst")), bytes("secret text"))
    }

    func testWriteFileReplacesContentAndReadsBack() throws {
        let sd = try newSD()
        let file = sd.root.appendingPathComponent("notes/x.bin")
        try gateway.createDirectory(file.deletingLastPathComponent())
        try gateway.writeFile(file, bytes("one"))
        try gateway.writeFile(file, bytes("two!"))
        XCTAssertEqual(try gateway.readFile(file), bytes("two!"))
        XCTAssertEqual(try gateway.stat(file).size, 4)
    }

    func testPlaintextSDsPassThroughUntouched() throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("plain-\(UUID().uuidString)")
        dirs.append(dir)
        try gateway.createDirectory(dir)
        let file = dir.appendingPathComponent("a.txt")
        try gateway.writeFile(file, bytes("hello"))
        try gateway.appendFile(file, bytes(" world"))
        XCTAssertEqual(try Data(contentsOf: file), bytes("hello world"))
        XCTAssertEqual(try gateway.readFile(file), bytes("hello world"))
        XCTAssertEqual(try gateway.stat(file).size, 11)
    }

    func testAllowlistedFilesStayPlaintext() throws {
        let sd = try newSD()
        for name in ["SD_ID", "SD_VERSION", "MIGRATED_TO", "keys/KEYINFO", "keys/abc.slot"] {
            let url = sd.root.appendingPathComponent(name)
            try gateway.createDirectory(url.deletingLastPathComponent())
            try gateway.writeFile(url, bytes("plain-\(name)"))
            XCTAssertEqual(try Data(contentsOf: url), bytes("plain-\(name)"), name)
        }
    }

    // MARK: refusals

    func testLockedSDThrowsInsteadOfReturningCiphertext() throws {
        let sd = try newSD()
        let file = sd.root.appendingPathComponent("logs/a.log")
        try gateway.createDirectory(file.deletingLastPathComponent())
        try gateway.appendFile(file, bytes("secret"))

        registry.lock(root: sd.root)
        XCTAssertThrowsError(try gateway.readFile(file)) { XCTAssertEqual($0 as? SDGatewayError, .locked(root: sd.root.path)) }
        XCTAssertThrowsError(try gateway.stat(file))
        XCTAssertThrowsError(try gateway.readRange(file, start: 0, end: 3))
        XCTAssertThrowsError(try gateway.appendFile(file, bytes("more")))
        XCTAssertThrowsError(try gateway.writeFile(file, bytes("more")))

        // Allowlisted files remain readable while locked (key sync, SD identity)
        let id = sd.root.appendingPathComponent("SD_ID")
        try Data("id".utf8).write(to: id)
        XCTAssertEqual(try gateway.readFile(id), bytes("id"))

        registry.registerUnlocked(root: sd.root, keyId: sd.keyId, contentKey: sd.contentKey)
        XCTAssertEqual(try gateway.readFile(file), bytes("secret"))
    }

    func testPlaintextFileInsideAnEncryptedSDIsRefused() throws {
        let sd = try newSD()
        let file = sd.root.appendingPathComponent("notes/stray.txt")
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try bytes("I am not encrypted").write(to: file)

        XCTAssertThrowsError(try gateway.readFile(file)) {
            XCTAssertEqual($0 as? SDGatewayError, .plaintextInEncryptedSD(path: file.path))
        }
        // An append must not turn it into a file with a plaintext prefix
        XCTAssertThrowsError(try gateway.appendFile(file, bytes("x")))
        XCTAssertEqual(try Data(contentsOf: file), bytes("I am not encrypted"))
    }

    func testFileFromADifferentKeyIsRefused() throws {
        let sd = try newSD()
        let file = sd.root.appendingPathComponent("a.log")
        try gateway.appendFile(file, bytes("x"))
        registry.registerUnlocked(root: sd.root, keyId: SDCrypto.randomBytes(16), contentKey: SDCrypto.randomBytes(32))
        XCTAssertThrowsError(try gateway.readFile(file)) {
            XCTAssertEqual($0 as? SDGatewayError, .keyMismatch(path: file.path))
        }
    }

    func testFrozenSDRefusesWritesButStillReads() throws {
        let sd = try newSD()
        let file = sd.root.appendingPathComponent("a.log")
        try gateway.appendFile(file, bytes("kept"))
        registry.freeze(root: sd.root)
        XCTAssertThrowsError(try gateway.appendFile(file, bytes("no"))) { XCTAssertEqual($0 as? SDGatewayError, .frozen(path: file.path)) }
        XCTAssertThrowsError(try gateway.writeFile(file, bytes("no")))
        XCTAssertThrowsError(try gateway.deleteFile(file))
        XCTAssertEqual(try gateway.readFile(file), bytes("kept"))
        // The MIGRATED_TO marker itself may still be written
        XCTAssertNoThrow(try gateway.writeFile(sd.root.appendingPathComponent("MIGRATED_TO"), bytes("{}")))
    }

    func testDirectoriesStayVisibleWhileLocked() throws {
        let sd = try newSD()
        let dir = sd.root.appendingPathComponent("logs")
        try gateway.createDirectory(dir)
        registry.lock(root: sd.root)
        XCTAssertTrue(gateway.fileExists(dir))
        XCTAssertTrue(try gateway.stat(dir).isDirectory)
        XCTAssertTrue(try gateway.stat(sd.root).isDirectory)
        XCTAssertEqual(try gateway.listDirectory(sd.root), ["logs"])
    }

    func testOnlyAYjsonFileExtensionIsLegacy() throws {
        let sd = try newSD()
        let file = sd.root.appendingPathComponent("notes.yjson.d/a.bin")
        try gateway.createDirectory(file.deletingLastPathComponent())
        try gateway.writeFile(file, bytes("fine"))
        XCTAssertEqual(try gateway.readFile(file), bytes("fine"))
    }

    func testRangedReadFallsBackToTheFullReadWhenTheTailFrameIsDamaged() throws {
        let sd = try newSD()
        let file = sd.root.appendingPathComponent("media/m.bin")
        try gateway.createDirectory(file.deletingLastPathComponent())
        let payload = Data((0..<(NCE1.blobFrameBytes * 2 + 500)).map { UInt8(truncatingIfNeeded: $0 &* 5) })
        try gateway.writeFile(file, payload)
        var raw = try Data(contentsOf: file)
        raw[raw.count - 3] ^= 0xff // tag of the final frame
        try raw.write(to: file)

        let fresh = SDFileGateway(registry: registry)
        // Same answer the whole-file read gives: the damaged final frame is dropped as a torn tail
        let whole = try fresh.readFile(file)
        XCTAssertEqual(whole.count, NCE1.blobFrameBytes * 2)
        let start = NCE1.blobFrameBytes * 2 + 10
        let range = try SDFileGateway(registry: registry).readRange(file, start: start, end: start + 20)
        XCTAssertEqual(range.data, Data())
        XCTAssertEqual(range.totalSize, whole.count)
    }

    func testLegacyYjsonIsRefusedInAnEncryptedSD() throws {
        let sd = try newSD()
        XCTAssertThrowsError(try gateway.writeFile(sd.root.appendingPathComponent("n/1.yjson"), bytes("x")))
    }

    func testRenameAcrossSDsIsRefused() throws {
        let a = try newSD(), b = try newSD()
        let src = a.root.appendingPathComponent("f"), dst = b.root.appendingPathComponent("f")
        try gateway.writeFile(src, bytes("x"))
        XCTAssertThrowsError(try gateway.rename(src, to: dst))
        let inside = a.root.appendingPathComponent("g")
        try gateway.rename(src, to: inside)
        XCTAssertEqual(try gateway.readFile(inside), bytes("x"))
    }

    // MARK: cloud-sync edge cases

    func testTruncatedFinalFrameIsDroppedAndTheNextAppendCutsItBack() throws {
        let sd = try newSD()
        let file = sd.root.appendingPathComponent("a.log")
        try gateway.appendFile(file, bytes("one"))
        try gateway.appendFile(file, bytes("two"))
        let raw = try Data(contentsOf: file)
        try raw.dropLast(5).write(to: file) // a partially synced final frame

        XCTAssertEqual(try gateway.readFile(file), bytes("one"))
        XCTAssertEqual(try gateway.stat(file).size, 3)

        try gateway.appendFile(file, bytes("three"))
        XCTAssertEqual(try gateway.readFile(file), bytes("onethree"))
        let scan = try NCE1.scanFrames(try Data(contentsOf: file))
        XCTAssertFalse(scan.torn, "append must land on a frame boundary")
    }

    func testGarbageFinalFrameIsTolerated() throws {
        let sd = try newSD()
        let file = sd.root.appendingPathComponent("a.log")
        try gateway.appendFile(file, bytes("one"))
        try gateway.appendFile(file, bytes("two"))
        var raw = try Data(contentsOf: file)
        raw[raw.count - 1] ^= 0xff // complete frame, bad tag
        try raw.write(to: file)

        XCTAssertEqual(try gateway.readFile(file), bytes("one"))
        try gateway.appendFile(file, bytes("three"))
        XCTAssertEqual(try gateway.readFile(file), bytes("onethree"))
    }

    func testGarbageInTheOnlyFrameReadsAsEmpty() throws {
        // The registry key was verified when the SD was unlocked and the header's key id matches,
        // so a bad final frame is a torn write even when it is the only frame.
        let sd = try newSD()
        let file = sd.root.appendingPathComponent("a.log")
        try gateway.appendFile(file, bytes("one"))
        var raw = try Data(contentsOf: file)
        raw[raw.count - 1] ^= 0xff
        try raw.write(to: file)
        XCTAssertEqual(try gateway.readFile(file), Data())
    }

    func testCorruptionBeforeTheFinalFrameIsAnError() throws {
        let sd = try newSD()
        let file = sd.root.appendingPathComponent("a.log")
        try gateway.appendFile(file, bytes("one"))
        try gateway.appendFile(file, bytes("two"))
        var raw = try Data(contentsOf: file)
        raw[NCE1.headerBytes + 4 + 12] ^= 0xff // first frame ciphertext
        try raw.write(to: file)
        XCTAssertThrowsError(try gateway.readFile(file))
    }

    func testTruncatedHeaderReadsAsEmptyAndTheNextAppendStartsFresh() throws {
        let sd = try newSD()
        let file = sd.root.appendingPathComponent("a.log")
        try gateway.appendFile(file, bytes("one"))
        try Data(try Data(contentsOf: file).prefix(20)).write(to: file)

        XCTAssertEqual(try gateway.readFile(file), Data())
        XCTAssertEqual(try gateway.stat(file).size, 0)
        try gateway.appendFile(file, bytes("fresh"))
        XCTAssertEqual(try gateway.readFile(file), bytes("fresh"))
    }

    func testEmptyFileReadsAsEmpty() throws {
        let sd = try newSD()
        let file = sd.root.appendingPathComponent("a.log")
        try Data().write(to: file)
        XCTAssertEqual(try gateway.readFile(file), Data())
        try gateway.appendFile(file, bytes("x"))
        XCTAssertEqual(try gateway.readFile(file), bytes("x"))
    }

    func testCloudPlaceholderThrowsNotDownloaded() throws {
        let sd = try newSD()
        let file = sd.root.appendingPathComponent("notes/a.log")
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data().write(to: file.deletingLastPathComponent().appendingPathComponent(".a.log.icloud"))
        XCTAssertThrowsError(try gateway.readFile(file)) {
            XCTAssertEqual($0 as? SDGatewayError, .notDownloaded(path: file.path))
        }
        XCTAssertThrowsError(try gateway.stat(file))
    }

    // MARK: format policy parity

    func testSealingTheSamePlaintextTwiceGivesDifferentBytes() throws {
        let sd = try newSD()
        let a = sd.root.appendingPathComponent("a"), b = sd.root.appendingPathComponent("b")
        try gateway.writeFile(a, bytes("same plaintext"))
        try gateway.writeFile(b, bytes("same plaintext"))
        let ra = try Data(contentsOf: a), rb = try Data(contentsOf: b)
        XCTAssertNotEqual(ra, rb)
        XCTAssertNotEqual(ra.subdata(in: 21..<53), rb.subdata(in: 21..<53), "fresh salt per file")
    }

    func testEveryAppendUsesAFreshNonceAndOneFrame() throws {
        let sd = try newSD()
        let log = sd.root.appendingPathComponent("a.log")
        for i in 0..<50 { try gateway.appendFile(log, bytes("record \(i)\n")) }
        let frames = try rawFrames(log)
        XCTAssertEqual(frames.count, 50, "one frame per append")
        XCTAssertEqual(Set(frames.map(\.nonce)).count, 50, "no nonce reuse")
    }

    func testWholeFileWritesUseSixtyFourKiBFrames() throws {
        let sd = try newSD()
        let file = sd.root.appendingPathComponent("media/m.bin")
        try gateway.createDirectory(file.deletingLastPathComponent())
        let payload = Data((0..<(NCE1.blobFrameBytes * 2 + 1234)).map { UInt8(truncatingIfNeeded: $0 &* 31) })
        try gateway.writeFile(file, payload)
        XCTAssertEqual(try rawFrames(file).map(\.length), [NCE1.blobFrameBytes, NCE1.blobFrameBytes, 1234])
        XCTAssertEqual(try gateway.readFile(file), payload)
    }

    func testRangedReadOfAMultiFrameFileDecryptsOnlyTheFramesItNeeds() throws {
        let sd = try newSD()
        let file = sd.root.appendingPathComponent("media/m.bin")
        try gateway.createDirectory(file.deletingLastPathComponent())
        let payload = Data((0..<(NCE1.blobFrameBytes * 3)).map { UInt8(truncatingIfNeeded: $0 &* 7) })
        try gateway.writeFile(file, payload)

        // Corrupt frame 0; a ranged read inside frame 2 must still succeed, a full read must not
        var raw = try Data(contentsOf: file)
        raw[NCE1.headerBytes + 4 + 12 + 5] ^= 0xff
        try raw.write(to: file)
        let fresh = SDFileGateway(registry: registry) // no cache

        let start = NCE1.blobFrameBytes * 2 + 100
        let range = try fresh.readRange(file, start: start, end: start + 50)
        XCTAssertEqual(range.data, payload.subdata(in: start..<start + 50))
        XCTAssertEqual(range.totalSize, payload.count)
        XCTAssertThrowsError(try fresh.readFile(file))
    }

    func testRangeSpanningTwoFramesIsStitched() throws {
        let sd = try newSD()
        let file = sd.root.appendingPathComponent("m.bin")
        let payload = Data((0..<(NCE1.blobFrameBytes + 500)).map { UInt8(truncatingIfNeeded: $0 &* 13) })
        try gateway.writeFile(file, payload)
        let start = NCE1.blobFrameBytes - 20
        XCTAssertEqual(try gateway.readRange(file, start: start, end: start + 100).data, payload.subdata(in: start..<start + 100))
        XCTAssertEqual(try gateway.readRange(file, start: payload.count + 10, end: payload.count + 20).data, Data())
    }

    func testLockingDropsDecryptedCachesAndRelockedReadsFail() throws {
        let sd = try newSD()
        let file = sd.root.appendingPathComponent("a.log")
        try gateway.appendFile(file, bytes("cached"))
        XCTAssertEqual(try gateway.readFile(file), bytes("cached"))
        registry.lock(root: sd.root)
        XCTAssertThrowsError(try gateway.readFile(file), "a cached plaintext copy must not outlive the lock")
    }

    func testConcurrentAppendsAllLand() throws {
        let sd = try newSD()
        let file = sd.root.appendingPathComponent("a.log")
        DispatchQueue.concurrentPerform(iterations: 40) { i in
            try? gateway.appendFile(file, bytes("[\(i)]"))
        }
        let text = String(decoding: try gateway.readFile(file), as: UTF8.self)
        for i in 0..<40 { XCTAssertTrue(text.contains("[\(i)]"), "missing \(i)") }
        XCTAssertFalse(try NCE1.scanFrames(try Data(contentsOf: file)).torn)
    }
    /// Performance check (Phase 7): a few hundred note-sized files and a long log of small appends
    /// through the gateway, encrypted against plain. Encryption must stay a small constant factor.
    func testEncryptedFileIOStaysWithinAConstantFactorOfPlain() throws {
        let enc = try newSD()
        let plainRoot = FileManager.default.temporaryDirectory.appendingPathComponent("sd-plain-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: plainRoot, withIntermediateDirectories: true)
        dirs.append(plainRoot)
        let payload = Data((0..<20_000).map { UInt8($0 % 251) })

        func run(_ root: URL) throws -> TimeInterval {
            let start = Date()
            for i in 0..<300 {
                let f = root.appendingPathComponent("n\(i).crdtlog")
                try gateway.writeFile(f, payload)
                XCTAssertEqual(try gateway.readFile(f).count, payload.count)
            }
            let log = root.appendingPathComponent("long.log")
            for i in 0..<500 { try gateway.appendFile(log, bytes("entry \(i)\n")) }
            XCTAssertGreaterThan(try gateway.readFile(log).count, 3000)
            return Date().timeIntervalSince(start)
        }

        let plain = try run(plainRoot)
        let encrypted = try run(enc.root)
        print("PERF plain=\(plain)s encrypted=\(encrypted)s")
        XCTAssertLessThan(encrypted, max(plain * 20, 5), "encrypted I/O must stay within a constant factor")
    }
    /// Defense in depth: a path the registry does not recognise must never be written as plaintext
    /// into a folder that is an encrypted SD.
    func testWritingIntoAnEncryptedSDThatIsNotRegisteredIsRefused() throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("sd-unreg-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root.appendingPathComponent("keys"), withIntermediateDirectories: true)
        dirs.append(root)
        try bytes("sd-1").write(to: root.appendingPathComponent("SD_ID"))
        try bytes("{}").write(to: root.appendingPathComponent("keys/KEYINFO"))
        try gateway.createDirectory(root.appendingPathComponent("notes"))

        let file = root.appendingPathComponent("notes/a.log")
        XCTAssertThrowsError(try gateway.writeFile(file, bytes("secret"))) {
            XCTAssertEqual($0 as? SDGatewayError, .unregisteredEncryptedSD(path: file.path))
        }
        XCTAssertThrowsError(try gateway.appendFile(file, bytes("secret")))
        XCTAssertFalse(FileManager.default.fileExists(atPath: file.path), "nothing may be written")

        // The plaintext allowlist is still writable
        XCTAssertNoThrow(try gateway.writeFile(root.appendingPathComponent("keys/s1.slot"), bytes("{}")))
        // An ordinary plaintext SD (no keys/KEYINFO) is unaffected
        let plain = FileManager.default.temporaryDirectory.appendingPathComponent("sd-plain-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: plain, withIntermediateDirectories: true)
        dirs.append(plain)
        try bytes("sd-2").write(to: plain.appendingPathComponent("SD_ID"))
        XCTAssertNoThrow(try gateway.writeFile(plain.appendingPathComponent("a.log"), bytes("fine")))
    }

    func testDotDotAndDotComponentsStillResolveToTheEncryptedSD() throws {
        let sd = try newSD()
        try gateway.createDirectory(sd.root.appendingPathComponent("notes"))
        let file = URL(fileURLWithPath: sd.root.path + "/notes/../notes/./a.bin")
        try gateway.writeFile(file, bytes("secret text"))
        let onDisk = try Data(contentsOf: sd.root.appendingPathComponent("notes/a.bin"))
        XCTAssertNil(onDisk.range(of: bytes("secret text")), "ciphertext on disk")
    }

    func testTheDecryptedCacheIsSharedByEverySpellingOfAPath() throws {
        let name = "sd-cache-\(UUID().uuidString)"
        let viaSymlink = URL(fileURLWithPath: "/tmp/\(name)")
        try FileManager.default.createDirectory(at: viaSymlink, withIntermediateDirectories: true)
        dirs.append(viaSymlink)
        registry.registerUnlocked(root: viaSymlink, keyId: SDCrypto.randomBytes(16), contentKey: SDCrypto.randomBytes(32))
        try gateway.writeFile(viaSymlink.appendingPathComponent("a.bin"), bytes("0123456789"))
        _ = try gateway.readFile(viaSymlink.appendingPathComponent("a.bin"))
        _ = try gateway.readFile(URL(fileURLWithPath: "/private/tmp/\(name)/a.bin"))
        XCTAssertEqual(gateway.cachedBytes, 10, "one entry, not one per spelling")

        // A rewrite through the other spelling must drop the entry the first spelling made
        try gateway.writeFile(URL(fileURLWithPath: "/private/tmp/\(name)/a.bin"), bytes("abcdefghij"))
        XCTAssertEqual(gateway.cachedBytes, 0)
    }
}
