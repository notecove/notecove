import XCTest
@testable import NoteCove

/// Tests for the vector-clock-based skip optimization in incrementalSync.
///
/// When activity watermarks reset on warm start, incrementalSync re-processes
/// all activity log entries. This optimization checks the DB's vector clock
/// before loading expensive CRDTs — if the DB already has the sequence from
/// that instance, the CRDT load is skipped.
///
/// See: ADR/storage/startup-sync-strategy.md (Layer 1.5 pattern)
@MainActor
final class IncrementalSyncSkipTests: XCTestCase {

    // MARK: - shouldSkipActivityEntry tests

    func testSkipsWhenDBHasEqualSequence() {
        // DB has sequence 5 from remote-instance, activity says sequence 5
        let vectorClocks: [String: [String: Int]] = [
            "note-abc": ["remote-instance": 5]
        ]

        let shouldSkip = BackgroundSyncService.shouldSkipActivityEntry(
            itemId: "note-abc",
            instanceId: "remote-instance",
            sequence: 5,
            preloadedVectorClocks: vectorClocks
        )

        XCTAssertTrue(shouldSkip, "Should skip when DB sequence equals activity sequence")
    }

    func testSkipsWhenDBHasHigherSequence() {
        // DB has sequence 7, activity says sequence 5
        let vectorClocks: [String: [String: Int]] = [
            "note-abc": ["remote-instance": 7]
        ]

        let shouldSkip = BackgroundSyncService.shouldSkipActivityEntry(
            itemId: "note-abc",
            instanceId: "remote-instance",
            sequence: 5,
            preloadedVectorClocks: vectorClocks
        )

        XCTAssertTrue(shouldSkip, "Should skip when DB sequence is higher than activity sequence")
    }

    func testDoesNotSkipWhenDBHasLowerSequence() {
        // DB has sequence 3, activity says sequence 5
        let vectorClocks: [String: [String: Int]] = [
            "note-abc": ["remote-instance": 3]
        ]

        let shouldSkip = BackgroundSyncService.shouldSkipActivityEntry(
            itemId: "note-abc",
            instanceId: "remote-instance",
            sequence: 5,
            preloadedVectorClocks: vectorClocks
        )

        XCTAssertFalse(shouldSkip, "Should NOT skip when DB sequence is lower than activity sequence")
    }

    func testDoesNotSkipWhenItemNotInDB() {
        // Item has no vector clock in DB at all
        let vectorClocks: [String: [String: Int]] = [:]

        let shouldSkip = BackgroundSyncService.shouldSkipActivityEntry(
            itemId: "note-new",
            instanceId: "remote-instance",
            sequence: 1,
            preloadedVectorClocks: vectorClocks
        )

        XCTAssertFalse(shouldSkip, "Should NOT skip when item has no vector clock in DB")
    }

    func testDoesNotSkipWhenInstanceNotInVectorClock() {
        // Item exists in DB but has no entry for this instance
        let vectorClocks: [String: [String: Int]] = [
            "note-abc": ["other-instance": 10]
        ]

        let shouldSkip = BackgroundSyncService.shouldSkipActivityEntry(
            itemId: "note-abc",
            instanceId: "remote-instance",
            sequence: 1,
            preloadedVectorClocks: vectorClocks
        )

        XCTAssertFalse(shouldSkip, "Should NOT skip when instance is not in the vector clock")
    }

    func testSkipsWithMultipleInstances() {
        // DB has entries from multiple instances, check against specific one
        let vectorClocks: [String: [String: Int]] = [
            "note-abc": [
                "instance-a": 3,
                "instance-b": 7,
                "instance-c": 1
            ]
        ]

        // instance-b has seq 7, activity says seq 5 — should skip
        XCTAssertTrue(
            BackgroundSyncService.shouldSkipActivityEntry(
                itemId: "note-abc",
                instanceId: "instance-b",
                sequence: 5,
                preloadedVectorClocks: vectorClocks
            )
        )

        // instance-a has seq 3, activity says seq 5 — should NOT skip
        XCTAssertFalse(
            BackgroundSyncService.shouldSkipActivityEntry(
                itemId: "note-abc",
                instanceId: "instance-a",
                sequence: 5,
                preloadedVectorClocks: vectorClocks
            )
        )
    }

    // MARK: - preloadVectorClocks tests

    /// Integration test: pre-load vector clocks from DB and verify the map is correct
    func testPreloadVectorClocksFromDB() async throws {
        let testSD = try await TestSDFactory.create(label: "SkipTest")

        // Insert a note_sync_state record with a known vector clock
        let vectorClockJson = """
        {"instance-a":{"sequence":5,"offset":100,"file":"instance-a.log"},"instance-b":{"sequence":3,"offset":50,"file":"instance-b.log"}}
        """
        let record = NoteSyncStateRecord(
            noteId: "test-note-1",
            sdId: testSD.sdId,
            vectorClock: vectorClockJson,
            documentState: Data(),
            updatedAt: Int64(Date().timeIntervalSince1970 * 1000)
        )
        try await DatabaseManager.shared.pool.write { db in
            try record.save(db)
        }

        // Pre-load and verify
        let clocks = BackgroundSyncService.preloadVectorClocks(sdId: testSD.sdId)

        XCTAssertEqual(clocks["test-note-1"]?["instance-a"], 5)
        XCTAssertEqual(clocks["test-note-1"]?["instance-b"], 3)

        await testSD.tearDown()
    }

    func testPreloadVectorClocksMultipleItems() async throws {
        let testSD = try await TestSDFactory.create(label: "SkipMulti")

        // Insert two items
        let vc1 = """
        {"remote":{"sequence":10,"offset":200,"file":"remote.log"}}
        """
        let vc2 = """
        {"remote":{"sequence":7,"offset":150,"file":"remote.log"}}
        """
        try await DatabaseManager.shared.pool.write { db in
            try NoteSyncStateRecord(
                noteId: "note-1",
                sdId: testSD.sdId,
                vectorClock: vc1,
                documentState: Data(),
                updatedAt: Int64(Date().timeIntervalSince1970 * 1000)
            ).save(db)
            try NoteSyncStateRecord(
                noteId: "task-1",
                sdId: testSD.sdId,
                vectorClock: vc2,
                documentState: Data(),
                updatedAt: Int64(Date().timeIntervalSince1970 * 1000)
            ).save(db)
        }

        let clocks = BackgroundSyncService.preloadVectorClocks(sdId: testSD.sdId)

        XCTAssertEqual(clocks["note-1"]?["remote"], 10)
        XCTAssertEqual(clocks["task-1"]?["remote"], 7)

        await testSD.tearDown()
    }

    func testPreloadVectorClocksEmptyDB() async throws {
        let testSD = try await TestSDFactory.create(label: "SkipEmpty")

        let clocks = BackgroundSyncService.preloadVectorClocks(sdId: testSD.sdId)
        XCTAssertTrue(clocks.isEmpty, "Should return empty map when no sync states in DB")

        await testSD.tearDown()
    }
}
