import XCTest
import GRDB
@testable import NoteCoveWidget

/// Tests for WidgetFolderEntity and WidgetFolderQuery.
final class FolderEntityTests: XCTestCase {

    var tempDir: URL!
    var dbURL: URL!

    override func setUpWithError() throws {
        try super.setUpWithError()
        tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("FolderEntityTests-\(UUID().uuidString)", isDirectory: true)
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
            // Root folders
            try db.execute(sql: """
                INSERT INTO folders (id, name, sd_id, "order", deleted)
                VALUES ('f1', 'Work', 'sd1', 0, 0)
            """)
            try db.execute(sql: """
                INSERT INTO folders (id, name, sd_id, "order", deleted)
                VALUES ('f2', 'Personal', 'sd1', 1, 0)
            """)
            // Nested under Work
            try db.execute(sql: """
                INSERT INTO folders (id, name, parent_id, sd_id, "order", deleted)
                VALUES ('f4', 'Projects', 'f1', 'sd1', 0, 0)
            """)
            // Deleted — should be excluded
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

    // MARK: - WidgetFolderEntity

    func testEntityProperties() {
        let entity = WidgetFolderEntity(id: "f1", name: "Work", path: "Work")
        XCTAssertEqual(entity.id, "f1")
        XCTAssertEqual(entity.name, "Work")
        XCTAssertEqual(entity.path, "Work")
    }

    // MARK: - WidgetFolderQuery

    func testQueryFetchesEntitiesFromDatabase() throws {
        let query = WidgetFolderQuery()
        let entities = try query.fetchEntities(from: dbURL)
        // 3 non-deleted folders: f1 Work, f2 Personal, f4 Work/Projects
        XCTAssertEqual(entities.count, 3)
    }

    func testQueryExcludesDeletedFolders() throws {
        let query = WidgetFolderQuery()
        let entities = try query.fetchEntities(from: dbURL)
        XCTAssertFalse(entities.contains(where: { $0.id == "f3" }), "Deleted folder should be excluded")
    }

    func testQuerySortedAlphabeticallyByPath() throws {
        let query = WidgetFolderQuery()
        let entities = try query.fetchEntities(from: dbURL)
        // Alphabetical by path: "Personal", "Work", "Work / Projects"
        XCTAssertEqual(entities[0].path, "Personal")
        XCTAssertEqual(entities[1].path, "Work")
        XCTAssertEqual(entities[2].path, "Work / Projects")
    }

    func testNestedFolderShowsFullPath() throws {
        let query = WidgetFolderQuery()
        let entities = try query.fetchEntities(from: dbURL)
        let projects = entities.first(where: { $0.id == "f4" })
        XCTAssertNotNil(projects)
        XCTAssertEqual(projects?.name, "Projects")
        XCTAssertEqual(projects?.path, "Work / Projects")
    }

    func testQueryThrowsForMissingDatabase() {
        let missingURL = tempDir.appendingPathComponent("nonexistent.db")
        let query = WidgetFolderQuery()
        XCTAssertThrowsError(try query.fetchEntities(from: missingURL))
    }

    func testQueryReturnsEmptyWhenNoFolders() throws {
        let pool = try DatabasePool(path: dbURL.path)
        try pool.write { db in
            try db.execute(sql: "DELETE FROM folders")
        }
        pool.releaseMemory()

        let query = WidgetFolderQuery()
        let entities = try query.fetchEntities(from: dbURL)
        XCTAssertEqual(entities.count, 0)
    }
}
