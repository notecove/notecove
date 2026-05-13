import XCTest
import GRDB
@testable import NoteCoveWidget

/// Tests for WidgetDatabaseReader.fetchFolders
final class WidgetDatabaseReaderFolderTests: XCTestCase {

    var tempDir: URL!
    var dbURL: URL!

    override func setUpWithError() throws {
        try super.setUpWithError()
        tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("WidgetDBFolderTests-\(UUID().uuidString)", isDirectory: true)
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
            try db.execute(sql: """
                INSERT INTO folders (id, name, sd_id, "order", deleted)
                VALUES ('f2', 'Personal', 'sd1', 1, 0)
            """)
            try db.execute(sql: """
                INSERT INTO folders (id, name, sd_id, "order", deleted)
                VALUES ('f3', 'Archive', 'sd1', 2, 1)
            """)
        }
        pool.releaseMemory()
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: tempDir)
        try super.tearDownWithError()
    }

    // MARK: - fetchFolders

    func testFetchFoldersReturnsFolders() throws {
        let reader = try WidgetDatabaseReader(databaseURL: dbURL)
        let folders = try reader.fetchFolders()
        XCTAssertEqual(folders.count, 2)
    }

    func testFetchFoldersExcludesDeleted() throws {
        let reader = try WidgetDatabaseReader(databaseURL: dbURL)
        let folders = try reader.fetchFolders()
        XCTAssertFalse(folders.contains(where: { $0.id == "f3" }), "Deleted folder should be excluded")
    }

    func testFetchFoldersOrderedByOrder() throws {
        let reader = try WidgetDatabaseReader(databaseURL: dbURL)
        let folders = try reader.fetchFolders()
        XCTAssertEqual(folders[0].id, "f1")
        XCTAssertEqual(folders[1].id, "f2")
    }

    func testFetchFoldersReturnsCorrectName() throws {
        let reader = try WidgetDatabaseReader(databaseURL: dbURL)
        let folders = try reader.fetchFolders()
        XCTAssertEqual(folders[0].name, "Work")
        XCTAssertEqual(folders[1].name, "Personal")
    }

    func testFetchFoldersReturnsEmptyWhenNoneExist() throws {
        let pool = try DatabasePool(path: dbURL.path)
        try pool.write { db in
            try db.execute(sql: "DELETE FROM folders")
        }
        pool.releaseMemory()

        let reader = try WidgetDatabaseReader(databaseURL: dbURL)
        let folders = try reader.fetchFolders()
        XCTAssertEqual(folders.count, 0)
    }
}
