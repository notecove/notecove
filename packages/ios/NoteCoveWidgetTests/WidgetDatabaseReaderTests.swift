import XCTest
import GRDB
@testable import NoteCoveWidget

/// Tests for WidgetDatabaseReader — the lightweight read-only DB accessor used by the widget.
final class WidgetDatabaseReaderTests: XCTestCase {

    var tempDir: URL!
    var dbURL: URL!

    override func setUpWithError() throws {
        try super.setUpWithError()
        tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("WidgetDBTests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        dbURL = tempDir.appendingPathComponent("notecove.db")

        // Create a minimal database with the smart_folders table and required schema
        let pool = try DatabasePool(path: dbURL.path)
        try pool.write { db in
            // Minimal schema needed by WidgetDatabaseReader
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
                CREATE TABLE tags (
                    id TEXT PRIMARY KEY,
                    sd_id TEXT NOT NULL,
                    name TEXT NOT NULL
                )
            """)
            try db.execute(sql: """
                CREATE TABLE note_tags (
                    note_id TEXT NOT NULL,
                    tag_id TEXT NOT NULL,
                    PRIMARY KEY (note_id, tag_id)
                )
            """)
            try db.execute(sql: """
                CREATE VIRTUAL TABLE notes_fts USING fts5(
                    id UNINDEXED,
                    title,
                    content_text,
                    content=notes,
                    content_rowid=rowid
                )
            """)
            // Insert a test smart folder
            try db.execute(sql: """
                INSERT INTO smart_folders (id, sd_id, name, icon, filter_json, sort_json, deleted, sort_order)
                VALUES ('sf1', 'sd1', 'My Tasks', 'star',
                        '{"version":1,"itemTypes":["task"],"combineMode":"and"}',
                        '{"field":"modified","direction":"desc"}',
                        0, 0)
            """)
            // Insert a test note (plain note, not task)
            try db.execute(sql: """
                INSERT INTO notes (id, sd_id, title, folder_id, content_preview, created, modified, deleted)
                VALUES ('n1', 'sd1', 'Test Note', NULL, 'Preview text', 0, 0, 0)
            """)
        }
        pool.releaseMemory()
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: tempDir)
        try super.tearDownWithError()
    }

    // MARK: - Initialization

    func testOpensDatabaseAtPath() throws {
        let reader = try WidgetDatabaseReader(databaseURL: dbURL)
        XCTAssertNotNil(reader)
    }

    func testThrowsWhenDatabaseMissing() {
        let missingURL = tempDir.appendingPathComponent("nonexistent.db")
        XCTAssertThrowsError(try WidgetDatabaseReader(databaseURL: missingURL))
    }

    // MARK: - Smart folder listing

    func testFetchSmartFoldersReturnsResults() throws {
        let reader = try WidgetDatabaseReader(databaseURL: dbURL)
        let folders = try reader.fetchSmartFolders()
        XCTAssertEqual(folders.count, 1)
        XCTAssertEqual(folders[0].id, "sf1")
        XCTAssertEqual(folders[0].name, "My Tasks")
    }

    func testFetchSmartFoldersExcludesDeleted() throws {
        // Mark the folder as deleted
        let pool = try DatabasePool(path: dbURL.path)
        try pool.write { db in
            try db.execute(sql: "UPDATE smart_folders SET deleted = 1 WHERE id = 'sf1'")
        }
        pool.releaseMemory()

        let reader = try WidgetDatabaseReader(databaseURL: dbURL)
        let folders = try reader.fetchSmartFolders()
        XCTAssertEqual(folders.count, 0)
    }

    // MARK: - Smart folder query

    func testExecuteSmartFolderQueryReturnsItems() throws {
        let reader = try WidgetDatabaseReader(databaseURL: dbURL)
        let folders = try reader.fetchSmartFolders()
        guard let folder = folders.first else { return XCTFail("No smart folders") }
        // Query with an empty-match filter (itemTypes=task, but no tasks exist) should return 0
        let items = try reader.fetchSmartFolderItems(record: folder)
        // No tasks in the DB, so result should be empty (the filter is for tasks only)
        XCTAssertEqual(items.notes.count + items.tasks.count, 0)
    }
}
