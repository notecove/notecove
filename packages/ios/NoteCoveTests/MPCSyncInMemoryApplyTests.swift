import XCTest
import JavaScriptCore
@testable import NoteCove

// MARK: - MPCSyncInMemoryApplyTests

/// Tests verifying that LiveMPCSyncStorage applies MPC updates in-memory only:
/// Y.Doc is updated, DB metadata is updated, and NO crdtlog file is written.
@MainActor
final class MPCSyncInMemoryApplyTests: XCTestCase {

    var crdtManager: CRDTManager!
    var tempSD: URL!
    var sdId: String!
    var storage: LiveMPCSyncStorage!
    var dbURL: URL!

    override func setUp() async throws {
        try await super.setUp()

        dbURL = FileManager.default.temporaryDirectory
            .appendingPathComponent("mpc-apply-\(UUID().uuidString).sqlite")
        try DatabaseManager.shared.setupDatabase(at: dbURL)

        tempSD = FileManager.default.temporaryDirectory
            .appendingPathComponent("mpc-apply-sd-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: tempSD, withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: tempSD.appendingPathComponent("notes"), withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: tempSD.appendingPathComponent("activity"), withIntermediateDirectories: true)

        sdId = "test-sd-\(UUID().uuidString.prefix(8))"
        try sdId.write(to: tempSD.appendingPathComponent("SD_ID"), atomically: true, encoding: .utf8)
        StorageDirectoryManager.shared.setTestDirectory(url: tempSD, id: sdId)

        crdtManager = CRDTManager.shared
        await crdtManager.clearCache()
        try await crdtManager.initialize()

        storage = LiveMPCSyncStorage(
            profileId: "test-profile",
            instanceId: "test-instance",
            sdId: sdId,
            sdURL: tempSD
        )
    }

    override func tearDown() async throws {
        await crdtManager?.clearCache()
        try? FileManager.default.removeItem(at: tempSD)
        if let db = dbURL {
            try? FileManager.default.removeItem(at: db)
            try? FileManager.default.removeItem(at: URL(fileURLWithPath: db.path + "-shm"))
            try? FileManager.default.removeItem(at: URL(fileURLWithPath: db.path + "-wal"))
        }
        StorageDirectoryManager.shared.clearTestDirectory()
        storage = nil
        dbURL = nil
        try await super.tearDown()
    }

    // MARK: - Helpers

    private func makeNoteMetaDict(noteId: String, title: String, sdId: String) -> [String: Any] {
        let now = Int(Date().timeIntervalSince1970 * 1000)
        return [
            "id": noteId,
            "sdId": sdId,
            "folderId": NSNull(),
            "created": now,
            "modified": now,
        ]
    }

    private func makePeerState(noteId: String, peerSdId: String) async throws -> Data {
        let peerManager = CRDTManager()
        try await peerManager.initialize()
        let peerBridge = peerManager.getBridge()!
        peerBridge.invokeMethod("createNote", withArguments: [noteId])
        let meta = makeNoteMetaDict(noteId: noteId, title: "Peer Title", sdId: peerSdId)
        peerBridge.invokeMethod("initializeNote", withArguments: [noteId, meta])
        guard let stateResult = peerBridge.invokeMethod("getDocumentState", withArguments: [noteId]),
              let stateBase64 = stateResult.toString(),
              let data = Data(base64Encoded: stateBase64) else {
            throw XCTSkip("Could not produce peer state")
        }
        peerBridge.invokeMethod("closeNote", withArguments: [noteId])
        return data
    }

    private func makeNoteDir(noteId: String) -> URL {
        let notesDir = tempSD.appendingPathComponent("notes")
        let firstChar = String(noteId.prefix(1)).lowercased()
        let secondChar = noteId.count > 1 ? String(noteId.dropFirst().prefix(1)).lowercased() : "_"
        return notesDir
            .appendingPathComponent(firstChar)
            .appendingPathComponent(secondChar)
            .appendingPathComponent(noteId)
    }

    // MARK: - applyMPCUpdate: updates Y.Doc in memory

    func testApplyMPCUpdateChangesDocumentState() async throws {
        let noteId = UUID().uuidString
        let noteDir = makeNoteDir(noteId: noteId)
        try FileManager.default.createDirectory(at: noteDir.appendingPathComponent("logs"), withIntermediateDirectories: true)

        // Create a note and capture initial state
        let bridge = crdtManager.getBridge()!
        bridge.invokeMethod("createNote", withArguments: [noteId])
        bridge.invokeMethod("initializeNote", withArguments: [noteId, makeNoteMetaDict(noteId: noteId, title: "Before", sdId: sdId)])
        guard let beforeResult = bridge.invokeMethod("getDocumentState", withArguments: [noteId]),
              let beforeBase64 = beforeResult.toString() else {
            XCTFail("Could not get initial state"); return
        }
        bridge.invokeMethod("closeNote", withArguments: [noteId])

        // Produce a peer state with a fresh doc
        let peerData = try await makePeerState(noteId: noteId, peerSdId: "peer-sd-id")

        // Apply via MPC
        let item = ItemRef(itemType: "note", itemId: noteId)
        storage.applyMPCUpdate(peerData, for: item)
        try await Task.sleep(nanoseconds: 500_000_000)

        // Verify state changed in our bridge by reading the note back
        let ourBridge = crdtManager.getBridge()!
        ourBridge.invokeMethod("createNote", withArguments: [noteId])
        guard let finalResult = ourBridge.invokeMethod("getDocumentState", withArguments: [noteId]),
              let finalBase64 = finalResult.toString() else {
            XCTFail("Could not get final state"); return
        }
        ourBridge.invokeMethod("closeNote", withArguments: [noteId])

        XCTAssertNotEqual(beforeBase64, finalBase64, "State should change after applyMPCUpdate")
    }

    func testApplyMPCUpdateUpdatesDatabaseRecord() async throws {
        let noteId = UUID().uuidString
        // Do NOT pre-create the note directory — let applyNoteUpdateFromMPC handle new-note creation

        // Produce peer state with a proper initializeNote call
        let peerManager = CRDTManager()
        try await peerManager.initialize()
        let peerBridge = peerManager.getBridge()!
        peerBridge.invokeMethod("createNote", withArguments: [noteId])
        let now = Int(Date().timeIntervalSince1970 * 1000)
        let peerMeta: [String: Any] = [
            "id": noteId,
            "sdId": "peer-sd-id",
            "folderId": NSNull(),
            "created": now,
            "modified": now,
        ]
        peerBridge.invokeMethod("initializeNote", withArguments: [noteId, peerMeta])
        guard let peerStateResult = peerBridge.invokeMethod("getDocumentState", withArguments: [noteId]),
              let peerStateBase64 = peerStateResult.toString(),
              let peerData = Data(base64Encoded: peerStateBase64) else {
            XCTFail("Could not get peer state"); return
        }
        peerBridge.invokeMethod("closeNote", withArguments: [noteId])

        // Apply directly (bypass the background Task to avoid timing flakiness in suites)
        try await crdtManager.applyNoteUpdateFromMPC(
            noteId: noteId,
            updateBase64: peerData.base64EncodedString(),
            sdId: sdId,
            sdURL: tempSD
        )

        // Verify DB was updated
        let dbRecord = try DatabaseManager.shared.fetchNote(id: noteId)
        XCTAssertNotNil(dbRecord, "DB record should exist after applyMPCUpdate")
        XCTAssertEqual(dbRecord?.sdId, sdId, "DB record should use our local sdId")
    }

    func testApplyMPCUpdateDoesNotWriteCRDTLog() async throws {
        let noteId = UUID().uuidString
        let noteLogsDir = makeNoteDir(noteId: noteId).appendingPathComponent("logs")
        try FileManager.default.createDirectory(at: noteLogsDir, withIntermediateDirectories: true)

        // Produce peer state
        let peerData = try await makePeerState(noteId: noteId, peerSdId: "peer-sd-id")

        // Apply via MPC
        storage.applyMPCUpdate(peerData, for: ItemRef(itemType: "note", itemId: noteId))
        try await Task.sleep(nanoseconds: 500_000_000)

        // Verify no .crdtlog file was written
        let logFiles = (try? FileManager.default.contentsOfDirectory(at: noteLogsDir, includingPropertiesForKeys: nil)
            .filter { $0.pathExtension == "crdtlog" }) ?? []
        XCTAssertTrue(logFiles.isEmpty, "applyMPCUpdate must NOT write crdtlog files (in-memory only)")
    }

    func testApplyMPCUpdateIgnoresNonNoteItems() async throws {
        let taskId = UUID().uuidString
        let data = Data([0x01, 0x02, 0x03])

        // Should not crash or attempt to load a task as a note
        storage.applyMPCUpdate(data, for: ItemRef(itemType: "task", itemId: taskId))
        try await Task.sleep(nanoseconds: 100_000_000)
        // No assertion — just must not crash
    }

    // MARK: - applyDeletions: marks items deleted in DB

    func testApplyDeletionsMarksNoteDeletedInDB() async throws {
        let noteId = UUID().uuidString

        // Insert a live note into the DB
        let record = NoteRecord(
            id: noteId, title: "To Be Deleted", sdId: sdId, folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false, pinned: false,
            contentPreview: "preview", contentText: "preview",
            headingsJson: nil
        )
        try DatabaseManager.shared.upsertNote(record)

        // Apply a deletion entry from a peer
        let deletion = MPCDeletionEntry(
            itemType: "note", itemId: noteId,
            profileId: "peer-profile", instanceId: "peer-instance",
            timestamp: Int64(Date().timeIntervalSince1970 * 1000),
            vectorClock: [:]
        )
        storage.applyDeletions([deletion])
        try await Task.sleep(nanoseconds: 300_000_000)

        let updated = try DatabaseManager.shared.fetchNote(id: noteId)
        XCTAssertEqual(updated?.deleted, true, "Note should be marked deleted after applyDeletions")
    }

    func testApplyDeletionsDoesNothingForUnknownNote() async throws {
        let deletion = MPCDeletionEntry(
            itemType: "note", itemId: UUID().uuidString,
            profileId: "peer-profile", instanceId: "peer-instance",
            timestamp: Int64(Date().timeIntervalSince1970 * 1000),
            vectorClock: [:]
        )
        // Must not crash for a note not in DB
        storage.applyDeletions([deletion])
        try await Task.sleep(nanoseconds: 100_000_000)
    }

    func testApplyDeletionsIgnoresNonNoteItems() async throws {
        let deletion = MPCDeletionEntry(
            itemType: "task", itemId: UUID().uuidString,
            profileId: "peer-profile", instanceId: "peer-instance",
            timestamp: Int64(Date().timeIntervalSince1970 * 1000),
            vectorClock: [:]
        )
        // Must not crash for non-note item types
        storage.applyDeletions([deletion])
        try await Task.sleep(nanoseconds: 100_000_000)
    }

    // MARK: - Directory creation on MPC sync (regression: "could not load note")

    func testApplyNoteUpdateFromMPCCreatesNoteDirectory() async throws {
        let noteId = UUID().uuidString
        let noteDir = makeNoteDir(noteId: noteId)
        XCTAssertFalse(FileManager.default.fileExists(atPath: noteDir.path),
                       "Precondition: directory must not exist before MPC apply")

        let peerData = try await makePeerState(noteId: noteId, peerSdId: "peer-sd-id")

        try await crdtManager.applyNoteUpdateFromMPC(
            noteId: noteId,
            updateBase64: peerData.base64EncodedString(),
            sdId: sdId,
            sdURL: tempSD
        )

        XCTAssertTrue(FileManager.default.fileExists(atPath: noteDir.path),
                      "Note directory should be created after applyNoteUpdateFromMPC")
        XCTAssertTrue(FileManager.default.fileExists(atPath: noteDir.appendingPathComponent("logs").path),
                      "Logs subdirectory should be created")

        // End-to-end: loadNoteStateForEditor must succeed without throwing "could not load note"
        let state = try await crdtManager.loadNoteStateForEditor(noteId: noteId, sdId: sdId)
        XCTAssertFalse(state.isEmpty, "loadNoteStateForEditor should return a valid state")
    }

    // MARK: - loadNoteStateForEditor defensive guard (missing directory)

    func testLoadNoteStateForEditorCreatesDirectoryWhenMissing() async throws {
        let noteId = "missing-dir-\(UUID().uuidString)"
        let noteDir = makeNoteDir(noteId: noteId)
        XCTAssertFalse(FileManager.default.fileExists(atPath: noteDir.path),
                       "Precondition: directory must not exist")

        // Should not throw — should create the directory and return a valid (empty) state
        let state = try await crdtManager.loadNoteStateForEditor(noteId: noteId, sdId: sdId)
        XCTAssertFalse(state.isEmpty, "loadNoteStateForEditor should return a valid state for a missing directory")
        XCTAssertTrue(FileManager.default.fileExists(atPath: noteDir.path),
                      "Note directory should be created by loadNoteStateForEditor")
        XCTAssertTrue(FileManager.default.fileExists(atPath: noteDir.appendingPathComponent("logs").path),
                      "Logs subdirectory should be created")
    }

    // MARK: - loadNoteStateForEditor iCloud download check (code-path coverage)

    func testLoadNoteStateForEditorSucceedsWithLocalLogs() async throws {
        let noteId = "local-logs-\(UUID().uuidString)"
        let noteDir = makeNoteDir(noteId: noteId)
        try FileManager.default.createDirectory(
            at: noteDir.appendingPathComponent("logs"),
            withIntermediateDirectories: true
        )

        // With local (non-iCloud) files, no filesDownloading should be thrown
        let state = try await crdtManager.loadNoteStateForEditor(noteId: noteId, sdId: sdId)
        XCTAssertFalse(state.isEmpty, "Should load successfully with local logs directory")
    }
}
