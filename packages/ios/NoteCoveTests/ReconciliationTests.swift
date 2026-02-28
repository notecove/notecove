import XCTest
@testable import NoteCove

@MainActor
final class ReconciliationTests: XCTestCase {
    var testDatabaseURL: URL!

    override func setUpWithError() throws {
        let tempDir = FileManager.default.temporaryDirectory
        testDatabaseURL = tempDir.appendingPathComponent("test-reconciliation-\(UUID().uuidString).sqlite")
        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)
    }

    override func tearDownWithError() throws {
        if let url = testDatabaseURL {
            try? FileManager.default.removeItem(at: url)
        }
    }

    // MARK: - getNoteIds Tests

    func testGetNoteIdsReturnsOnlyNonDeletedNotes() throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)

        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "note-1", title: "Active 1", sdId: "sd-1", folderId: nil,
            created: now, modified: now, deleted: false, pinned: false,
            contentPreview: "", contentText: ""
        ))
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "note-2", title: "Active 2", sdId: "sd-1", folderId: nil,
            created: now, modified: now, deleted: false, pinned: false,
            contentPreview: "", contentText: ""
        ))
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "note-3", title: "Deleted", sdId: "sd-1", folderId: nil,
            created: now, modified: now, deleted: true, pinned: false,
            contentPreview: "", contentText: ""
        ))

        let ids = try DatabaseManager.shared.getNoteIds(sdId: "sd-1")
        XCTAssertEqual(ids, Set(["note-1", "note-2"]))
    }

    func testGetNoteIdsReturnsEmptySetForNoNotes() throws {
        let ids = try DatabaseManager.shared.getNoteIds(sdId: "sd-1")
        XCTAssertTrue(ids.isEmpty)
    }

    func testGetNoteIdsFiltersBySdId() throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)

        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "note-1", title: "SD1 Note", sdId: "sd-1", folderId: nil,
            created: now, modified: now, deleted: false, pinned: false,
            contentPreview: "", contentText: ""
        ))
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "note-2", title: "SD2 Note", sdId: "sd-2", folderId: nil,
            created: now, modified: now, deleted: false, pinned: false,
            contentPreview: "", contentText: ""
        ))
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "note-3", title: "SD1 Note 2", sdId: "sd-1", folderId: nil,
            created: now, modified: now, deleted: false, pinned: false,
            contentPreview: "", contentText: ""
        ))

        let sd1Ids = try DatabaseManager.shared.getNoteIds(sdId: "sd-1")
        XCTAssertEqual(sd1Ids, Set(["note-1", "note-3"]))

        let sd2Ids = try DatabaseManager.shared.getNoteIds(sdId: "sd-2")
        XCTAssertEqual(sd2Ids, Set(["note-2"]))
    }

    func testGetTaskIdsReturnsOnlyNonDeletedTasks() throws {
        let now = Date()

        // Create project first (tasks have FK to projects)
        let project = Project(
            id: "proj-1", sdId: "sd-1", name: "Test Project",
            slugPrefix: "TST", createdAt: now, modifiedAt: now
        )
        try DatabaseManager.shared.saveProject(project)

        // Insert two tasks (saveTask auto-creates note records)
        let task1 = NCTask(
            id: "task-1", sdId: "sd-1", title: "Active Task",
            folderId: nil, projectId: "proj-1", stateId: "state-1",
            typeId: nil, priority: nil, color: nil, parentTaskId: nil,
            slugShort: "TSK-1", slugFull: "TSK-1:full",
            childCount: 0, blockerCount: 0, discoveredFromCount: 0,
            createdAt: now, modifiedAt: now
        )
        let task2 = NCTask(
            id: "task-2", sdId: "sd-1", title: "Another Task",
            folderId: nil, projectId: "proj-1", stateId: "state-1",
            typeId: nil, priority: nil, color: nil, parentTaskId: nil,
            slugShort: "TSK-2", slugFull: "TSK-2:full",
            childCount: 0, blockerCount: 0, discoveredFromCount: 0,
            createdAt: now, modifiedAt: now
        )

        try DatabaseManager.shared.saveTask(task1)
        try DatabaseManager.shared.saveTask(task2)

        // Soft-delete the note for task-2
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "task-2", title: "Another Task", sdId: "sd-1", folderId: nil,
            created: Int64(now.timeIntervalSince1970 * 1000),
            modified: Int64(now.timeIntervalSince1970 * 1000),
            deleted: true, pinned: false,
            contentPreview: "", contentText: ""
        ))

        let ids = try DatabaseManager.shared.getTaskIds()
        XCTAssertEqual(ids, Set(["task-1"]))
    }
}
