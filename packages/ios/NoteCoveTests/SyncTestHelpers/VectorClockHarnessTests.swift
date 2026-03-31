import XCTest
import JavaScriptCore
@testable import NoteCove

/// Harness 2: Vector clock sequence verification tests.
///
/// Tests that vector clocks are correctly populated, returned, and verified
/// during sync operations for all entity types.
///
/// TDD RED: Several tests are expected to FAIL against current code:
/// - Folder/project sync has NO sequence verification path
/// - Note sync uses hasFilesFromInstance (existence) not sequence verification
@MainActor
final class VectorClockHarnessTests: XCTestCase {

    var testSD: TestSD!

    override func setUp() async throws {
        testSD = try await TestSDFactory.create(label: "VectorClockHarness")
    }

    override func tearDown() async throws {
        await testSD?.tearDown()
    }

    // MARK: - Phase 3a: Folder/project sequence verification (CLAU-nsbq)

    /// TDD RED: Test that after syncing folders from a remote activity entry,
    /// the vector clock sequence from the remote instance is verified.
    /// Expected: FAIL — syncFromActivity for folders just calls syncFolders(sdId:)
    /// with no sequence verification. There is no check that the applied log files
    /// actually contain the expected sequence number.
    func testFolderSyncVerifiesSequenceFromActivity() async throws {
        let crdtManager = testSD.crdtManager!
        let sim = try DualBridgeSimulator.create(sd: testSD)

        // Remote instance creates folder tree with sequence 5
        _ = try sim.remoteCreateFolderTree()

        // Write activity entry claiming sequence=5
        try sim.remoteWriteActivityEntry(
            itemType: .folder,
            itemId: "0",
            sequence: 5
        )

        // Load folder tree locally (simulates sync)
        _ = try await crdtManager.loadFolderTreeState(sdId: testSD.sdId)

        // Get the folder vector clock
        let vectorClockJson = await crdtManager.getFolderVectorClock(sdId: testSD.sdId)

        // The vector clock SHOULD contain the remote instance's sequence.
        // This test verifies that after folder sync, we can extract and verify
        // per-instance sequences — a prerequisite for sequence verification.
        XCTAssertNotNil(vectorClockJson, "Folder vector clock should be non-nil after applying remote logs")

        if let json = vectorClockJson,
           let data = json.data(using: .utf8),
           let parsed = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            // Check that the remote instance appears in the vector clock
            let hasRemoteInstance = parsed.keys.contains(where: { $0.contains("remote") })
            XCTAssertTrue(
                hasRemoteInstance,
                "Folder vector clock should contain the remote instance. Got: \(parsed.keys.sorted())"
            )

            // Check that it has nested format with sequence numbers
            if let remoteEntry = parsed.first(where: { $0.key.contains("remote") })?.value as? [String: Any] {
                let seq = remoteEntry["sequence"] as? Int
                XCTAssertNotNil(seq, "Folder vector clock entry should have a sequence number")
                XCTAssertGreaterThanOrEqual(seq ?? 0, 1, "Sequence should be at least 1")
            } else {
                XCTFail("Folder vector clock should have nested format (not flat). Value for remote instance: \(parsed.first(where: { $0.key.contains("remote") })?.value ?? "nil")")
            }
        } else {
            XCTFail("Failed to parse folder vector clock JSON")
        }
    }

    /// Test that folder sync returns a vector clock after loading remote log files.
    /// Previously RED: syncFolders returned Void, no sequence verification possible.
    /// Now PASS: loadFolderTreeState tracks applied log files; getFolderVectorClock returns
    /// the resulting clock (flat format: instanceId → sequence).
    func testFolderSyncFromActivityReturnsVectorClock() async throws {
        let sim = try DualBridgeSimulator.create(sd: testSD)
        let crdtManager = testSD.crdtManager!

        // Create a folder tree via remote bridge to produce log files on disk
        _ = try sim.remoteCreateFolderTree()

        // Load folder tree state (production sync path) — applies log files with tracking
        _ = try await crdtManager.loadFolderTreeState(sdId: testSD.sdId)

        // After loading, the vector clock should reflect the applied log files
        let vcJson = await crdtManager.getFolderVectorClock(sdId: testSD.sdId)
        XCTAssertNotNil(
            vcJson,
            "Folder vector clock should be non-nil after loading folder tree with remote log files"
        )

        if let vcJson = vcJson,
           let data = vcJson.data(using: .utf8),
           let vc = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            XCTAssertFalse(vc.isEmpty, "Folder vector clock should be non-empty")
        }
    }

    /// Test that project sync via ProjectsSyncManager returns a vector clock.
    /// Previously RED: syncProjects returned Void, no sequence verification possible.
    /// Now PASS: ProjectsSyncManager.syncProjects returns SingletonSyncResult with vector clock.
    func testProjectSyncFromActivityReturnsVectorClock() async throws {
        let crdtManager = testSD.crdtManager!

        // Initialize projects and create one to produce log files on disk
        _ = try await crdtManager.loadProjectsInfo(sdId: testSD.sdId)
        _ = try await crdtManager.createProject(
            sdId: testSD.sdId,
            name: "VC Test Project",
            slugPrefix: "VCT"
        )

        // Sync projects via ProjectsSyncManager (production sync path used by BackgroundSyncService)
        let result = try await ProjectsSyncManager.shared.syncProjects(sdId: testSD.sdId)

        XCTAssertTrue(result.synced, "syncProjects should succeed")

        // Verify vector clock is non-empty
        XCTAssertFalse(result.vectorClock.isEmpty, "Project sync result should have non-empty vector clock")

        for (instanceId, value) in result.vectorClock {
            XCTAssertNotNil(
                value["sequence"] as? Int,
                "Project vector clock entry for '\(instanceId)' should have integer 'sequence' field"
            )
        }
    }

    // MARK: - Phase 3b: syncNote vector clock gap (CLAU-q032)

    /// TDD RED: Test that note sync lacks vector clock return for sequence verification.
    /// Expected: FAIL — syncNote returns Bool, and notes use `applyLogFile` (not
    /// `applyLogFileWithTracking`), so no per-instance vector clock is available
    /// to compare against activity entry sequences.
    /// Compare: tasks use `applyLogFileWithTracking` → `getVectorClock` → nested VC.
    func testNoteSyncLacksVectorClockReturn() async throws {
        let sim = try DualBridgeSimulator.create(sd: testSD)

        // Remote instance creates note with a real CRDT log file
        let noteId = "vc-note-\(UUID().uuidString.prefix(8))"
        _ = try sim.remoteCreateNote(noteId: noteId, content: "Hello from remote")

        // Load the note locally using loadNoteState (which uses applyLogFile, not tracking variant)
        let crdtManager = testSD.crdtManager!
        _ = try await crdtManager.loadNoteState(noteId: noteId, sdId: testSD.sdId)

        // Get vector clock — notes DO have getVectorClock, but it uses applyLogFile
        // (not applyLogFileWithTracking), so the VC may not be populated with
        // per-instance sequence data the way tasks are.
        let vcJson = await crdtManager.getVectorClock(noteId: noteId)

        // Even if VC exists, there's no Swift API to compare it against expected sequences.
        // BackgroundSyncService.syncNote returns Bool, not a struct with VC.
        // This means syncFromActivity can't do:
        //   let instanceSeq = result.vectorClock[entry.instanceId]?["sequence"] as? Int
        // like it does for tasks.

        // Assert that the vector clock has useful sequence data for the remote instance
        var hasRemoteSequence = false
        if let json = vcJson,
           let data = json.data(using: .utf8),
           let parsed = try? JSONSerialization.jsonObject(with: data) as? [String: [String: Any]] {
            if let remoteEntry = parsed.first(where: { $0.key.contains("remote") }) {
                hasRemoteSequence = (remoteEntry.value["sequence"] as? Int) != nil
            }
        }

        // This SHOULD pass (vector clock should include remote instance's sequence),
        // but currently FAILS because loadNoteState uses applyLogFile not applyLogFileWithTracking
        XCTAssertTrue(
            hasRemoteSequence,
            "Note vector clock should contain remote instance's sequence after loading remote logs. "
            + "VC JSON: \(vcJson ?? "nil"). Fix: use applyLogFileWithTracking for notes (like tasks do)."
        )

        await crdtManager.closeNote(noteId: noteId)
    }

    /// Test that note vector clocks use the correct nested format when populated.
    /// Uses DualBridgeSimulator to create a note with real CRDT log files.
    /// Expected: PASS if VC is populated, documents format when it is.
    func testNoteVectorClockFormat() async throws {
        let sim = try DualBridgeSimulator.create(sd: testSD)

        // Create a note via remote bridge so there are actual log files to apply
        let noteId = "vc-format-\(UUID().uuidString.prefix(8))"
        _ = try sim.remoteCreateNote(noteId: noteId, content: "Format test")

        let crdtManager = testSD.crdtManager!
        _ = try await crdtManager.loadNoteState(noteId: noteId, sdId: testSD.sdId)

        let vcJson = await crdtManager.getVectorClock(noteId: noteId)

        // If vector clock is available, verify it uses nested format
        if let json = vcJson,
           let data = json.data(using: .utf8),
           let parsed = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
           !parsed.isEmpty {
            // Verify format is nested (not flat [String: Int])
            for (instanceId, value) in parsed {
                XCTAssertTrue(
                    value is [String: Any],
                    "Note vector clock should use nested format. Instance '\(instanceId)' value type: \(type(of: value))"
                )
            }
        }
        // If VC is nil or empty, that's also valid for this test —
        // it just means notes don't populate VCs via applyLogFile (documented in testNoteSyncLacksVectorClockReturn)

        await crdtManager.closeNote(noteId: noteId)
    }

    // MARK: - Phase 3c: Polling group (CLAU-0dw9)

    /// Test that the JS bridge polling group API works: add item, get batch, mark polled.
    /// Expected: PASS — the polling group is implemented in the JS bridge.
    func testPollingGroupAddAndGetBatch() async throws {
        let crdtManager = testSD.crdtManager!
        guard let bridge = crdtManager.getBridge() else {
            XCTFail("Bridge should be available")
            return
        }

        // Add an item to the polling group with fast-path-handoff reason
        // (this is what syncFromActivity uses for deferred notes/tasks)
        let input: [String: Any] = [
            "itemId": "poll-test-note",
            "itemType": "note",
            "sdId": testSD.sdId,
            "expectedSequences": ["remote-instance": 3],
            "reason": "fast-path-handoff"
        ]
        guard let jsonData = try? JSONSerialization.data(withJSONObject: input),
              let jsonString = String(data: jsonData, encoding: .utf8) else {
            XCTFail("Failed to serialize polling group input")
            return
        }

        bridge.invokeMethod("pollingGroupAdd", withArguments: [jsonString])

        // Get the next batch — should include our item
        guard let batchResult = bridge.invokeMethod("pollingGroupGetNextBatch", withArguments: [5]),
              let batchString = batchResult.toString(),
              let batchData = batchString.data(using: .utf8),
              let batch = try? JSONSerialization.jsonObject(with: batchData) as? [[String: Any]] else {
            XCTFail("Failed to get polling batch")
            return
        }

        XCTAssertFalse(batch.isEmpty, "Polling batch should contain the added item")

        let testItem = batch.first(where: { ($0["itemId"] as? String) == "poll-test-note" })
        XCTAssertNotNil(testItem, "Batch should contain our test item")
        XCTAssertEqual(testItem?["itemType"] as? String, "note")

        // Verify expected sequences are preserved
        if let expectedSeqs = testItem?["expectedSequences"] as? [String: Any] {
            let remoteSeq = expectedSeqs["remote-instance"]
            XCTAssertNotNil(remoteSeq, "Expected sequences should be preserved in batch")
        }
    }

    /// Test that a full-repoll item exits after one poll.
    /// Expected: PASS — full-repoll reason exits once hasBeenPolled is true.
    func testPollingGroupExitsAfterPoll() async throws {
        let crdtManager = testSD.crdtManager!
        guard let bridge = crdtManager.getBridge() else {
            XCTFail("Bridge should be available")
            return
        }

        // Use "full-repoll" reason — these exit after being polled once
        let input: [String: Any] = [
            "itemId": "exit-test-note",
            "itemType": "note",
            "sdId": testSD.sdId,
            "expectedSequences": [:] as [String: Any],
            "reason": "full-repoll"
        ]
        guard let jsonData = try? JSONSerialization.data(withJSONObject: input),
              let jsonString = String(data: jsonData, encoding: .utf8) else {
            XCTFail("Failed to serialize")
            return
        }

        bridge.invokeMethod("pollingGroupAdd", withArguments: [jsonString])

        // Mark as polled (full-repoll exits after hasBeenPolled = true)
        bridge.invokeMethod("pollingGroupMarkPolled", withArguments: ["exit-test-note", "note", testSD.sdId, true])
        bridge.invokeMethod("pollingGroupCheckExitCriteria", withArguments: ["exit-test-note", "note", testSD.sdId])

        // After being polled, the full-repoll item should exit the polling group.
        guard let batchResult = bridge.invokeMethod("pollingGroupGetNextBatch", withArguments: [5]),
              let batchString = batchResult.toString(),
              let batchData = batchString.data(using: .utf8),
              let batch = try? JSONSerialization.jsonObject(with: batchData) as? [[String: Any]] else {
            // Empty result is fine — item was removed
            return
        }

        let testItem = batch.first(where: { ($0["itemId"] as? String) == "exit-test-note" })
        XCTAssertNil(testItem, "Full-repoll item should have exited polling group after being polled")
    }

    /// Test that fast-path-handoff items with unmet sequences stay in the group.
    /// Expected: PASS — items where expectedSequences haven't been caught up should remain.
    func testPollingGroupRetainsUnmetItems() async throws {
        let crdtManager = testSD.crdtManager!
        guard let bridge = crdtManager.getBridge() else {
            XCTFail("Bridge should be available")
            return
        }

        let input: [String: Any] = [
            "itemId": "retain-test-note",
            "itemType": "note",
            "sdId": testSD.sdId,
            "expectedSequences": ["remote-instance": 10],
            "reason": "fast-path-handoff"
        ]
        guard let jsonData = try? JSONSerialization.data(withJSONObject: input),
              let jsonString = String(data: jsonData, encoding: .utf8) else {
            XCTFail("Failed to serialize")
            return
        }

        bridge.invokeMethod("pollingGroupAdd", withArguments: [jsonString])

        // Mark as polled but NOT hit (sequence not met)
        bridge.invokeMethod("pollingGroupMarkPolled", withArguments: ["retain-test-note", "note", testSD.sdId, false])
        bridge.invokeMethod("pollingGroupCheckExitCriteria", withArguments: ["retain-test-note", "note", testSD.sdId])

        // Item should still be in the group — expected sequences not caught up
        guard let batchResult = bridge.invokeMethod("pollingGroupGetNextBatch", withArguments: [5]),
              let batchString = batchResult.toString(),
              let batchData = batchString.data(using: .utf8),
              let batch = try? JSONSerialization.jsonObject(with: batchData) as? [[String: Any]] else {
            XCTFail("Should still be able to get batch")
            return
        }

        let testItem = batch.first(where: { ($0["itemId"] as? String) == "retain-test-note" })
        XCTAssertNotNil(testItem, "Item with unmet expected sequences should remain in polling group")
    }

    /// Test that fast-path-handoff items with no expected sequences exit immediately.
    /// Expected: PASS — empty expectedSequences means "nothing to wait for" → exit.
    func testPollingGroupExitsWithNoExpectedSequences() async throws {
        let crdtManager = testSD.crdtManager!
        guard let bridge = crdtManager.getBridge() else {
            XCTFail("Bridge should be available")
            return
        }

        // fast-path-handoff with empty expectedSequences → should exit on first check
        let input: [String: Any] = [
            "itemId": "empty-seq-task",
            "itemType": "task",
            "sdId": testSD.sdId,
            "expectedSequences": [:] as [String: Any],
            "reason": "fast-path-handoff"
        ]
        guard let jsonData = try? JSONSerialization.data(withJSONObject: input),
              let jsonString = String(data: jsonData, encoding: .utf8) else {
            XCTFail("Failed to serialize")
            return
        }

        bridge.invokeMethod("pollingGroupAdd", withArguments: [jsonString])

        // Check exit criteria — should exit since no sequences to wait for
        bridge.invokeMethod("pollingGroupCheckExitCriteria", withArguments: ["empty-seq-task", "task", testSD.sdId])

        // Item should have exited
        guard let batchResult = bridge.invokeMethod("pollingGroupGetNextBatch", withArguments: [5]),
              let batchString = batchResult.toString(),
              let batchData = batchString.data(using: .utf8),
              let batch = try? JSONSerialization.jsonObject(with: batchData) as? [[String: Any]] else {
            return // Empty is fine
        }

        let testItem = batch.first(where: { ($0["itemId"] as? String) == "empty-seq-task" })
        XCTAssertNil(testItem, "Item with no expected sequences should exit polling group immediately")
    }

    // MARK: - Phase 3d: Task vector clock regression guard (CLAU-gnbj)

    /// Regression guard: Verify that loadTaskInfo returns nested vector clock format.
    /// Expected: PASS — tasks correctly use applyLogFileWithTracking and getVectorClock.
    func testTaskVectorClockNestedFormat() async throws {
        let crdtManager = testSD.crdtManager!

        // Initialize projects (required for task operations)
        _ = try await crdtManager.loadProjectsInfo(sdId: testSD.sdId)
        _ = try await crdtManager.createProject(
            sdId: testSD.sdId,
            name: "VC Task Project",
            slugPrefix: "VCK"
        )

        // Create a task
        let taskId = try await crdtManager.createNewTask()
        XCTAssertFalse(taskId.isEmpty, "Should create a task")

        // Load task info — this uses applyLogFileWithTracking and returns vector clock
        let taskInfoResult = try await crdtManager.loadTaskInfo(taskId: taskId)

        // Verify the vector clock is in nested format
        let vc = taskInfoResult.vectorClock
        // A newly created task should have at least the local instance in its vector clock
        // (from the initial write that created it)
        if !vc.isEmpty {
            for (instanceId, nested) in vc {
                XCTAssertNotNil(
                    nested["sequence"],
                    "Task vector clock for '\(instanceId)' should have 'sequence' field"
                )
                // Verify it's nested, not flat
                let seq = nested["sequence"]
                XCTAssertTrue(
                    seq is Int || seq is NSNumber,
                    "Sequence should be a number, got: \(type(of: seq as Any))"
                )
            }
        }
        // Note: vector clock may be empty for a task that was just created
        // (log file hasn't been saved to disk yet), but this verifies the format
        // when it IS populated.
    }

    /// Regression guard: Verify that task sync result includes vector clock for sequence comparison.
    /// Expected: PASS — TaskSyncResult has vectorClock field (unlike note sync which returns Bool).
    func testTaskSyncResultIncludesVectorClock() async throws {
        let crdtManager = testSD.crdtManager!
        let sim = try DualBridgeSimulator.create(sd: testSD)

        // Initialize projects
        _ = try await crdtManager.loadProjectsInfo(sdId: testSD.sdId)
        _ = try await crdtManager.createProject(
            sdId: testSD.sdId,
            name: "Sync Result Project",
            slugPrefix: "SRP"
        )

        // Create a task locally so we have a valid task to inspect
        let taskId = try await crdtManager.createNewTask()

        // Write a remote activity entry for this task
        try sim.remoteWriteActivityEntry(
            itemType: .task,
            itemId: taskId,
            sequence: 1
        )

        // Load task info and verify vector clock is available
        let result = try await crdtManager.loadTaskInfo(taskId: taskId)

        // The key point: TaskInfoResult HAS vectorClock field
        // (unlike syncNote which returns just Bool)
        // This is the regression guard — ensure this field continues to exist and work
        _ = result.vectorClock  // Compile-time check: field exists
        _ = result.blockerIds   // Compile-time check: field exists
        _ = result.discoveredFromIds  // Compile-time check: field exists

        // Verify TaskSyncResult type exists and has vectorClock
        // (This is a compile-time check — if the struct changes, this test breaks)
        let syncResult = BackgroundSyncService.TaskSyncResult(
            synced: true,
            vectorClock: result.vectorClock
        )
        XCTAssertTrue(syncResult.synced)
        _ = syncResult.vectorClock  // Compile-time: field exists
    }

    // MARK: - Deletion vector clock format (bonus)

    /// Test that DeletionLogger vector clock uses the correct nested format.
    /// Previously RED: DeletionLogEntry.vectorClock was [String: Int] (flat).
    /// Now PASS: DeletionLogEntry.vectorClock is [String: VectorClockEntry] (nested).
    func testDeletionVectorClockFormat() async throws {
        // DeletionLogEntry now uses nested VectorClockEntry per ADR:
        //   { "instanceId": { "sequence": N, "offset": M, "file": "..." } }

        let entry = DeletionLogEntry(
            itemType: "note",
            itemId: "deletion-vc-test",
            timestamp: Int64(Date().timeIntervalSince1970 * 1000),
            vectorClock: [
                "instance-1": VectorClockEntry(sequence: 5, offset: 1024, file: "instance-1.log"),
                "instance-2": VectorClockEntry(sequence: 3, offset: 512, file: "instance-2.log")
            ]
        )

        XCTAssertEqual(entry.vectorClock["instance-1"]?.sequence, 5)
        XCTAssertEqual(entry.vectorClock["instance-2"]?.sequence, 3)

        // Encode to JSON and verify nested format
        let encoder = JSONEncoder()
        let data = try encoder.encode(entry)
        let json = try JSONSerialization.jsonObject(with: data) as? [String: Any]

        guard let vc = json?["vectorClock"] as? [String: Any] else {
            XCTFail("Should have vectorClock field")
            return
        }

        // Values should be nested dicts (not plain ints) per ADR
        for (instanceId, value) in vc {
            XCTAssertTrue(
                value is [String: Any],
                "Deletion VC for '\(instanceId)' should be nested dict with sequence/offset/file"
            )
            if let nested = value as? [String: Any] {
                XCTAssertNotNil(nested["sequence"], "Should have 'sequence' field")
                XCTAssertNotNil(nested["offset"], "Should have 'offset' field")
                XCTAssertNotNil(nested["file"], "Should have 'file' field")
            }
        }
    }
}
