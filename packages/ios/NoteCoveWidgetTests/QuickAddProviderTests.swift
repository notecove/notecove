import XCTest
import GRDB
@testable import NoteCoveWidget

/// Tests for QuickAddEntry and QuickAddProvider.buildEntry.
final class QuickAddProviderTests: XCTestCase {

    var tempDir: URL!
    var dbURL: URL!

    override func setUpWithError() throws {
        try super.setUpWithError()
        tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("QuickAddProviderTests-\(UUID().uuidString)", isDirectory: true)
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
        }
        pool.releaseMemory()
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: tempDir)
        try super.tearDownWithError()
    }

    // MARK: - QuickAddEntry

    func testEntryHoldsProjectInfo() {
        let entry = QuickAddEntry(date: Date(), projectId: "p1", projectName: "My Project")
        XCTAssertEqual(entry.projectId, "p1")
        XCTAssertEqual(entry.projectName, "My Project")
    }

    func testEntryAllowsNilProjectInfo() {
        let entry = QuickAddEntry(date: Date(), projectId: nil, projectName: nil)
        XCTAssertNil(entry.projectId)
        XCTAssertNil(entry.projectName)
    }

    // MARK: - QuickAddProvider.buildEntry

    func testBuildEntryWithConfiguredProject() throws {
        var intent = QuickAddWidgetIntent()
        intent.project = WidgetProjectEntity(id: "p1", name: "My Project")

        let provider = QuickAddProvider()
        let entry = try provider.buildEntry(from: dbURL, intent: intent)
        XCTAssertEqual(entry.projectId, "p1")
        XCTAssertEqual(entry.projectName, "My Project")
    }

    func testBuildEntryWithNoProjectConfigured() throws {
        let intent = QuickAddWidgetIntent()  // project is nil

        let provider = QuickAddProvider()
        let entry = try provider.buildEntry(from: dbURL, intent: intent)
        XCTAssertNil(entry.projectId)
        XCTAssertNil(entry.projectName)
    }

    func testBuildEntryWithUnknownProjectId() throws {
        var intent = QuickAddWidgetIntent()
        intent.project = WidgetProjectEntity(id: "nonexistent", name: "Gone Project")

        let provider = QuickAddProvider()
        let entry = try provider.buildEntry(from: dbURL, intent: intent)
        // Unknown project: falls back to nil (widget shows unconfigured state)
        XCTAssertNil(entry.projectId)
        XCTAssertNil(entry.projectName)
    }
}
