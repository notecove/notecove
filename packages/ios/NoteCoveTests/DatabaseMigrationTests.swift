import XCTest
@testable import NoteCove
import GRDB

/// Tests for database migration correctness.
/// These tests simulate specific migration scenarios to catch
/// reconstruction bugs where columns may be inadvertently dropped.
@MainActor
final class DatabaseMigrationTests: XCTestCase {

    // MARK: - v19: Projects unique constraint reconstruction

    /// Simulates the retroactive v19 scenario:
    /// a user whose projects table already has sort_order (from v21)
    /// has v19 applied. The reconstruction must preserve sort_order.
    func testV19PreservesSortOrderWhenPresent() throws {
        let dbQueue = try DatabaseQueue()

        try dbQueue.write { db in
            // Create projects table WITH sort_order (as it exists post-v21)
            try db.execute(sql: """
                CREATE TABLE projects (
                    id TEXT PRIMARY KEY NOT NULL,
                    sd_id TEXT NOT NULL,
                    name TEXT NOT NULL,
                    slug_prefix TEXT NOT NULL,
                    description TEXT,
                    default_folder_id TEXT,
                    deleted INTEGER NOT NULL DEFAULT 0,
                    purged INTEGER NOT NULL DEFAULT 0,
                    created INTEGER NOT NULL,
                    modified INTEGER NOT NULL,
                    sort_order INTEGER NOT NULL DEFAULT 0
                )
            """)

            // Insert a row with a non-default sort_order value
            try db.execute(sql: """
                INSERT INTO projects (id, sd_id, name, slug_prefix, deleted, purged, created, modified, sort_order)
                VALUES ('p1', 'sd1', 'My Project', 'TST', 0, 0, 1000, 1000, 42)
            """)

            // Run v19 migration (adds UNIQUE constraint via reconstruction)
            try DatabaseManager.shared.addProjectsUniqueConstraint(in: db)

            // sort_order column must survive the reconstruction
            let columns = try db.columns(in: "projects").map(\.name)
            XCTAssertTrue(columns.contains("sort_order"),
                "sort_order column must be preserved after v19 reconstruction")

            // sort_order value must be preserved
            let row = try Row.fetchOne(db, sql: "SELECT sort_order FROM projects WHERE id = 'p1'")
            XCTAssertEqual(row?["sort_order"] as? Int64, 42,
                "sort_order value must survive v19 reconstruction")

            // UNIQUE constraint must be present
            // Verify by attempting a duplicate insert — should throw
            XCTAssertThrowsError(
                try db.execute(sql: """
                    INSERT INTO projects (id, sd_id, name, slug_prefix, deleted, purged, created, modified, sort_order)
                    VALUES ('p2', 'sd1', 'Duplicate', 'TST', 0, 0, 2000, 2000, 0)
                """),
                "UNIQUE(sd_id, slug_prefix) constraint must be enforced after v19"
            )
        }
    }

    /// Verifies v19 still works correctly when sort_order is absent
    /// (the original forward-migration path where v19 runs before v21).
    func testV19WorksWhenSortOrderAbsent() throws {
        let dbQueue = try DatabaseQueue()

        try dbQueue.write { db in
            // Create projects table WITHOUT sort_order (pre-v21 state)
            try db.execute(sql: """
                CREATE TABLE projects (
                    id TEXT PRIMARY KEY NOT NULL,
                    sd_id TEXT NOT NULL,
                    name TEXT NOT NULL,
                    slug_prefix TEXT NOT NULL,
                    description TEXT,
                    default_folder_id TEXT,
                    deleted INTEGER NOT NULL DEFAULT 0,
                    purged INTEGER NOT NULL DEFAULT 0,
                    created INTEGER NOT NULL,
                    modified INTEGER NOT NULL
                )
            """)

            try db.execute(sql: """
                INSERT INTO projects (id, sd_id, name, slug_prefix, deleted, purged, created, modified)
                VALUES ('p1', 'sd1', 'My Project', 'TST', 0, 0, 1000, 1000)
            """)

            // Run v19 migration
            try DatabaseManager.shared.addProjectsUniqueConstraint(in: db)

            // All original columns must survive
            let columns = try db.columns(in: "projects").map(\.name)
            XCTAssertTrue(columns.contains("id"), "id column must survive")
            XCTAssertTrue(columns.contains("sd_id"), "sd_id column must survive")
            XCTAssertTrue(columns.contains("name"), "name column must survive")

            // sort_order should exist with default 0 (added by reconstruction)
            XCTAssertTrue(columns.contains("sort_order"),
                "sort_order should be present in reconstructed table with DEFAULT 0")

            // UNIQUE constraint must be present
            XCTAssertThrowsError(
                try db.execute(sql: """
                    INSERT INTO projects (id, sd_id, name, slug_prefix, deleted, purged, created, modified)
                    VALUES ('p2', 'sd1', 'Duplicate', 'TST', 0, 0, 2000, 2000)
                """),
                "UNIQUE(sd_id, slug_prefix) constraint must be enforced"
            )
        }
    }

