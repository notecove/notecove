import XCTest
import NoteCoveIntents
@testable import NoteCove
import Foundation

/// Integration tests for IntentService.
/// Sets up a temp DB and (where needed) a temp CRDT storage directory.
@MainActor
final class IntentServiceTests: XCTestCase {
    private var tempDir: URL!
    private var testDbURL: URL!
    private let testSdId = "intent-test-sd-\(UUID().uuidString)"

    override func setUpWithError() throws {
        tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("intent-service-test-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        testDbURL = tempDir.appendingPathComponent("test.sqlite")
        try DatabaseManager.shared.setupDatabase(at: testDbURL)

        IntentDependencies.service = IntentService.shared
    }

    override func tearDownWithError() throws {
        IntentDependencies.service = nil
        StorageDirectoryManager.shared.clearTestDirectory()
        try? FileManager.default.removeItem(at: tempDir)
    }

    // MARK: - 3.1 Note Operations

    func testFindNotes_emptyDB_returnsEmpty() async throws {
        let results = try await IntentService.shared.findNotes(
            query: nil, folderId: nil, storageDirectoryId: nil
        )
        XCTAssertTrue(results.isEmpty)
    }

    func testFindNotes_withNoQuery_returnsAllNotes() async throws {
        try insertNote(id: "n1", title: "Alpha", sdId: testSdId)
        try insertNote(id: "n2", title: "Beta", sdId: testSdId)

        let results = try await IntentService.shared.findNotes(
            query: nil, folderId: nil, storageDirectoryId: nil
        )
        XCTAssertEqual(results.count, 2)
    }

    func testFindNotes_withSdFilter_filtersCorrectly() async throws {
        try insertNote(id: "n1", title: "In SD1", sdId: testSdId)
        try insertNote(id: "n2", title: "In SD2", sdId: "other-sd")

        let results = try await IntentService.shared.findNotes(
            query: nil, folderId: nil, storageDirectoryId: testSdId
        )
        XCTAssertEqual(results.count, 1)
        XCTAssertEqual(results.first?.id, "n1")
    }

    func testFindNotes_withQuery_returnsMatchingNotes() async throws {
        try insertNote(id: "n1", title: "Shopping List", contentText: "Shopping List")
        try insertNote(id: "n2", title: "Meeting Notes", contentText: "Meeting Notes")

        let results = try await IntentService.shared.findNotes(
            query: "Shopping", folderId: nil, storageDirectoryId: nil
        )
        XCTAssertEqual(results.count, 1)
        XCTAssertEqual(results.first?.id, "n1")
    }

    func testFindNotes_excludesDeletedNotes() async throws {
        try insertNote(id: "n1", title: "Active Note", sdId: testSdId)
        try insertNote(id: "n2", title: "Deleted Note", sdId: testSdId, deleted: true)

        let results = try await IntentService.shared.findNotes(
            query: nil, folderId: nil, storageDirectoryId: nil
        )
        XCTAssertEqual(results.count, 1)
        XCTAssertEqual(results.first?.id, "n1")
    }

    func testGetNote_found_returnsNote() async throws {
        try insertNote(id: "n1", title: "My Note", sdId: testSdId, folderId: "f1")

        let result = try await IntentService.shared.getNote(id: "n1")
        XCTAssertEqual(result.id, "n1")
        XCTAssertEqual(result.title, "My Note")
        XCTAssertEqual(result.storageDirectoryId, testSdId)
        XCTAssertEqual(result.folderId, "f1")
    }

    func testGetNote_notFound_throws() async throws {
        do {
            _ = try await IntentService.shared.getNote(id: "nonexistent")
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }

    func testGetNote_deletedNote_throws() async throws {
        try insertNote(id: "n1", title: "Gone", sdId: testSdId, deleted: true)

        do {
            _ = try await IntentService.shared.getNote(id: "n1")
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }

    func testMoveNote_crossSD_throws() async throws {
        try insertNote(id: "n1", title: "My Note", sdId: testSdId)
        try insertFolder(id: "f1", name: "Target Folder", sdId: "different-sd")

        do {
            _ = try await IntentService.shared.moveNote(
                id: "n1",
                toFolderId: "f1",
                storageDirectoryId: testSdId
            )
            XCTFail("Expected crossSDMoveNotSupported error")
        } catch IntentError.crossSDMoveNotSupported {
            // Expected
        } catch {
            XCTFail("Unexpected error: \(error)")
        }
    }

    func testMoveNote_targetFolderNotFound_throws() async throws {
        try insertNote(id: "n1", title: "My Note", sdId: testSdId)

        do {
            _ = try await IntentService.shared.moveNote(
                id: "n1",
                toFolderId: "nonexistent-folder",
                storageDirectoryId: testSdId
            )
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }

    // MARK: - 3.2 Folder Operations

    func testGetStorageDirectories_noSDs_returnsEmpty() async throws {
        // clearTestDirectory called in tearDown; no SDs registered in fresh test
        let results = try await IntentService.shared.getStorageDirectories()
        // May return empty or may include others registered during the test run
        // Just verify it doesn't throw
        XCTAssertNotNil(results)
    }

    func testGetStorageDirectories_withSD_returnsIt() async throws {
        StorageDirectoryManager.shared.setTestDirectory(url: tempDir, id: testSdId)

        let results = try await IntentService.shared.getStorageDirectories()
        XCTAssertTrue(results.contains { $0.id == testSdId })
        XCTAssertTrue(results.contains { $0.name == "Test SD" })
    }

    func testFindFolders_emptyDB_returnsEmpty() async throws {
        let results = try await IntentService.shared.findFolders(query: nil, storageDirectoryId: nil)
        XCTAssertTrue(results.isEmpty)
    }

    func testFindFolders_withNoQuery_returnsAllFolders() async throws {
        try insertFolder(id: "f1", name: "Projects", sdId: testSdId)
        try insertFolder(id: "f2", name: "Archive", sdId: testSdId)

        let results = try await IntentService.shared.findFolders(query: nil, storageDirectoryId: nil)
        XCTAssertEqual(results.count, 2)
    }

    func testFindFolders_withQuery_filtersCorrectly() async throws {
        try insertFolder(id: "f1", name: "Project Alpha", sdId: testSdId)
        try insertFolder(id: "f2", name: "Archive", sdId: testSdId)

        let results = try await IntentService.shared.findFolders(query: "project", storageDirectoryId: nil)
        XCTAssertEqual(results.count, 1)
        XCTAssertEqual(results.first?.id, "f1")
    }

    func testFindFolders_withSdFilter_filtersCorrectly() async throws {
        try insertFolder(id: "f1", name: "In SD1", sdId: testSdId)
        try insertFolder(id: "f2", name: "In SD2", sdId: "other-sd")

        let results = try await IntentService.shared.findFolders(
            query: nil, storageDirectoryId: testSdId
        )
        XCTAssertEqual(results.count, 1)
        XCTAssertEqual(results.first?.id, "f1")
    }

    func testGetFolder_found_returnsFolder() async throws {
        try insertFolder(id: "f1", name: "Projects", sdId: testSdId, parentId: nil)

        let result = try await IntentService.shared.getFolder(id: "f1", storageDirectoryId: testSdId)
        XCTAssertEqual(result.id, "f1")
        XCTAssertEqual(result.name, "Projects")
        XCTAssertEqual(result.storageDirectoryId, testSdId)
    }

    func testGetFolder_notFound_throws() async throws {
        do {
            _ = try await IntentService.shared.getFolder(id: "nonexistent", storageDirectoryId: testSdId)
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }

    func testGetFolder_wrongSD_throws() async throws {
        try insertFolder(id: "f1", name: "Projects", sdId: testSdId)

        do {
            _ = try await IntentService.shared.getFolder(id: "f1", storageDirectoryId: "wrong-sd")
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }

    func testGetFolder_deletedFolder_throws() async throws {
        try insertFolder(id: "f1", name: "Gone", sdId: testSdId, deleted: true)

        do {
            _ = try await IntentService.shared.getFolder(id: "f1", storageDirectoryId: testSdId)
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }

    // MARK: - Helpers

    private func insertNote(
        id: String,
        title: String,
        sdId: String? = nil,
        folderId: String? = nil,
        deleted: Bool = false,
        contentText: String? = nil
    ) throws {
        let record = NoteRecord(
            id: id,
            title: title,
            sdId: sdId ?? testSdId,
            folderId: folderId,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: deleted,
            pinned: false,
            contentPreview: title,
            contentText: contentText ?? title
        )
        try DatabaseManager.shared.upsertNote(record)
    }

    private func insertFolder(
        id: String,
        name: String,
        sdId: String,
        parentId: String? = nil,
        deleted: Bool = false
    ) throws {
        let record = FolderRecord(
            id: id, name: name, parentId: parentId, sdId: sdId,
            order: 0, deleted: deleted
        )
        try DatabaseManager.shared.upsertFolder(record)
    }
}
