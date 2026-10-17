import XCTest
@testable import NoteCove

/// Plaintext hand-off to viewers, share sheets and AVFoundation: copies live in the gateway's export
/// directory, never fall back to the raw (possibly ciphertext) storage URL, and go away on lock.
final class DecryptedTempServiceTests: XCTestCase {
    private var registry: SDKeyRegistry!
    private var gateway: SDFileGateway!
    private var service: DecryptedTempService!
    private var exportDir: URL!
    private var root: URL!

    override func setUpWithError() throws {
        registry = SDKeyRegistry()
        exportDir = FileManager.default.temporaryDirectory.appendingPathComponent("exports-\(UUID().uuidString)")
        gateway = SDFileGateway(registry: registry, exportDirectory: exportDir)
        service = DecryptedTempService(gateway: gateway)
        root = FileManager.default.temporaryDirectory.appendingPathComponent("sd-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        registry.registerUnlocked(root: root, keyId: Data(repeating: 1, count: 16), contentKey: Data(repeating: 2, count: 32))
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: root)
        try? FileManager.default.removeItem(at: exportDir)
    }

    private func media(_ name: String = "ABC.pdf", _ text: String = "SECRET") throws -> URL {
        let url = root.appendingPathComponent("media/\(name)")
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try gateway.writeFile(url, Data(text.utf8))
        return url
    }

    func testViewerCopyIsDecryptedAndUsesTheDisplayName() throws {
        let copy = try service.copyForViewer(of: try media(), named: "Quarterly report.pdf")
        XCTAssertEqual(try Data(contentsOf: copy), Data("SECRET".utf8))
        XCTAssertEqual(copy.lastPathComponent, "Quarterly report.pdf")
        XCTAssertTrue(copy.path.hasPrefix(exportDir.path))
    }

    func testViewerCopyFallsBackToTheStoredFileName() throws {
        let copy = try service.copyForViewer(of: try media("XYZ.pdf"), named: nil)
        XCTAssertEqual(copy.lastPathComponent, "XYZ.pdf")
        let blank = try service.copyForViewer(of: try media("XYZ.pdf"), named: "")
        XCTAssertEqual(blank.lastPathComponent, "XYZ.pdf")
    }

    func testViewerCopyOfALockedSDThrowsInsteadOfExposingCiphertext() throws {
        let file = try media()
        registry.lock(root: root)
        XCTAssertThrowsError(try service.copyForViewer(of: file, named: "a.pdf"))
        XCTAssertFalse(FileManager.default.fileExists(atPath: exportDir.path))
    }

    func testTemporaryFileHoldsThePlaintextAndIsRemovedAfterwards() throws {
        var seen: URL?
        let result: Int = try service.withTemporaryFile(data: Data("VIDEO".utf8), named: "clip.mp4") { url in
            seen = url
            XCTAssertEqual(try Data(contentsOf: url), Data("VIDEO".utf8))
            XCTAssertTrue(url.path.hasPrefix(exportDir.path))
            return 42
        }
        XCTAssertEqual(result, 42)
        XCTAssertFalse(FileManager.default.fileExists(atPath: try XCTUnwrap(seen).path))
    }

    func testTemporaryFileIsRemovedWhenTheBodyThrows() throws {
        struct Boom: Error {}
        var seen: URL?
        XCTAssertThrowsError(try service.withTemporaryFile(data: Data("x".utf8), named: "a.bin") { url -> Int in
            seen = url
            throw Boom()
        })
        XCTAssertFalse(FileManager.default.fileExists(atPath: try XCTUnwrap(seen).path))
    }

    func testWrittenTemporaryFileIsRemovedOnRequest() throws {
        let url = try service.writeTemporary(Data("v".utf8), named: "clip.mov")
        XCTAssertEqual(try Data(contentsOf: url), Data("v".utf8))
        service.removeTemporary(url)
        XCTAssertFalse(FileManager.default.fileExists(atPath: url.deletingLastPathComponent().path))
    }

    func testLockingWipesViewerCopies() throws {
        let copy = try service.copyForViewer(of: try media(), named: "a.pdf")
        registry.lock(root: root)
        XCTAssertFalse(FileManager.default.fileExists(atPath: copy.path))
    }
}
