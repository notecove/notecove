import XCTest
import GRDB
@testable import NoteCoveWidget

/// Tests for SmartFolderEntity and SmartFolderIntentQuery.
final class SmartFolderEntityTests: XCTestCase {

    var tempDir: URL!
    var dbURL: URL!

    override func setUpWithError() throws {
        try super.setUpWithError()
        tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("SmartFolderEntityTests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        dbURL = tempDir.appendingPathComponent("notecove.db")

        let pool = try DatabasePool(path: dbURL.path)
        try pool.write { db in
            try db.execute(sql: """
                CREATE TABLE notes (
                    id TEXT PRIMARY KEY,
                    sd_id TEXT NOT NULL,
                    title TEXT NOT NULL DEFAULT '',
                    folder_id TEXT,
                    content_preview TEXT,
                    content_text TEXT,
                    created INTEGER NOT NULL DEFAULT 0,
                    modified INTEGER NOT NULL DEFAULT 0,
                    deleted INTEGER NOT NULL DEFAULT 0,
                    pinned INTEGER NOT NULL DEFAULT 0,
                    list_position TEXT,
                    folder_list_position TEXT
                )
            """)
            try db.execute(sql: """
                CREATE TABLE smart_folders (
                    id TEXT PRIMARY KEY,
                    sd_id TEXT NOT NULL,
                    name TEXT NOT NULL,
                    icon TEXT NOT NULL DEFAULT 'folder',
                    filter_json TEXT NOT NULL DEFAULT '{}',
                    sort_json TEXT NOT NULL DEFAULT '{}',
                    created INTEGER NOT NULL DEFAULT 0,
                    modified INTEGER NOT NULL DEFAULT 0,
                    deleted INTEGER NOT NULL DEFAULT 0,
                    sort_order INTEGER NOT NULL DEFAULT 0
                )
            """)
            try db.execute(sql: """
                CREATE TABLE tasks (
                    note_id TEXT PRIMARY KEY,
                    project_id TEXT NOT NULL DEFAULT '',
                    state_id TEXT NOT NULL DEFAULT '',
                    type_id TEXT,
                    priority INTEGER NOT NULL DEFAULT 3,
                    parent_task_id TEXT,
                    assignee_id TEXT,
                    position TEXT,
                    list_position TEXT,
                    slug_short TEXT,
                    slug_full TEXT,
                    child_count INTEGER NOT NULL DEFAULT 0,
                    blocker_count INTEGER NOT NULL DEFAULT 0,
                    discovered_from_count INTEGER NOT NULL DEFAULT 0,
                    created INTEGER NOT NULL DEFAULT 0,
                    modified INTEGER NOT NULL DEFAULT 0,
                    has_description INTEGER NOT NULL DEFAULT 0
                )
            """)
            try db.execute(sql: """
                INSERT INTO smart_folders (id, sd_id, name, icon, filter_json, sort_json, deleted, sort_order)
                VALUES ('sf1', 'sd1', 'My Tasks', 'star',
                        '{"version":1,"itemTypes":["task"],"combineMode":"and"}',
                        '{"field":"modified","direction":"desc"}',
                        0, 0)
            """)
            try db.execute(sql: """
                INSERT INTO smart_folders (id, sd_id, name, icon, filter_json, sort_json, deleted, sort_order)
                VALUES ('sf2', 'sd1', 'All Notes', 'folder',
                        '{"version":1,"itemTypes":["note"],"combineMode":"and"}',
                        '{"field":"modified","direction":"desc"}',
                        0, 1)
            """)
        }
        pool.releaseMemory()
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: tempDir)
        try super.tearDownWithError()
    }

    // MARK: - SmartFolderEntity

    func testEntityProperties() {
        let entity = SmartFolderEntity(id: "sf1", name: "My Tasks", icon: "star")
        XCTAssertEqual(entity.id, "sf1")
        XCTAssertEqual(entity.name, "My Tasks")
        XCTAssertEqual(entity.icon, "star")
    }

    // MARK: - SmartFolderIntentQuery

    func testQueryFetchesEntitiesFromDatabase() throws {
        let query = SmartFolderIntentQuery()
        let entities = try query.fetchEntities(from: dbURL)
        XCTAssertEqual(entities.count, 2)
        XCTAssertEqual(entities[0].id, "sf1")
        XCTAssertEqual(entities[0].name, "My Tasks")
        XCTAssertEqual(entities[1].id, "sf2")
        XCTAssertEqual(entities[1].name, "All Notes")
    }

    func testQueryExcludesDeletedFolders() throws {
        let pool = try DatabasePool(path: dbURL.path)
        try pool.write { db in
            try db.execute(sql: "UPDATE smart_folders SET deleted = 1 WHERE id = 'sf1'")
        }
        pool.releaseMemory()

        let query = SmartFolderIntentQuery()
        let entities = try query.fetchEntities(from: dbURL)
        XCTAssertEqual(entities.count, 1)
        XCTAssertEqual(entities[0].id, "sf2")
    }

    func testQueryThrowsForMissingDatabase() {
        let missingURL = tempDir.appendingPathComponent("nonexistent.db")
        let query = SmartFolderIntentQuery()
        XCTAssertThrowsError(try query.fetchEntities(from: missingURL))
    }
}