    // MARK: - v23: Repair missing sort_order

    /// Verifies v23 adds sort_order to projects if it was corrupted/missing.
    func testV23AddsSortOrderWhenMissing() throws {
        let dbQueue = try DatabaseQueue()

        try dbQueue.write { db in
            // Simulate a projects table missing sort_order
            try db.execute(sql: """
                CREATE TABLE projects (
                    id TEXT PRIMARY KEY NOT NULL,
                    sd_id TEXT NOT NULL,
                    name TEXT NOT NULL,
                    slug_prefix TEXT NOT NULL,
                    description TEXT,
                    default_folder_id TEXT,
                    deleted INTEGER NOT NULL DEFAULT 0,
                    purged INTEGER NOT NULL DEFAULT 0,
                    created INTEGER NOT NULL,
                    modified INTEGER NOT NULL,
                    UNIQUE(sd_id, slug_prefix)
                )
            """)

            try db.execute(sql: """
                INSERT INTO projects (id, sd_id, name, slug_prefix, deleted, purged, created, modified)
                VALUES ('p1', 'sd1', 'My Project', 'TST', 0, 0, 1000, 1000)
            """)

            // Run v23 repair migration
            try DatabaseManager.shared.repairMissingProjectSortOrder(in: db)

            // sort_order must now exist
            let columns = try db.columns(in: "projects").map(\.name)
            XCTAssertTrue(columns.contains("sort_order"),
                "v23 must add sort_order column to projects when missing")

            // Existing row should have default value 0
            let row = try Row.fetchOne(db, sql: "SELECT sort_order FROM projects WHERE id = 'p1'")
            XCTAssertEqual(row?["sort_order"] as? Int64, 0,
                "Existing rows should have sort_order = 0 after repair")
        }
    }

    // MARK: - v25: note_folder_links table

    /// Verifies v25 creates the note_folder_links table with correct schema.
    func testV25CreatesNoteFolderLinksTable() throws {
        let dbQueue = try DatabaseQueue()

        try dbQueue.write { db in
            // Create prerequisite tables (foreign keys reference notes and folders)
            try db.execute(sql: """
                CREATE TABLE notes (
                    id TEXT PRIMARY KEY NOT NULL,
                    sd_id TEXT NOT NULL,
                    title TEXT NOT NULL,
                    deleted INTEGER NOT NULL DEFAULT 0,
                    purged INTEGER NOT NULL DEFAULT 0,
                    created INTEGER NOT NULL,
                    modified INTEGER NOT NULL
                )
            """)
            try db.execute(sql: """
                CREATE TABLE folders (
                    id TEXT PRIMARY KEY NOT NULL,
                    sd_id TEXT NOT NULL,
                    name TEXT NOT NULL,
                    deleted INTEGER NOT NULL DEFAULT 0,
                    purged INTEGER NOT NULL DEFAULT 0,
                    created INTEGER NOT NULL,
                    modified INTEGER NOT NULL
                )
            """)

            // Run v25 migration
            try DatabaseManager.shared.addNoteFolderLinksTable(in: db)

            // Table must exist
            let tables = try String.fetchAll(db, sql: "SELECT name FROM sqlite_master WHERE type='table'")
            XCTAssertTrue(tables.contains("note_folder_links"),
                "v25 must create note_folder_links table")

            // Correct columns must be present
            let columns = try db.columns(in: "note_folder_links").map(\.name)
            XCTAssertTrue(columns.contains("source_note_id"), "must have source_note_id column")
            XCTAssertTrue(columns.contains("target_folder_id"), "must have target_folder_id column")

            // Indexes must exist
            let indexes = try String.fetchAll(db, sql: "SELECT name FROM sqlite_master WHERE type='index'")
            XCTAssertTrue(indexes.contains("idx_note_folder_links_source"),
                "must create idx_note_folder_links_source index")
            XCTAssertTrue(indexes.contains("idx_note_folder_links_target"),
                "must create idx_note_folder_links_target index")

            // Primary key: duplicate (source, target) pair must be rejected
            try db.execute(sql: "INSERT INTO notes (id, sd_id, title, deleted, purged, created, modified) VALUES ('n1', 'sd1', 'Note', 0, 0, 1000, 1000)")
            try db.execute(sql: "INSERT INTO folders (id, sd_id, name, deleted, purged, created, modified) VALUES ('f1', 'sd1', 'Folder', 0, 0, 1000, 1000)")
            try db.execute(sql: "INSERT INTO note_folder_links (source_note_id, target_folder_id) VALUES ('n1', 'f1')")
            XCTAssertThrowsError(
                try db.execute(sql: "INSERT INTO note_folder_links (source_note_id, target_folder_id) VALUES ('n1', 'f1')"),
                "PRIMARY KEY (source_note_id, target_folder_id) must reject duplicates"
            )
        }
    }

