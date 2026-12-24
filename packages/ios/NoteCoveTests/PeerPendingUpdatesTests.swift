import XCTest
@testable import NoteCove
import GRDB

/// Tests for DatabaseManager peer_pending_updates operations.
@MainActor
final class PeerPendingUpdatesTests: XCTestCase {
    var testDatabaseURL: URL!

    override func setUpWithError() throws {
        let tempDir = FileManager.default.temporaryDirectory
        testDatabaseURL = tempDir.appendingPathComponent("test-peer-pending-\(UUID().uuidString).sqlite")
        DatabaseManager.shared.reset()
        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)
    }

    override func tearDownWithError() throws {
        DatabaseManager.shared.reset()
        if let url = testDatabaseURL {
            try? FileManager.default.removeItem(at: url)
        }
    }

    // MARK: - Helpers

    private func insertRow(
        id: String,
        itemId: String = "note-abc",
        itemType: String = "note",
        senderInstanceId: String = "inst-xyz",
        senderSequence: Int64 = 5
    ) throws {
        let record = PeerPendingUpdateRecord(
            id: id,
            itemId: itemId,
            itemType: itemType,
            senderInstanceId: senderInstanceId,
            senderSequence: senderSequence,
            updateData: Data([1, 2, 3]),
            receivedAt: 1000000
        )
        try DatabaseManager.shared.pool.write { db in
            try record.insert(db)
        }
    }

    private func rowCount() throws -> Int {
        try DatabaseManager.shared.pool.read { db in
            try Int.fetchOne(db, sql: "SELECT COUNT(*) FROM peer_pending_updates") ?? 0
        }
    }

    private func rowsForItem(itemId: String, itemType: String) throws -> [PeerPendingUpdateRecord] {
        try DatabaseManager.shared.pool.read { db in
            try PeerPendingUpdateRecord
                .filter(PeerPendingUpdateRecord.Columns.itemId == itemId)
                .filter(PeerPendingUpdateRecord.Columns.itemType == itemType)
                .fetchAll(db)
        }
    }

    // MARK: - deletePeerPendingUpdates

    func testDeletePeerPendingUpdatesDeletesRowsUpToSequence() throws {
        try insertRow(id: "r1", senderSequence: 1)
        try insertRow(id: "r3", senderSequence: 3)
        try insertRow(id: "r5", senderSequence: 5)

        try DatabaseManager.shared.deletePeerPendingUpdates(
            itemId: "note-abc",
            itemType: "note",
            senderInstanceId: "inst-xyz",
            senderSequence: 3
        )

        let remaining = try rowsForItem(itemId: "note-abc", itemType: "note")
            .filter { $0.senderInstanceId == "inst-xyz" }
        XCTAssertEqual(remaining.map { $0.senderSequence }.sorted(), [5])
    }

    func testDeletePeerPendingUpdatesDoesNotDeleteDifferentSender() throws {
        try insertRow(id: "r1", senderInstanceId: "inst-a", senderSequence: 1)
        try insertRow(id: "r2", senderInstanceId: "inst-b", senderSequence: 1)

        try DatabaseManager.shared.deletePeerPendingUpdates(
            itemId: "note-abc",
            itemType: "note",
            senderInstanceId: "inst-a",
            senderSequence: 10
        )

        let remaining = try rowsForItem(itemId: "note-abc", itemType: "note")
            .filter { $0.senderInstanceId == "inst-b" }
        XCTAssertEqual(remaining.count, 1)
    }

    func testDeletePeerPendingUpdatesDoesNotDeleteDifferentItem() throws {
        try insertRow(id: "r1", itemId: "note-abc")
        try insertRow(id: "r2", itemId: "note-other")

        try DatabaseManager.shared.deletePeerPendingUpdates(
            itemId: "note-abc",
            itemType: "note",
            senderInstanceId: "inst-xyz",
            senderSequence: 10
        )

        let remaining = try rowsForItem(itemId: "note-other", itemType: "note")
        XCTAssertEqual(remaining.count, 1)
    }

    func testDeletePeerPendingUpdatesIsNoOpWhenThresholdBelowAllSequences() throws {
        try insertRow(id: "r1", senderSequence: 5)

        try DatabaseManager.shared.deletePeerPendingUpdates(
            itemId: "note-abc",
            itemType: "note",
            senderInstanceId: "inst-xyz",
            senderSequence: 4
        )

        XCTAssertEqual(try rowCount(), 1)
    }

    // MARK: - getAllPeerPendingGroups

    func testGetAllPeerPendingGroupsReturnsEmptyWhenTableEmpty() throws {
        let groups = try DatabaseManager.shared.getAllPeerPendingGroups()
        XCTAssertTrue(groups.isEmpty)
    }

    func testGetAllPeerPendingGroupsReturnsOneGroupPerDistinctTuple() throws {
        // Two rows for the same group
        try insertRow(id: "r1", senderSequence: 1)
        try insertRow(id: "r2", senderSequence: 2)
        // A different group (different sender)
        try insertRow(id: "r3", senderInstanceId: "inst-other", senderSequence: 1)

        let groups = try DatabaseManager.shared.getAllPeerPendingGroups()
        XCTAssertEqual(groups.count, 2)
        let senders = groups.map { $0.senderInstanceId }.sorted()
        XCTAssertEqual(senders, ["inst-other", "inst-xyz"])
    }

    func testGetAllPeerPendingGroupsReturnsCorrectFields() throws {
        try insertRow(id: "r1")

        let groups = try DatabaseManager.shared.getAllPeerPendingGroups()
        XCTAssertEqual(groups.count, 1)
        XCTAssertEqual(groups[0].itemId, "note-abc")
        XCTAssertEqual(groups[0].itemType, "note")
        XCTAssertEqual(groups[0].senderInstanceId, "inst-xyz")
    }

    func testGetAllPeerPendingGroupsGroupsAcrossDifferentItemTypes() throws {
        try insertRow(id: "n1", itemId: "item-1", itemType: "note")
        try insertRow(id: "t1", itemId: "item-1", itemType: "task")

        let groups = try DatabaseManager.shared.getAllPeerPendingGroups()
        XCTAssertEqual(groups.count, 2)
        let types = groups.map { $0.itemType }.sorted()
        XCTAssertEqual(types, ["note", "task"])
    }

    // MARK: - cleanupPeerPendingUpdates helper (BackgroundSyncService)

    func testCleanupPeerPendingUpdatesDeletesRemoteRows() throws {
        // Insert a row for a remote sender
        try insertRow(id: "r1", senderInstanceId: "remote-inst", senderSequence: 5)

        let vectorClock: [String: [String: Any]] = [
            "remote-inst": ["sequence": 5, "offset": 100, "file": "test.crdtlog"]
        ]

        // cleanupPeerPendingUpdates is the internal helper on BackgroundSyncService
        BackgroundSyncService.shared.cleanupPeerPendingUpdates(
            itemId: "note-abc",
            itemType: "note",
            vectorClock: vectorClock
        )

        let remaining = try rowsForItem(itemId: "note-abc", itemType: "note")
        XCTAssertEqual(remaining.count, 0, "Remote instance rows should be deleted")
    }

    func testCleanupPeerPendingUpdatesSkipsLocalInstance() throws {
        let localId = InstanceID.shared.id
        try insertRow(id: "r1", senderInstanceId: localId, senderSequence: 5)

        let vectorClock: [String: [String: Any]] = [
            localId: ["sequence": 5, "offset": 100, "file": "test.crdtlog"]
        ]

        BackgroundSyncService.shared.cleanupPeerPendingUpdates(
            itemId: "note-abc",
            itemType: "note",
            vectorClock: vectorClock
        )

        // Local instance rows must NOT be deleted
        let remaining = try rowsForItem(itemId: "note-abc", itemType: "note")
        XCTAssertEqual(remaining.count, 1, "Local instance rows must not be deleted")
    }

    func testCleanupPeerPendingUpdatesHandlesEmptyVectorClock() throws {
        try insertRow(id: "r1", senderInstanceId: "remote-inst", senderSequence: 5)

        BackgroundSyncService.shared.cleanupPeerPendingUpdates(
            itemId: "note-abc",
            itemType: "note",
            vectorClock: [:]
        )

        let remaining = try rowsForItem(itemId: "note-abc", itemType: "note")
        XCTAssertEqual(remaining.count, 1, "No deletions when vector clock is empty")
    }

    // MARK: - runStartupSweep (BackgroundSyncService)

    private func vcJson(_ sequence: Int) -> String {
        "{\"remote-inst\":{\"sequence\":\(sequence),\"offset\":0,\"file\":\"test.crdtlog\"}}"
    }

    func testRunStartupSweepCleansUpFolderRows() throws {
        let sdId = "sd-folder-sweep"
        try insertRow(id: "f1", itemId: sdId, itemType: "folder", senderInstanceId: "remote-inst", senderSequence: 3)

        // Store a folder sync state with vector clock that covers sequence 3
        let record = FolderSyncStateRecord(
            sdId: sdId,
            vectorClock: vcJson(3),
            documentState: Data(),
            updatedAt: 1000
        )
        try DatabaseManager.shared.pool.write { db in try record.insert(db) }

        BackgroundSyncService.shared.runStartupSweep()

        let remaining = try rowsForItem(itemId: sdId, itemType: "folder")
        XCTAssertEqual(remaining.count, 0, "Folder rows covered by sync state should be deleted")
    }

    func testRunStartupSweepCleansUpProjectRows() throws {
        let sdId = "sd-project-sweep"
        try insertRow(id: "p1", itemId: sdId, itemType: "project", senderInstanceId: "remote-inst", senderSequence: 7)

        let record = ProjectsSyncStateRecord(
            sdId: sdId,
            vectorClock: vcJson(7),
            documentState: Data(),
            updatedAt: 1000
        )
        try DatabaseManager.shared.pool.write { db in try record.insert(db) }

        BackgroundSyncService.shared.runStartupSweep()

        let remaining = try rowsForItem(itemId: sdId, itemType: "project")
        XCTAssertEqual(remaining.count, 0, "Project rows covered by sync state should be deleted")
    }

    func testRunStartupSweepCleansUpNoteRows() throws {
        let noteId = "note-sweep-1"
        let sdId = "sd-note-sweep"
        try insertRow(id: "n1", itemId: noteId, itemType: "note", senderInstanceId: "remote-inst", senderSequence: 2)

        // Need a NoteRecord so fetchNote(id:) can resolve sdId
        let note = NoteRecord(
            id: noteId, title: "Test", sdId: sdId, folderId: nil,
            created: 0, modified: 0, deleted: false, pinned: false,
            contentPreview: "", contentText: "", headingsJson: nil, listPosition: nil
        )
        try DatabaseManager.shared.pool.write { db in try note.insert(db) }

        let syncState = NoteSyncStateRecord(
            noteId: noteId, sdId: sdId, vectorClock: vcJson(2),
            documentState: Data(), updatedAt: 1000
        )
        try DatabaseManager.shared.pool.write { db in try syncState.insert(db) }

        BackgroundSyncService.shared.runStartupSweep()

        let remaining = try rowsForItem(itemId: noteId, itemType: "note")
        XCTAssertEqual(remaining.count, 0, "Note rows covered by sync state should be deleted")
    }

    func testRunStartupSweepIsNoOpWhenTableIsEmpty() throws {
        // Should not throw or crash when there are no pending rows
        BackgroundSyncService.shared.runStartupSweep()
        XCTAssertEqual(try rowCount(), 0)
    }

    func testRunStartupSweepSkipsRowsWithNoStoredSyncState() throws {
        // Row exists but no sync state in DB — should not delete
        try insertRow(id: "x1", itemId: "sd-no-state", itemType: "folder", senderInstanceId: "remote-inst", senderSequence: 5)

        BackgroundSyncService.shared.runStartupSweep()

        XCTAssertEqual(try rowCount(), 1, "Row with no stored sync state must not be deleted")
    }

    func testRunStartupSweepSkipsLocalInstanceRows() throws {
        let localId = InstanceID.shared.id
        let sdId = "sd-local-sweep"
        try insertRow(id: "l1", itemId: sdId, itemType: "folder", senderInstanceId: localId, senderSequence: 5)

        let record = FolderSyncStateRecord(
            sdId: sdId,
            vectorClock: "{\"" + localId + "\":{\"sequence\":5,\"offset\":0,\"file\":\"test.crdtlog\"}}",
            documentState: Data(),
            updatedAt: 1000
        )
        try DatabaseManager.shared.pool.write { db in try record.insert(db) }

        BackgroundSyncService.shared.runStartupSweep()

        let remaining = try rowsForItem(itemId: sdId, itemType: "folder")
        XCTAssertEqual(remaining.count, 1, "Local instance rows must not be deleted by startup sweep")
    }
}
