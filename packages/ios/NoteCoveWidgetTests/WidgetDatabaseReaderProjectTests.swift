import XCTest
import GRDB
@testable import NoteCoveWidget

/// Tests for WidgetDatabaseReader.fetchProjects
final class WidgetDatabaseReaderProjectTests: XCTestCase {

    var tempDir: URL!
    var dbURL: URL!

    override func setUpWithError() throws {
        try super.setUpWithError()
        tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("WidgetDBProjectTests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        dbURL = tempDir.appendingPathComponent("notecove.db")

        let pool = try DatabasePool(path: dbURL.path)
        try pool.write { db in
            try db.execute(sql: """
                CREATE TABLE projects (
                    id TEXT PRIMARY KEY,
                    sd_id TEXT NOT NULL,
                    name TEXT NOT NULL,
                    slug_prefix TEXT NOT NULL DEFAULT '',
                    description TEXT,
                    default_folder_id TEXT,
                    deleted INTEGER NOT NULL DEFAULT 0,
                    purged INTEGER NOT NULL DEFAULT 0,
                    created INTEGER NOT NULL DEFAULT 0,
                    modified INTEGER NOT NULL DEFAULT 0,
                    sort_order INTEGER NOT NULL DEFAULT 0
                )
            """)
            // Active project
            try db.execute(sql: """
                INSERT INTO projects (id, sd_id, name, slug_prefix, deleted, purged, sort_order)
                VALUES ('p1', 'sd1', 'My Project', 'MP', 0, 0, 0)
            """)
            // Second project with higher sort_order
            try db.execute(sql: """
                INSERT INTO projects (id, sd_id, name, slug_prefix, deleted, purged, sort_order)
                VALUES ('p2', 'sd1', 'Other Project', 'OP', 0, 0, 1)
            """)
            // Deleted project — should not appear
            try db.execute(sql: """
                INSERT INTO projects (id, sd_id, name, slug_prefix, deleted, purged, sort_order)
                VALUES ('p3', 'sd1', 'Deleted Project', 'DP', 1, 0, 2)
            """)
            // Purged project — should not appear
            try db.execute(sql: """
                INSERT INTO projects (id, sd_id, name, slug_prefix, deleted, purged, sort_order)
                VALUES ('p4', 'sd1', 'Purged Project', 'PP', 0, 1, 3)
            """)
        }
        pool.releaseMemory()
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: tempDir)
        try super.tearDownWithError()
    }

    // MARK: - fetchProjects

    func testFetchProjectsReturnsActiveProjects() throws {
        let reader = try WidgetDatabaseReader(databaseURL: dbURL)
        let projects = try reader.fetchProjects()
        XCTAssertEqual(projects.count, 2)
    }

    func testFetchProjectsExcludesDeleted() throws {
        let reader = try WidgetDatabaseReader(databaseURL: dbURL)
        let projects = try reader.fetchProjects()
        XCTAssertFalse(projects.contains(where: { $0.id == "p3" }), "Deleted project should be excluded")
    }

    func testFetchProjectsExcludesPurged() throws {
        let reader = try WidgetDatabaseReader(databaseURL: dbURL)
        let projects = try reader.fetchProjects()
        XCTAssertFalse(projects.contains(where: { $0.id == "p4" }), "Purged project should be excluded")
    }

    func testFetchProjectsOrderedBySortOrder() throws {
        let reader = try WidgetDatabaseReader(databaseURL: dbURL)
        let projects = try reader.fetchProjects()
        XCTAssertEqual(projects[0].id, "p1")
        XCTAssertEqual(projects[1].id, "p2")
    }

    func testFetchProjectsReturnsCorrectName() throws {
        let reader = try WidgetDatabaseReader(databaseURL: dbURL)
        let projects = try reader.fetchProjects()
        XCTAssertEqual(projects[0].name, "My Project")
    }

    func testFetchProjectsReturnsEmptyWhenNoneExist() throws {
        // Clear all projects
        let pool = try DatabasePool(path: dbURL.path)
        try pool.write { db in
            try db.execute(sql: "DELETE FROM projects")
        }
        pool.releaseMemory()

        let reader = try WidgetDatabaseReader(databaseURL: dbURL)
        let projects = try reader.fetchProjects()
        XCTAssertEqual(projects.count, 0)
    }
}
