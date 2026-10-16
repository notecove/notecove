import XCTest
@testable import NoteCove

/// Attaching a storage directory must classify it before any file is touched, and must leave an
/// encrypted SD registered as locked so nothing can be written to it in plaintext.
final class SDEncryptionDetectorTests: XCTestCase {
    private var roots: [URL] = []
    private let registry = SDKeyRegistry()

    override func tearDown() {
        roots.forEach { try? FileManager.default.removeItem(at: $0) }
        roots = []
    }

    private func fixtureCopy(_ kind: EncryptedSDFixtures.Kind = .desktopMade) throws -> URL {
        let url = try EncryptedSDFixtures.copy(kind)
        roots.append(url)
        return url
    }

    private func plainSD() throws -> URL {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("plain-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: url.appendingPathComponent("keys").deletingLastPathComponent(), withIntermediateDirectories: true)
        try "plain-sd".write(to: url.appendingPathComponent("SD_ID"), atomically: true, encoding: .utf8)
        roots.append(url)
        return url
    }

    func testPlainSDIsNotEncrypted() throws {
        let info = SDEncryptionDetector.inspect(try plainSD())
        XCTAssertEqual(info.kind, .plain)
        XCTAssertFalse(info.isFrozen)
    }

    func testFixtureSDIsDetectedAsEncrypted() throws {
        for kind in [EncryptedSDFixtures.Kind.desktopMade, .adminMade] {
            let info = SDEncryptionDetector.inspect(try fixtureCopy(kind))
            XCTAssertEqual(info.kind, .encrypted, "\(kind)")
            XCTAssertFalse(info.isFrozen)
        }
    }

    func testKeysFolderWithoutKeyInfoIsNotSyncedYet() throws {
        let url = try fixtureCopy()
        try FileManager.default.removeItem(at: url.appendingPathComponent("keys/KEYINFO"))
        XCTAssertEqual(SDEncryptionDetector.inspect(url).kind, .encryptedKeysMissing)
    }

    func testVersion2WithoutKeysFolderIsStillEncrypted() throws {
        let url = try plainSD()
        try "2\n".write(to: url.appendingPathComponent("SD_VERSION"), atomically: true, encoding: .utf8)
        XCTAssertEqual(SDEncryptionDetector.inspect(url).kind, .encryptedKeysMissing)
    }

    func testKeyInfoPlaceholderMeansKeysNotDownloaded() throws {
        let url = try fixtureCopy()
        let keyInfo = url.appendingPathComponent("keys/KEYINFO")
        try FileManager.default.moveItem(at: keyInfo, to: url.appendingPathComponent("keys/.KEYINFO.icloud"))
        XCTAssertEqual(SDEncryptionDetector.inspect(url).kind, .encryptedKeysNotDownloaded)
    }

    func testMigratedToMarksTheSDFrozen() throws {
        let url = try plainSD()
        try "target-sd".write(to: url.appendingPathComponent("MIGRATED_TO"), atomically: true, encoding: .utf8)
        XCTAssertTrue(SDEncryptionDetector.inspect(url).isFrozen)
    }

    func testApplyRegistersAnEncryptedSDAsLockedAndKeepsAnUnlockedOneUnlocked() throws {
        let url = try fixtureCopy()
        let gateway = SDFileGateway(registry: registry)
        SDEncryptionDetector.apply(SDEncryptionDetector.inspect(url), to: url, registry: registry)

        XCTAssertThrowsError(try gateway.readFile(url.appendingPathComponent("SD_ID").deletingLastPathComponent().appendingPathComponent("notes/x"))) { error in
            XCTAssertEqual(error as? SDGatewayError, .locked(root: SDKeyRegistry.normalize(url)))
        }

        registry.registerUnlocked(root: url, keyId: Data(repeating: 1, count: 16), contentKey: Data(repeating: 2, count: 32))
        SDEncryptionDetector.apply(SDEncryptionDetector.inspect(url), to: url, registry: registry)
        guard case .unlocked = registry.state(forRoot: SDKeyRegistry.normalize(url)) else {
            return XCTFail("re-applying detection must not lock an SD the user already unlocked")
        }
    }

    func testApplyFreezesAFrozenSDSoWritesAreRefused() throws {
        let url = try plainSD()
        try "target-sd".write(to: url.appendingPathComponent("MIGRATED_TO"), atomically: true, encoding: .utf8)
        let gateway = SDFileGateway(registry: registry)
        SDEncryptionDetector.apply(SDEncryptionDetector.inspect(url), to: url, registry: registry)

        XCTAssertThrowsError(try gateway.writeFile(url.appendingPathComponent("note.bin"), Data([1]))) { error in
            XCTAssertEqual(error as? SDGatewayError, .frozen(path: url.appendingPathComponent("note.bin").path))
        }
    }

    func testValidatingAnEncryptedSDReportsItAndLocksItInTheSharedRegistry() async throws {
        let url = try fixtureCopy()
        defer { SDKeyRegistry.shared.unregister(root: url) }

        let info = try await StorageDirectoryManager._validateSDAsync(at: url)

        XCTAssertEqual(info.encryption.kind, .encrypted)
        guard case .locked = SDKeyRegistry.shared.state(forRoot: SDKeyRegistry.normalize(url)) else {
            return XCTFail("an attached encrypted SD must be registered as locked")
        }
    }
}
