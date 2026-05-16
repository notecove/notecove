import XCTest
import GRDB
@testable import NoteCoveWidget

/// Tests for WidgetProjectEntity and WidgetProjectQuery.
final class ProjectEntityTests: XCTestCase {

    var tempDir: URL!
    var dbURL: URL!

    override func setUpWithError() throws {
        try super.setUpWithError()
        tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("ProjectEntityTests-\(UUID().uuidString)", isDirectory: true)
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
            try db.execute(sql: """
                INSERT INTO projects (id, sd_id, name, slug_prefix, deleted, purged, sort_order)
                VALUES ('p1', 'sd1', 'My Project', 'MP', 0, 0, 0)
            """)
            try db.execute(sql: """
                INSERT INTO projects (id, sd_id, name, slug_prefix, deleted, purged, sort_order)
                VALUES ('p2', 'sd1', 'Other Project', 'OP', 0, 0, 1)
            """)
        }
        pool.releaseMemory()
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: tempDir)
        try super.tearDownWithError()
    }

    // MARK: - WidgetProjectEntity

    func testEntityProperties() {
        let entity = WidgetProjectEntity(id: "p1", name: "My Project")
        XCTAssertEqual(entity.id, "p1")
        XCTAssertEqual(entity.name, "My Project")
    }

    // MARK: - WidgetProjectQuery

    func testQueryFetchesEntitiesFromDatabase() throws {
        let query = WidgetProjectQuery()
        let entities = try query.fetchEntities(from: dbURL)
        XCTAssertEqual(entities.count, 2)
        XCTAssertEqual(entities[0].id, "p1")
        XCTAssertEqual(entities[0].name, "My Project")
        XCTAssertEqual(entities[1].id, "p2")
        XCTAssertEqual(entities[1].name, "Other Project")
    }

    func testQueryExcludesDeletedProjects() throws {
        let pool = try DatabasePool(path: dbURL.path)
        try pool.write { db in
            try db.execute(sql: "UPDATE projects SET deleted = 1 WHERE id = 'p1'")
        }
        pool.releaseMemory()

        let query = WidgetProjectQuery()
        let entities = try query.fetchEntities(from: dbURL)
        XCTAssertEqual(entities.count, 1)
        XCTAssertEqual(entities[0].id, "p2")
    }

    func testQueryThrowsForMissingDatabase() {
        let missingURL = tempDir.appendingPathComponent("nonexistent.db")
        let query = WidgetProjectQuery()
        XCTAssertThrowsError(try query.fetchEntities(from: missingURL))
    }
}