    /// Verifies v25 is idempotent — does not fail if table already exists.
    func testV25IsIdempotentWhenTableAlreadyExists() throws {
        let dbQueue = try DatabaseQueue()

        try dbQueue.write { db in
            try db.execute(sql: """
                CREATE TABLE notes (
                    id TEXT PRIMARY KEY NOT NULL,
                    sd_id TEXT NOT NULL,
                    title TEXT NOT NULL,
                    deleted INTEGER NOT NULL DEFAULT 0,
                    purged INTEGER NOT NULL DEFAULT 0,
                    created INTEGER NOT NULL,
                    modified INTEGER NOT NULL
                )
            """)
            try db.execute(sql: """
                CREATE TABLE folders (
                    id TEXT PRIMARY KEY NOT NULL,
                    sd_id TEXT NOT NULL,
                    name TEXT NOT NULL,
                    deleted INTEGER NOT NULL DEFAULT 0,
                    purged INTEGER NOT NULL DEFAULT 0,
                    created INTEGER NOT NULL,
                    modified INTEGER NOT NULL
                )
            """)

            // Run migration twice — must not throw
            try DatabaseManager.shared.addNoteFolderLinksTable(in: db)
            XCTAssertNoThrow(
                try DatabaseManager.shared.addNoteFolderLinksTable(in: db),
                "v25 must be idempotent (CREATE TABLE IF NOT EXISTS)"
            )
        }
    }

    // MARK: - v23: Repair missing sort_order

    /// Verifies v23 is idempotent — does not fail if sort_order already exists.
    func testV23IsIdempotentWhenSortOrderPresent() throws {
        let dbQueue = try DatabaseQueue()

        try dbQueue.write { db in
            // projects table already has sort_order
            try db.execute(sql: """
                CREATE TABLE projects (
                    id TEXT PRIMARY KEY NOT NULL,
                    sd_id TEXT NOT NULL,
                    name TEXT NOT NULL,
                    slug_prefix TEXT NOT NULL,
                    description TEXT,
                    default_folder_id TEXT,
                    deleted INTEGER NOT NULL DEFAULT 0,
                    purged INTEGER NOT NULL DEFAULT 0,
                    created INTEGER NOT NULL,
                    modified INTEGER NOT NULL,
                    sort_order INTEGER NOT NULL DEFAULT 0,
                    UNIQUE(sd_id, slug_prefix)
                )
            """)

            try db.execute(sql: """
                INSERT INTO projects (id, sd_id, name, slug_prefix, deleted, purged, created, modified, sort_order)
                VALUES ('p1', 'sd1', 'My Project', 'TST', 0, 0, 1000, 1000, 7)
            """)

            // Must not throw
            XCTAssertNoThrow(
                try DatabaseManager.shared.repairMissingProjectSortOrder(in: db),
                "v23 must be idempotent when sort_order already exists"
            )

            // Value must be unchanged
            let row = try Row.fetchOne(db, sql: "SELECT sort_order FROM projects WHERE id = 'p1'")
            XCTAssertEqual(row?["sort_order"] as? Int64, 7,
                "Existing sort_order value must not be changed by v23 repair")
        }
    }

    // MARK: - v37: kanban_columns.sort_json (GH #54)

    func testV37AddsSortJsonToKanbanColumnsAndIsIdempotent() throws {
        let dbQueue = try DatabaseQueue()

        try dbQueue.write { db in
            try db.execute(sql: """
                CREATE TABLE kanban_columns (
                    id TEXT PRIMARY KEY NOT NULL,
                    board_id TEXT NOT NULL,
                    project_id TEXT NOT NULL,
                    name TEXT NOT NULL,
                    sort_order INTEGER NOT NULL DEFAULT 0,
                    color TEXT,
                    state_id TEXT,
                    filter_json TEXT
                )
            """)
            try db.execute(sql: "INSERT INTO kanban_columns (id, board_id, project_id, name) VALUES ('c1', 'b1', 'p1', 'Col')")

            try DatabaseManager.shared.addKanbanColumnSortJson(in: db)
            XCTAssertNoThrow(try DatabaseManager.shared.addKanbanColumnSortJson(in: db),
                "v37 must be idempotent")

            let columns = try db.columns(in: "kanban_columns").map(\.name)
            XCTAssertTrue(columns.contains("sort_json"))
            let existing = try String?.fetchOne(db, sql: "SELECT sort_json FROM kanban_columns WHERE id = 'c1'")
            XCTAssertNil(existing ?? nil, "existing columns default to no sort")
        }
    }
}
