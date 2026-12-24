import XCTest
@testable import NoteCove

/// Tests for SyncManifestWriter — iOS diagnostic manifest generation.
@MainActor
final class SyncManifestWriterTests: XCTestCase {
    var testDatabaseURL: URL!
    var testSDURL: URL!
    var writer: SyncManifestWriter!

    override func setUpWithError() throws {
        let tempDir = FileManager.default.temporaryDirectory
        testDatabaseURL = tempDir.appendingPathComponent("test-manifest-\(UUID().uuidString).sqlite")
        testSDURL = tempDir.appendingPathComponent("test-sd-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: testSDURL, withIntermediateDirectories: true)

        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)
        writer = SyncManifestWriter(dbManager: DatabaseManager.shared, sdURL: testSDURL, sdId: "test-sd-id")
    }

    override func tearDownWithError() throws {
        DatabaseManager.shared.reset()
        if let url = testDatabaseURL {
            try? FileManager.default.removeItem(at: url)
        }
        if let url = testSDURL {
            try? FileManager.default.removeItem(atPath: url.path)
        }
    }

    // MARK: - File output

    func testCreatesDiagnosticsDirectory() async throws {
        _ = try await writer.write()

        let diagnosticsURL = testSDURL.appendingPathComponent("diagnostics")
        var isDir: ObjCBool = false
        XCTAssertTrue(FileManager.default.fileExists(atPath: diagnosticsURL.path, isDirectory: &isDir))
        XCTAssertTrue(isDir.boolValue)
    }

    func testWritesFileWithCorrectNamingPattern() async throws {
        let filePath = try await writer.write()

        let filename = filePath.lastPathComponent
        XCTAssertTrue(filename.hasPrefix("ios."))
        XCTAssertTrue(filename.hasSuffix(".manifest.json"))
    }

    func testWritesValidJSON() async throws {
        let filePath = try await writer.write()

        let data = try Data(contentsOf: filePath)
        let json = try JSONSerialization.jsonObject(with: data) as? [String: Any]
        XCTAssertNotNil(json)
    }

    func testManifestHasCorrectPlatform() async throws {
        let filePath = try await writer.write()

        let manifest = try loadManifest(from: filePath)
        XCTAssertEqual(manifest["platform"] as? String, "ios")
    }

    func testManifestHasVersionTwo() async throws {
        let filePath = try await writer.write()

        let manifest = try loadManifest(from: filePath)
        XCTAssertEqual(manifest["version"] as? Int, 2)
    }

    func testManifestHasCorrectSdId() async throws {
        let filePath = try await writer.write()

        let manifest = try loadManifest(from: filePath)
        XCTAssertEqual(manifest["sdId"] as? String, "test-sd-id")
    }

    func testManifestHasGeneratedAt() async throws {
        let filePath = try await writer.write()

        let manifest = try loadManifest(from: filePath)
        let generatedAt = manifest["generatedAt"] as? Int
        XCTAssertNotNil(generatedAt)
        XCTAssertGreaterThan(generatedAt!, 0)
    }

    // MARK: - Entity inclusion

    func testIncludesNotes() async throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "note-aaa", title: "Note A", sdId: "test-sd-id", folderId: nil,
            created: now, modified: now, deleted: false, pinned: false,
            contentPreview: "", contentText: ""
        ))
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "note-bbb", title: "Note B", sdId: "test-sd-id", folderId: nil,
            created: now, modified: now, deleted: false, pinned: false,
            contentPreview: "", contentText: ""
        ))

        let filePath = try await writer.write()

        let manifest = try loadManifest(from: filePath)
        let notes = manifest["notes"] as? [String] ?? []
        XCTAssertTrue(notes.contains("note-aaa"))
        XCTAssertTrue(notes.contains("note-bbb"))
    }

    func testExcludesDeletedNotes() async throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "note-deleted", title: "Deleted", sdId: "test-sd-id", folderId: nil,
            created: now, modified: now, deleted: true, pinned: false,
            contentPreview: "", contentText: ""
        ))

        let filePath = try await writer.write()

        let manifest = try loadManifest(from: filePath)
        let notes = manifest["notes"] as? [String] ?? []
        XCTAssertFalse(notes.contains("note-deleted"))
    }

    func testFiltersNotesBySdId() async throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "note-other-sd", title: "Other SD", sdId: "different-sd", folderId: nil,
            created: now, modified: now, deleted: false, pinned: false,
            contentPreview: "", contentText: ""
        ))

        let filePath = try await writer.write()

        let manifest = try loadManifest(from: filePath)
        let notes = manifest["notes"] as? [String] ?? []
        XCTAssertFalse(notes.contains("note-other-sd"))
    }

    func testManifestContainsAllEntityKeys() async throws {
        let filePath = try await writer.write()

        let manifest = try loadManifest(from: filePath)
        XCTAssertNotNil(manifest["notes"])
        XCTAssertNotNil(manifest["tasks"])
        XCTAssertNotNil(manifest["folders"])
        XCTAssertNotNil(manifest["projects"])
        XCTAssertNotNil(manifest["virtualFolders"])
        XCTAssertNotNil(manifest["attachments"])
    }

    // MARK: - Helpers

    private func loadManifest(from url: URL) throws -> [String: Any] {
        let data = try Data(contentsOf: url)
        let json = try JSONSerialization.jsonObject(with: data) as? [String: Any]
        return json ?? [:]
    }
}
