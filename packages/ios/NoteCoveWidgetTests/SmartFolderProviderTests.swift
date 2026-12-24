import XCTest
import GRDB
@testable import NoteCoveWidget

/// Tests for SmartFolderEntry construction and WidgetDatabaseReader widget item fetching.
final class SmartFolderProviderTests: XCTestCase {

    var tempDir: URL!
    var dbURL: URL!

    override func setUpWithError() throws {
        try super.setUpWithError()
        tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("SmartFolderProviderTests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        dbURL = tempDir.appendingPathComponent("notecove.db")

        let pool = try DatabasePool(path: dbURL.path)
        try pool.write { db in
            try db.execute(sql: """
                CREATE TABLE notes (
                    id TEXT PRIMARY KEY, sd_id TEXT NOT NULL,
                    title TEXT NOT NULL DEFAULT '', folder_id TEXT,
                    content_preview TEXT, content_text TEXT,
                    created INTEGER NOT NULL DEFAULT 0,
                    modified INTEGER NOT NULL DEFAULT 0,
                    deleted INTEGER NOT NULL DEFAULT 0,
                    pinned INTEGER NOT NULL DEFAULT 0,
                    list_position TEXT, folder_list_position TEXT
                )
            """)
            try db.execute(sql: """
                CREATE TABLE tasks (
                    note_id TEXT PRIMARY KEY,
                    project_id TEXT NOT NULL DEFAULT '',
                    state_id TEXT NOT NULL DEFAULT '',
                    type_id TEXT, priority INTEGER NOT NULL DEFAULT 3,
                    parent_task_id TEXT, assignee_id TEXT,
                    position TEXT, list_position TEXT,
                    slug_short TEXT, slug_full TEXT,
                    child_count INTEGER NOT NULL DEFAULT 0,
                    blocker_count INTEGER NOT NULL DEFAULT 0,
                    discovered_from_count INTEGER NOT NULL DEFAULT 0,
                    created INTEGER NOT NULL DEFAULT 0,
                    modified INTEGER NOT NULL DEFAULT 0,
                    has_description INTEGER NOT NULL DEFAULT 0
                )
            """)
            try db.execute(sql: """
                CREATE TABLE smart_folders (
                    id TEXT PRIMARY KEY, sd_id TEXT NOT NULL,
                    name TEXT NOT NULL, icon TEXT NOT NULL DEFAULT 'folder',
                    filter_json TEXT NOT NULL DEFAULT '{}',
                    sort_json TEXT NOT NULL DEFAULT '{}',
                    created INTEGER NOT NULL DEFAULT 0,
                    modified INTEGER NOT NULL DEFAULT 0,
                    deleted INTEGER NOT NULL DEFAULT 0,
                    sort_order INTEGER NOT NULL DEFAULT 0
                )
            """)
            try db.execute(sql: """
                CREATE TABLE project_states (
                    id TEXT NOT NULL, project_id TEXT NOT NULL,
                    name TEXT NOT NULL, color TEXT NOT NULL DEFAULT '#888888',
                    is_terminal INTEGER NOT NULL DEFAULT 0,
                    sort_order INTEGER NOT NULL DEFAULT 0,
                    PRIMARY KEY (id, project_id)
                )
            """)
            try db.execute(sql: """
                CREATE TABLE tags (id TEXT PRIMARY KEY, sd_id TEXT NOT NULL, name TEXT NOT NULL)
            """)
            try db.execute(sql: """
                CREATE TABLE note_tags (note_id TEXT NOT NULL, tag_id TEXT NOT NULL, PRIMARY KEY (note_id, tag_id))
            """)
            try db.execute(sql: """
                CREATE VIRTUAL TABLE notes_fts USING fts5(
                    id UNINDEXED, title, content_text,
                    content=notes, content_rowid=rowid
                )
            """)

            // Smart folder: all items from sd1
            try db.execute(sql: """
                INSERT INTO smart_folders VALUES
                ('sf1','sd1','My Work','star',
                 '{"version":1,"itemTypes":["note","task"],"combineMode":"and"}',
                 '{"field":"modified","direction":"desc"}',0,0,0,0)
            """)

            // A plain note
            try db.execute(sql: """
                INSERT INTO notes (id, sd_id, title, content_preview, content_text, created, modified, deleted)
                VALUES ('n1','sd1','Meeting Notes','Discussed roadmap','',1000,2000,0)
            """)

            // A task note + task record
            try db.execute(sql: """
                INSERT INTO notes (id, sd_id, title, content_preview, content_text, created, modified, deleted)
                VALUES ('t1','sd1','Fix login bug','Reproduce on staging','',1000,3000,0)
            """)
            try db.execute(sql: """
                INSERT INTO tasks (note_id, project_id, state_id, slug_short, slug_full)
                VALUES ('t1','proj1','state1','TSK-1','TSK-1:t1')
            """)

            // Project state with a color
            try db.execute(sql: """
                INSERT INTO project_states (id, project_id, name, color, is_terminal, sort_order)
                VALUES ('state1','proj1','In Progress','#3B82F6',0,1)
            """)
        }
        pool.releaseMemory()
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: tempDir)
        try super.tearDownWithError()
    }

