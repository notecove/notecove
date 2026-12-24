import XCTest
@testable import NoteCove

/// Decrypted copies handed to viewers (QuickLook) live in one directory that is wiped when an SD
/// locks or is removed, and at launch.
final class PlaintextExportTests: XCTestCase {
    private var registry: SDKeyRegistry!
    private var gateway: SDFileGateway!
    private var exportDir: URL!
    private var root: URL!

    override func setUpWithError() throws {
        registry = SDKeyRegistry()
        exportDir = FileManager.default.temporaryDirectory.appendingPathComponent("exports-\(UUID().uuidString)")
        gateway = SDFileGateway(registry: registry, exportDirectory: exportDir)
        root = FileManager.default.temporaryDirectory.appendingPathComponent("sd-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        registry.registerUnlocked(root: root, keyId: Data(repeating: 1, count: 16), contentKey: Data(repeating: 2, count: 32))
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: root)
        try? FileManager.default.removeItem(at: exportDir)
    }

    private func exportSecret(named name: String = "report.pdf") throws -> URL {
        let media = root.appendingPathComponent("media/ABC.pdf")
        try FileManager.default.createDirectory(at: media.deletingLastPathComponent(), withIntermediateDirectories: true)
        try gateway.writeFile(media, Data("SECRET BYTES".utf8))
        return try gateway.exportPlaintextCopy(of: media, named: name)
    }

    func testExportIsDecryptedKeepsTheNameAndLivesOutsideTheSD() throws {
        let copy = try exportSecret()
        XCTAssertEqual(try Data(contentsOf: copy), Data("SECRET BYTES".utf8))
        XCTAssertEqual(copy.lastPathComponent, "report.pdf")
        XCTAssertTrue(copy.path.hasPrefix(exportDir.path))
        XCTAssertFalse(copy.path.hasPrefix(root.path))
    }

    func testExportNameCannotEscapeTheExportDirectory() throws {
        let copy = try exportSecret(named: "../../evil.pdf")
        XCTAssertTrue(copy.standardizedFileURL.path.hasPrefix(exportDir.standardizedFileURL.path))
        XCTAssertEqual(copy.lastPathComponent, "evil.pdf")
    }

    func testLockingTheSDWipesExports() throws {
        let copy = try exportSecret()
        registry.lock(root: root)
        XCTAssertFalse(FileManager.default.fileExists(atPath: copy.path))
    }

    func testUnregisteringTheSDWipesExports() throws {
        let copy = try exportSecret()
        registry.unregister(root: root)
        XCTAssertFalse(FileManager.default.fileExists(atPath: copy.path))
    }

    func testUnlockingDoesNotWipeExports() throws {
        let copy = try exportSecret()
        registry.registerUnlocked(root: root, keyId: Data(repeating: 1, count: 16), contentKey: Data(repeating: 2, count: 32))
        XCTAssertTrue(FileManager.default.fileExists(atPath: copy.path))
    }

    func testWipeRemovesEverything() throws {
        let copy = try exportSecret()
        gateway.wipeExportedPlaintext()
        XCTAssertFalse(FileManager.default.fileExists(atPath: copy.path))
        XCTAssertFalse(FileManager.default.fileExists(atPath: exportDir.path))
    }
}
