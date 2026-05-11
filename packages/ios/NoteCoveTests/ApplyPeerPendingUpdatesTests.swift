import XCTest
@testable import NoteCove

/// Tests for BackgroundSyncService.applyAllPeerPendingUpdates().
///
/// Two paths exist:
/// - Disk path: item has CRDT files on disk → applies updates, cleans up peer_pending_updates rows
/// - No-disk path: item has no CRDT files yet (iCloud delayed) → writes DB from in-memory
///   CRDT decode, keeps peer_pending_updates rows for when the files arrive
@MainActor
final class ApplyPeerPendingUpdatesTests: XCTestCase {
    var testDatabaseURL: URL!
    var tempSDURL: URL!
    var testSDId: String!

    override func setUp() async throws {
        // Isolated database
        testDatabaseURL = FileManager.default.temporaryDirectory
            .appendingPathComponent("apply-pending-\(UUID().uuidString).sqlite")
        DatabaseManager.shared.reset()
        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)

        // Temp directory used as the storage directory
        testSDId = "apply-pending-sd-\(UUID().uuidString.prefix(8))"
        tempSDURL = FileManager.default.temporaryDirectory
            .appendingPathComponent("apply-pending-sd-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: tempSDURL, withIntermediateDirectories: true)
        try testSDId.write(to: tempSDURL.appendingPathComponent("SD_ID"),
                           atomically: true, encoding: .utf8)
        try FileManager.default.createDirectory(
            at: tempSDURL.appendingPathComponent("tasks"), withIntermediateDirectories: true)
        try FileManager.default.createDirectory(
            at: tempSDURL.appendingPathComponent("activity"), withIntermediateDirectories: true)

        StorageDirectoryManager.shared.setTestDirectory(url: tempSDURL, id: testSDId)

        let crdt = CRDTManager.shared
        if !crdt.isInitialized {
            try await crdt.initialize()
        }
    }

    override func tearDown() async throws {
        await CRDTManager.shared.clearCache()
        StorageDirectoryManager.shared.clearTestDirectory()
        DatabaseManager.shared.reset()
        if let url = testDatabaseURL {
            try? FileManager.default.removeItem(at: url)
        }
        if let url = tempSDURL {
            try? FileManager.default.removeItem(at: url)
        }
    }

    // MARK: - Helpers

    private func pendingRowCount(itemId: String, itemType: String) throws -> Int {
        try DatabaseManager.shared.pool.read { db in
            try Int.fetchOne(db,
                sql: "SELECT COUNT(*) FROM peer_pending_updates WHERE item_id = ? AND item_type = ?",
                arguments: [itemId, itemType]) ?? 0
        }
    }

    private func insertPendingRow(itemId: String, itemType: String, updateData: Data = Data([0x01, 0x02])) throws {
        let record = PeerPendingUpdateRecord(
            id: UUID().uuidString.lowercased(),
            itemId: itemId,
            itemType: itemType,
            senderInstanceId: "remote-instance",
            senderSequence: 1,
            updateData: updateData,
            receivedAt: Int64(Date().timeIntervalSince1970 * 1000)
        )
        try DatabaseManager.shared.pool.write { db in try record.insert(db) }
    }

    private func insertNoteRow(id: String) throws {
        try DatabaseManager.shared.pool.write { db in
            try db.execute(sql: """
                INSERT OR IGNORE INTO notes (id, sd_id, title, folder_id, created, modified, deleted, pinned,
                                            content_preview, content_text)
                VALUES (?, ?, 'Test', NULL, 1000000, 1000000, 0, 0, '', '')
            """, arguments: [id, testSDId])
        }
    }

    // MARK: - No-disk path

    /// When a task has no CRDT files on disk (iCloud pending), applyAllPeerPendingUpdates
    /// must keep the peer_pending_updates rows — they will be consumed by syncTask once
    /// iCloud delivers the files.
    func testNoDiskPathKeepsPendingRows() async throws {
        let itemId = "no-disk-task-\(UUID().uuidString.prefix(8))"

        // Insert the notes row so fetchNote(id:) returns the sdId
        try insertNoteRow(id: itemId)

        // Insert a pending update row — no CRDT files exist for this item
        try insertPendingRow(itemId: itemId, itemType: "task")

        XCTAssertEqual(try pendingRowCount(itemId: itemId, itemType: "task"), 1,
            "precondition: row must be present before sweep")

        await BackgroundSyncService.shared.applyAllPeerPendingUpdates()

        XCTAssertEqual(try pendingRowCount(itemId: itemId, itemType: "task"), 1,
            "no-disk path must NOT delete peer_pending_updates rows")
    }

    // MARK: - Disk path

    /// When a task has CRDT files on disk, applyAllPeerPendingUpdates must apply the
    /// pending updates and clean up the peer_pending_updates rows.
    func testDiskPathDeletesPendingRows() async throws {
        // Seed a project so saveTask doesn't fail FK constraints
        let projectId = "apply-disk-proj-\(UUID().uuidString.prefix(8))"
        let stateId = "apply-disk-state-\(UUID().uuidString.prefix(8))"
        let stateConfig = StateConfig(id: stateId, name: "Todo", color: "#888888",
                                      isTerminal: false, sortOrder: 0)
        let project = Project(
            id: projectId, sdId: testSDId, name: "Test",
            slugPrefix: "TST", defaultFolderId: nil,
            createdAt: Date(), modifiedAt: Date(),
            states: [stateConfig], types: [], boards: []
        )
        try DatabaseManager.shared.saveProject(project)

        // Create a real task via CRDTManager — this writes CRDT log files to tempSDURL
        let taskId = try await CRDTManager.shared.createNewTask(projectId: projectId)

        // Locate the log files that were written for this task
        let logsDir = await CRDTManager.shared.getTaskLogsDirectory(taskId: taskId, sdURL: tempSDURL)
        let logFiles = try FileManager.default.contentsOfDirectory(
            at: logsDir, includingPropertiesForKeys: nil)
        guard let firstLog = logFiles.first else {
            XCTFail("Expected CRDT log file to exist after createNewTask")
            return
        }
        let updateBytes = try Data(contentsOf: firstLog)

        // Insert a pending update using the real log file bytes
        try insertPendingRow(itemId: taskId, itemType: "task", updateData: updateBytes)

        XCTAssertEqual(try pendingRowCount(itemId: taskId, itemType: "task"), 1,
            "precondition: pending row must exist before sweep")

        await BackgroundSyncService.shared.applyAllPeerPendingUpdates()

        XCTAssertEqual(try pendingRowCount(itemId: taskId, itemType: "task"), 0,
            "disk path must delete peer_pending_updates rows after successful merge")
    }
}
