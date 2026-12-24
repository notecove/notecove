import XCTest
import GRDB
@testable import NoteCoveWidget

/// Tests for NewNoteEntry and NewNoteProvider.buildEntry.
final class NewNoteProviderTests: XCTestCase {

    var tempDir: URL!
    var dbURL: URL!

    override func setUpWithError() throws {
        try super.setUpWithError()
        tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("NewNoteProviderTests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        dbURL = tempDir.appendingPathComponent("notecove.db")

        let pool = try DatabasePool(path: dbURL.path)
        try pool.write { db in
            try db.execute(sql: """
                CREATE TABLE folders (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    parent_id TEXT,
                    sd_id TEXT NOT NULL,
                    "order" INTEGER NOT NULL DEFAULT 0,
                    deleted INTEGER NOT NULL DEFAULT 0
                )
            """)
            try db.execute(sql: """
                INSERT INTO folders (id, name, sd_id, "order", deleted)
                VALUES ('f1', 'Work', 'sd1', 0, 0)
            """)
        }
        pool.releaseMemory()
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: tempDir)
        try super.tearDownWithError()
    }

    // MARK: - NewNoteEntry

    func testEntryHoldsFolderInfo() {
        let entry = NewNoteEntry(date: Date(), folderId: "f1", folderName: "Work")
        XCTAssertEqual(entry.folderId, "f1")
        XCTAssertEqual(entry.folderName, "Work")
    }

    func testEntryAllowsNilFolderInfo() {
        let entry = NewNoteEntry(date: Date(), folderId: nil, folderName: nil)
        XCTAssertNil(entry.folderId)
        XCTAssertNil(entry.folderName)
    }

    // MARK: - NewNoteProvider.buildEntry

    func testBuildEntryWithConfiguredFolder() throws {
        var intent = NewNoteWidgetIntent()
        intent.folder = WidgetFolderEntity(id: "f1", name: "Work", path: "Work")

        let provider = NewNoteProvider()
        let entry = try provider.buildEntry(from: dbURL, intent: intent)
        XCTAssertEqual(entry.folderId, "f1")
        XCTAssertEqual(entry.folderName, "Work")
    }

    func testBuildEntryWithNoFolderConfigured() throws {
        let intent = NewNoteWidgetIntent()  // folder is nil

        let provider = NewNoteProvider()
        let entry = try provider.buildEntry(from: dbURL, intent: intent)
        XCTAssertNil(entry.folderId)
        XCTAssertNil(entry.folderName)
    }

    func testBuildEntryWithUnknownFolderId() throws {
        var intent = NewNoteWidgetIntent()
        intent.folder = WidgetFolderEntity(id: "nonexistent", name: "Gone", path: "Gone")

        let provider = NewNoteProvider()
        let entry = try provider.buildEntry(from: dbURL, intent: intent)
        XCTAssertNil(entry.folderId)
        XCTAssertNil(entry.folderName)
    }
}