    // MARK: - fetchOrderedWidgetItems

    func testFetchOrderedWidgetItemsReturnsBothKinds() throws {
        let reader = try WidgetDatabaseReader(databaseURL: dbURL)
        let record = try reader.fetchSmartFolders().first!
        let items = try reader.fetchOrderedWidgetItems(for: record, maxItems: 10)
        XCTAssertEqual(items.count, 2)
        // One note and one task
        let noteItems = items.filter { if case .note = $0.kind { return true }; return false }
        let taskItems = items.filter { if case .task = $0.kind { return true }; return false }
        XCTAssertEqual(noteItems.count, 1)
        XCTAssertEqual(taskItems.count, 1)
    }

    func testFetchOrderedWidgetItemsRespectsMaxItems() throws {
        let reader = try WidgetDatabaseReader(databaseURL: dbURL)
        let record = try reader.fetchSmartFolders().first!
        let items = try reader.fetchOrderedWidgetItems(for: record, maxItems: 1)
        XCTAssertEqual(items.count, 1)
    }

    func testTaskItemIncludesStateColor() throws {
        let reader = try WidgetDatabaseReader(databaseURL: dbURL)
        let record = try reader.fetchSmartFolders().first!
        let items = try reader.fetchOrderedWidgetItems(for: record, maxItems: 10)
        let taskItem = items.first { if case .task = $0.kind { return true }; return false }
        guard let taskItem else { return XCTFail("No task item") }
        if case .task(let color, _) = taskItem.kind {
            XCTAssertEqual(color, "#3B82F6")
        } else {
            XCTFail("Expected task kind")
        }
    }

    func testNoteItemIncludesPreview() throws {
        let reader = try WidgetDatabaseReader(databaseURL: dbURL)
        let record = try reader.fetchSmartFolders().first!
        let items = try reader.fetchOrderedWidgetItems(for: record, maxItems: 10)
        let noteItem = items.first { if case .note = $0.kind { return true }; return false }
        guard let noteItem else { return XCTFail("No note item") }
        XCTAssertEqual(noteItem.preview, "Discussed roadmap")
    }

    // MARK: - maxItems(for:showTitle:)

    private let provider = SmartFolderProvider()

    func testMaxItemsSmallWithTitle() {
        XCTAssertEqual(provider.maxItems(for: .systemSmall, showTitle: true), 2)
    }

    func testMaxItemsSmallWithoutTitle() {
        XCTAssertEqual(provider.maxItems(for: .systemSmall, showTitle: false), 3)
    }

    func testMaxItemsMediumWithTitle() {
        XCTAssertEqual(provider.maxItems(for: .systemMedium, showTitle: true), 2)
    }

    func testMaxItemsMediumWithoutTitle() {
        XCTAssertEqual(provider.maxItems(for: .systemMedium, showTitle: false), 3)
    }

    func testMaxItemsLargeWithTitle() {
        XCTAssertEqual(provider.maxItems(for: .systemLarge, showTitle: true), 6)
    }

    func testMaxItemsLargeWithoutTitle() {
        XCTAssertEqual(provider.maxItems(for: .systemLarge, showTitle: false), 7)
    }

    func testMaxItemsExtraLargeWithTitle() {
        XCTAssertEqual(provider.maxItems(for: .systemExtraLarge, showTitle: true), 6)
    }

    func testMaxItemsExtraLargeWithoutTitle() {
        XCTAssertEqual(provider.maxItems(for: .systemExtraLarge, showTitle: false), 7)
    }

    func testMaxItemsAccessoryRectangularUnchanged() {
        XCTAssertEqual(provider.maxItems(for: .accessoryRectangular, showTitle: true), 2)
        XCTAssertEqual(provider.maxItems(for: .accessoryRectangular, showTitle: false), 2)
    }

    // MARK: - SmartFolderEntry

    func testEntryHasCorrectFolderName() throws {
        let reader = try WidgetDatabaseReader(databaseURL: dbURL)
        let record = try reader.fetchSmartFolders().first!
        let items = try reader.fetchOrderedWidgetItems(for: record, maxItems: 5)
        let entry = SmartFolderEntry(
            date: Date(),
            configuration: SmartFolderWidgetIntent(),
            folderName: record.name,
            folderIcon: record.icon,
            items: items,
            smartFolderId: record.id
        )
        XCTAssertEqual(entry.folderName, "My Work")
        XCTAssertEqual(entry.folderIcon, "star")
        XCTAssertEqual(entry.items.count, 2)
    }
}
