import XCTest
import GRDB
@testable import NoteCoveShare

final class ShareDatabaseReaderTests: XCTestCase {

    var tempDir: URL!
    var dbURL: URL!

    override func setUpWithError() throws {
        try super.setUpWithError()
        tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("ShareDBTests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        dbURL = tempDir.appendingPathComponent("notecove.db")
        try createMinimalSchema()
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: tempDir)
        try super.tearDownWithError()
    }

    // MARK: - Storage Directories

    func testFetchStorageDirectoriesReturnsAll() throws {
        try insertStorageDir(id: "sd1", name: "iCloud")
        try insertStorageDir(id: "sd2", name: "Local")
        let reader = try ShareDatabaseReader(databaseURL: dbURL)
        let dirs = try reader.fetchStorageDirectories()
        XCTAssertEqual(dirs.count, 2)
        XCTAssertTrue(dirs.contains { $0.id == "sd1" })
        XCTAssertTrue(dirs.contains { $0.id == "sd2" })
    }

    func testFetchStorageDirectoriesReturnsEmptyWhenNone() throws {
        let reader = try ShareDatabaseReader(databaseURL: dbURL)
        let dirs = try reader.fetchStorageDirectories()
        XCTAssertTrue(dirs.isEmpty)
    }

    // MARK: - Folders

    func testFetchFoldersFiltersToCorrectSD() throws {
        try insertFolder(id: "f1", name: "Work", sdId: "sd1")
        try insertFolder(id: "f2", name: "Personal", sdId: "sd2")
        let reader = try ShareDatabaseReader(databaseURL: dbURL)
        let folders = try reader.fetchFolders(sdId: "sd1")
        XCTAssertEqual(folders.count, 1)
        XCTAssertEqual(folders[0].id, "f1")
    }

    func testFetchFoldersExcludesDeleted() throws {
        try insertFolder(id: "f1", name: "Active", sdId: "sd1", deleted: false)
        try insertFolder(id: "f2", name: "Deleted", sdId: "sd1", deleted: true)
        let reader = try ShareDatabaseReader(databaseURL: dbURL)
        let folders = try reader.fetchFolders(sdId: "sd1")
        XCTAssertEqual(folders.count, 1)
        XCTAssertEqual(folders[0].name, "Active")
    }

    func testThrowsWhenDatabaseNotFound() {
        let badURL = tempDir.appendingPathComponent("nonexistent.db")
        XCTAssertThrowsError(try ShareDatabaseReader(databaseURL: badURL))
    }

    // MARK: - Schema helpers

    private func createMinimalSchema() throws {
        let pool = try DatabasePool(path: dbURL.path)
        try pool.write { db in
            try db.execute(sql: """
                CREATE TABLE storage_dirs (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL DEFAULT '',
                    path TEXT NOT NULL DEFAULT '',
                    uuid TEXT,
                    created INTEGER NOT NULL DEFAULT 0,
                    is_active INTEGER NOT NULL DEFAULT 0,
                    keep_downloaded INTEGER NOT NULL DEFAULT 0
                )
            """)
            try db.execute(sql: """
                CREATE TABLE folders (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL DEFAULT '',
                    parent_id TEXT,
                    sd_id TEXT NOT NULL,
                    "order" INTEGER NOT NULL DEFAULT 0,
                    created INTEGER NOT NULL DEFAULT 0,
                    modified INTEGER NOT NULL DEFAULT 0,
                    deleted INTEGER NOT NULL DEFAULT 0
                )
            """)
        }
    }

    private func insertStorageDir(id: String, name: String) throws {
        let pool = try DatabasePool(path: dbURL.path)
        try pool.write { db in
            try db.execute(sql: """
                INSERT INTO storage_dirs (id, name, path, created, is_active, keep_downloaded)
                VALUES (?, ?, '', 0, 0, 0)
            """, arguments: [id, name])
        }
    }

    private func insertFolder(id: String, name: String, sdId: String, deleted: Bool = false) throws {
        let pool = try DatabasePool(path: dbURL.path)
        try pool.write { db in
            try db.execute(sql: """
                INSERT INTO folders (id, name, sd_id, "order", created, modified, deleted)
                VALUES (?, ?, ?, 0, 0, 0, ?)
            """, arguments: [id, name, sdId, deleted ? 1 : 0])
        }
    }
}
