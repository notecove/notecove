import XCTest
@testable import NoteCove
import GRDB

/// Tests for iOS folder/project listing performance fixes (NOTE-b4j)
@MainActor
final class PerformanceFixTests: XCTestCase {
    var testDatabaseURL: URL!

    override func setUpWithError() throws {
        let tempDir = FileManager.default.temporaryDirectory
        testDatabaseURL = tempDir.appendingPathComponent("test-perf-\(UUID().uuidString).sqlite")
        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)
    }

    override func tearDownWithError() throws {
        if let url = testDatabaseURL {
            try? FileManager.default.removeItem(at: url)
        }
    }

    // MARK: - Pure Swift Recently Deleted Helpers

    func testIsRecentlyDeletedFolderSimple() {
        XCTAssertTrue(SharedUtilitiesBridge.isRecentlyDeletedFolderPureSwift(folderId: "recently-deleted"))
    }

    func testIsRecentlyDeletedFolderWithSdId() {
        XCTAssertTrue(SharedUtilitiesBridge.isRecentlyDeletedFolderPureSwift(folderId: "recently-deleted:sd-123"))
    }

    func testIsRecentlyDeletedFolderRegularFolder() {
        XCTAssertFalse(SharedUtilitiesBridge.isRecentlyDeletedFolderPureSwift(folderId: "folder-abc"))
    }

    func testIsRecentlyDeletedFolderEmptyString() {
        XCTAssertFalse(SharedUtilitiesBridge.isRecentlyDeletedFolderPureSwift(folderId: ""))
    }

    func testGetRecentlyDeletedFolderIdNoSd() {
        XCTAssertEqual(
            SharedUtilitiesBridge.getRecentlyDeletedFolderIdPureSwift(sdId: nil),
            "recently-deleted"
        )
    }

    func testGetRecentlyDeletedFolderIdWithSd() {
        XCTAssertEqual(
            SharedUtilitiesBridge.getRecentlyDeletedFolderIdPureSwift(sdId: "sd-123"),
            "recently-deleted:sd-123"
        )
    }

    // MARK: - countDeletedNotes

    func testCountDeletedNotesEmpty() throws {
        let count = try DatabaseManager.shared.countDeletedNotes()
        XCTAssertEqual(count, 0)
    }

    func testCountDeletedNotesWithDeletedNotes() throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)

        // Insert 3 non-deleted notes and 2 deleted notes
        for i in 1...3 {
            try DatabaseManager.shared.upsertNote(NoteRecord(
                id: "note-\(i)", title: "Note \(i)", sdId: "sd-1", folderId: nil,
                created: now, modified: now, deleted: false, pinned: false,
                contentPreview: "", contentText: ""
            ))
        }
        for i in 4...5 {
            try DatabaseManager.shared.upsertNote(NoteRecord(
                id: "note-\(i)", title: "Deleted \(i)", sdId: "sd-1", folderId: nil,
                created: now, modified: now, deleted: true, pinned: false,
                contentPreview: "", contentText: ""
            ))
        }

        let count = try DatabaseManager.shared.countDeletedNotes()
        XCTAssertEqual(count, 2)
    }

    func testCountDeletedNotesExcludesTasks() throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)

        // First create a project so we can reference it
        let project = Project(
            id: "proj-1", sdId: "sd-1", name: "Test Project", slugPrefix: "TP",
            description: nil, defaultFolderId: nil, deleted: false, purged: false,
            createdAt: Date(), modifiedAt: Date(), order: 0,
            states: [StateConfig(id: "state-1", name: "Todo", color: "#ccc", isTerminal: false, sortOrder: 0)],
            types: [], boards: []
        )
        try DatabaseManager.shared.saveProject(project)

        // Insert a deleted note that is also a task
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "task-note-1", title: "Task Note", sdId: "sd-1", folderId: nil,
            created: now, modified: now, deleted: true, pinned: false,
            contentPreview: "", contentText: ""
        ))
        // Insert the task record linking to it (tasks PK is note_id)
        try DatabaseManager.shared.pool.write { db in
            try db.execute(sql: """
                INSERT INTO tasks (note_id, project_id, state_id, created, modified)
                VALUES (?, ?, ?, ?, ?)
            """, arguments: ["task-note-1", "proj-1", "state-1", now, now])
        }

        // Insert a deleted note that is NOT a task
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "note-1", title: "Regular Deleted", sdId: "sd-1", folderId: nil,
            created: now, modified: now, deleted: true, pinned: false,
            contentPreview: "", contentText: ""
        ))

        let count = try DatabaseManager.shared.countDeletedNotes()
        XCTAssertEqual(count, 1, "Should count only deleted notes, not deleted tasks")
    }

    // MARK: - Batch Project States/Types

    func testGetAllProjectStatesForMultipleProjects() throws {
        // Create two projects with different states
        let project1 = Project(
            id: "proj-1", sdId: "sd-1", name: "Project 1", slugPrefix: "P1",
            description: nil, defaultFolderId: nil, deleted: false, purged: false,
            createdAt: Date(), modifiedAt: Date(), order: 0,
            states: [
                StateConfig(id: "s1", name: "Todo", color: "#ccc", isTerminal: false, sortOrder: 0),
                StateConfig(id: "s2", name: "Done", color: "#0f0", isTerminal: true, sortOrder: 1),
            ],
            types: [], boards: []
        )
        let project2 = Project(
            id: "proj-2", sdId: "sd-1", name: "Project 2", slugPrefix: "P2",
            description: nil, defaultFolderId: nil, deleted: false, purged: false,
            createdAt: Date(), modifiedAt: Date(), order: 1,
            states: [
                StateConfig(id: "s3", name: "Open", color: "#00f", isTerminal: false, sortOrder: 0),
            ],
            types: [], boards: []
        )
        try DatabaseManager.shared.saveProject(project1)
        try DatabaseManager.shared.saveProject(project2)

        let statesByProject = try DatabaseManager.shared.getAllProjectStates(projectIds: ["proj-1", "proj-2"])

        XCTAssertEqual(statesByProject["proj-1"]?.count, 2)
        XCTAssertEqual(statesByProject["proj-2"]?.count, 1)
        XCTAssertEqual(statesByProject["proj-1"]?.first?.name, "Todo")
        XCTAssertEqual(statesByProject["proj-2"]?.first?.name, "Open")
    }

    func testGetAllProjectTypesForMultipleProjects() throws {
        let project1 = Project(
            id: "proj-1", sdId: "sd-1", name: "Project 1", slugPrefix: "P1",
            description: nil, defaultFolderId: nil, deleted: false, purged: false,
            createdAt: Date(), modifiedAt: Date(), order: 0,
            states: [],
            types: [
                TypeConfig(id: "t1", name: "Bug", icon: "bug", sortOrder: 0),
                TypeConfig(id: "t2", name: "Feature", icon: "star", sortOrder: 1),
            ],
            boards: []
        )
        let project2 = Project(
            id: "proj-2", sdId: "sd-1", name: "Project 2", slugPrefix: "P2",
            description: nil, defaultFolderId: nil, deleted: false, purged: false,
            createdAt: Date(), modifiedAt: Date(), order: 1,
            states: [],
            types: [
                TypeConfig(id: "t3", name: "Task", icon: "check", sortOrder: 0),
            ],
            boards: []
        )
        try DatabaseManager.shared.saveProject(project1)
        try DatabaseManager.shared.saveProject(project2)

        let typesByProject = try DatabaseManager.shared.getAllProjectTypes(projectIds: ["proj-1", "proj-2"])

        XCTAssertEqual(typesByProject["proj-1"]?.count, 2)
        XCTAssertEqual(typesByProject["proj-2"]?.count, 1)
        XCTAssertEqual(typesByProject["proj-1"]?.first?.name, "Bug")
    }

    func testGetAllProjectStatesEmptyIds() throws {
        let statesByProject = try DatabaseManager.shared.getAllProjectStates(projectIds: [])
        XCTAssertTrue(statesByProject.isEmpty)
    }

    // MARK: - fetchTagCounts

    func testFetchTagCountsEmpty() throws {
        let tagCounts = try DatabaseManager.shared.fetchTagCounts()
        XCTAssertTrue(tagCounts.isEmpty)
    }

    func testFetchTagCountsWithTags() throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        let db = DatabaseManager.shared

        // Insert notes
        try db.upsertNote(NoteRecord(
            id: "note-1", title: "Note 1", sdId: "sd-1", folderId: nil,
            created: now, modified: now, deleted: false, pinned: false,
            contentPreview: "", contentText: ""
        ))
        try db.upsertNote(NoteRecord(
            id: "note-2", title: "Note 2", sdId: "sd-1", folderId: nil,
            created: now, modified: now, deleted: false, pinned: false,
            contentPreview: "", contentText: ""
        ))

        // Insert tags and associations
        try db.pool.write { database in
            try database.execute(sql: "INSERT INTO tags (id, name) VALUES (?, ?)", arguments: ["tag-1", "work"])
            try database.execute(sql: "INSERT INTO tags (id, name) VALUES (?, ?)", arguments: ["tag-2", "personal"])
            try database.execute(sql: "INSERT INTO note_tags (note_id, tag_id) VALUES (?, ?)", arguments: ["note-1", "tag-1"])
            try database.execute(sql: "INSERT INTO note_tags (note_id, tag_id) VALUES (?, ?)", arguments: ["note-2", "tag-1"])
            try database.execute(sql: "INSERT INTO note_tags (note_id, tag_id) VALUES (?, ?)", arguments: ["note-2", "tag-2"])
        }

        let tagCounts = try db.fetchTagCounts()

        XCTAssertEqual(tagCounts.count, 2)
        // Sorted by count descending, then name ascending
        XCTAssertEqual(tagCounts[0].name, "work")
        XCTAssertEqual(tagCounts[0].count, 2)
        XCTAssertEqual(tagCounts[1].name, "personal")
        XCTAssertEqual(tagCounts[1].count, 1)
    }

    func testFetchTagCountsExcludesDeletedNotes() throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        let db = DatabaseManager.shared

        // One non-deleted note and one deleted note, both with same tag
        try db.upsertNote(NoteRecord(
            id: "note-1", title: "Active", sdId: "sd-1", folderId: nil,
            created: now, modified: now, deleted: false, pinned: false,
            contentPreview: "", contentText: ""
        ))
        try db.upsertNote(NoteRecord(
            id: "note-2", title: "Deleted", sdId: "sd-1", folderId: nil,
            created: now, modified: now, deleted: true, pinned: false,
            contentPreview: "", contentText: ""
        ))

        try db.pool.write { database in
            try database.execute(sql: "INSERT INTO tags (id, name) VALUES (?, ?)", arguments: ["tag-1", "work"])
            try database.execute(sql: "INSERT INTO note_tags (note_id, tag_id) VALUES (?, ?)", arguments: ["note-1", "tag-1"])
            try database.execute(sql: "INSERT INTO note_tags (note_id, tag_id) VALUES (?, ?)", arguments: ["note-2", "tag-1"])
        }

        let tagCounts = try db.fetchTagCounts()

        XCTAssertEqual(tagCounts.count, 1)
        XCTAssertEqual(tagCounts[0].name, "work")
        XCTAssertEqual(tagCounts[0].count, 1, "Should only count non-deleted notes")
    }
}
