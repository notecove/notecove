import XCTest
@testable import NoteCove

@MainActor
final class NoteScrollPositionManagerTests: XCTestCase {
    var testDatabaseURL: URL!

    override func setUpWithError() throws {
        let tempDir = FileManager.default.temporaryDirectory
        testDatabaseURL = tempDir.appendingPathComponent("scroll-test-\(UUID().uuidString).sqlite")
        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)
        NoteScrollPositionManager.shared.resetForTesting()
    }

    override func tearDownWithError() throws {
        NoteScrollPositionManager.shared.resetForTesting()
        NoteScrollPositionManager.shared.appStateWriter = nil
        if let url = testDatabaseURL {
            try? FileManager.default.removeItem(at: url)
        }
    }

    // MARK: - Basic record and retrieval

    func testRecordAndGetScrollTop() {
        NoteScrollPositionManager.shared.record(noteId: "note-1", scrollTop: 250.0)
        let state = NoteScrollPositionManager.shared.getState(noteId: "note-1")
        XCTAssertNotNil(state)
        XCTAssertEqual(state?.scrollTop, 250.0)
    }

    func testRecordAndGetCursorOffset() {
        NoteScrollPositionManager.shared.record(noteId: "note-1", scrollTop: 100.0, cursorOffset: 42)
        let state = NoteScrollPositionManager.shared.getState(noteId: "note-1")
        XCTAssertEqual(state?.cursorOffset, 42)
    }

    func testRecordUpdatesExistingEntry() {
        NoteScrollPositionManager.shared.record(noteId: "note-1", scrollTop: 100.0, cursorOffset: 10)
        NoteScrollPositionManager.shared.record(noteId: "note-1", scrollTop: 300.0)
        let state = NoteScrollPositionManager.shared.getState(noteId: "note-1")
        XCTAssertEqual(state?.scrollTop, 300.0)
        // cursorOffset preserved when not provided
        XCTAssertEqual(state?.cursorOffset, 10)
    }

    func testRecordCursorOnlyUpdatessCursorOffset() {
        NoteScrollPositionManager.shared.record(noteId: "note-1", scrollTop: 500.0)
        NoteScrollPositionManager.shared.recordCursor(noteId: "note-1", cursorOffset: 99)
        let state = NoteScrollPositionManager.shared.getState(noteId: "note-1")
        XCTAssertEqual(state?.scrollTop, 500.0)
        XCTAssertEqual(state?.cursorOffset, 99)
    }

    func testGetStateReturnsNilForUnknownNote() {
        let state = NoteScrollPositionManager.shared.getState(noteId: "nonexistent")
        XCTAssertNil(state)
    }

    // MARK: - DB round-trip

    func testSaveAndLoadRoundTrip() throws {
        NoteScrollPositionManager.shared.record(noteId: "note-a", scrollTop: 123.0, cursorOffset: 7)
        NoteScrollPositionManager.shared.record(noteId: "note-b", scrollTop: 456.0, cursorOffset: 0)
        try NoteScrollPositionManager.shared.saveNow()

        NoteScrollPositionManager.shared.resetForTesting()
        try NoteScrollPositionManager.shared.loadFromDBSync()

        XCTAssertEqual(NoteScrollPositionManager.shared.getState(noteId: "note-a")?.scrollTop, 123.0)
        XCTAssertEqual(NoteScrollPositionManager.shared.getState(noteId: "note-a")?.cursorOffset, 7)
        XCTAssertEqual(NoteScrollPositionManager.shared.getState(noteId: "note-b")?.scrollTop, 456.0)
    }

    func testLoadMergesWithExistingCachePreferringNewer() throws {
        // Simulate: DB has old value, in-memory has newer value
        NoteScrollPositionManager.shared.record(noteId: "note-1", scrollTop: 100.0)
        try NoteScrollPositionManager.shared.saveNow()

        // After reset, record a newer value before loading DB
        NoteScrollPositionManager.shared.resetForTesting()
        NoteScrollPositionManager.shared.record(noteId: "note-1", scrollTop: 999.0)
        try NoteScrollPositionManager.shared.loadFromDBSync()

        // In-memory value (999) should win over DB value (100)
        XCTAssertEqual(NoteScrollPositionManager.shared.getState(noteId: "note-1")?.scrollTop, 999.0)
    }

    // MARK: - Timer and DI seam

    func testHasPendingSaveAfterRecord() {
        NoteScrollPositionManager.shared.appStateWriter = { _, _ in }
        NoteScrollPositionManager.shared.record(noteId: "test-note", scrollTop: 42.0)
        XCTAssertTrue(NoteScrollPositionManager.shared.hasPendingSave, "record() should schedule a debounced save")
    }

    func testSaveNowCancelsPendingTimer() throws {
        NoteScrollPositionManager.shared.appStateWriter = { _, _ in }
        NoteScrollPositionManager.shared.record(noteId: "test-note", scrollTop: 42.0)
        XCTAssertTrue(NoteScrollPositionManager.shared.hasPendingSave)

        _ = try NoteScrollPositionManager.shared.saveNow()
        XCTAssertFalse(NoteScrollPositionManager.shared.hasPendingSave, "saveNow() must cancel the pending timer")
    }

    func testSaveNowCallsDatabaseWriteViaInjectedWriter() throws {
        var writtenKey: AppStateKey?
        var writtenValue: String?
        NoteScrollPositionManager.shared.appStateWriter = { key, value in
            writtenKey = key
            writtenValue = value
        }

        NoteScrollPositionManager.shared.record(noteId: "note-di", scrollTop: 100.0)
        _ = try NoteScrollPositionManager.shared.saveNow()

        XCTAssertEqual(writtenKey, .noteScrollPositions)
        XCTAssertNotNil(writtenValue)
        XCTAssertTrue(writtenValue?.contains("note-di") == true)
    }

    func testSaveNowWritesEvenWithNoPendingTimer() throws {
        var writeCount = 0
        NoteScrollPositionManager.shared.appStateWriter = { _, _ in writeCount += 1 }

        _ = try NoteScrollPositionManager.shared.saveNow()

        XCTAssertFalse(NoteScrollPositionManager.shared.hasPendingSave)
        XCTAssertEqual(writeCount, 1, "saveNow() should write the current cache even with no timer pending")
    }

    // MARK: - Eviction

    func testEvictsOldestWhenExceedingMaxEntries() throws {
        // Record 101 notes
        for i in 0..<101 {
            NoteScrollPositionManager.shared.record(noteId: "note-\(i)", scrollTop: CGFloat(i))
        }
        try NoteScrollPositionManager.shared.saveNow()
        NoteScrollPositionManager.shared.resetForTesting()
        try NoteScrollPositionManager.shared.loadFromDBSync()

        // After eviction, only 100 entries should exist
        var count = 0
        for i in 0..<101 {
            if NoteScrollPositionManager.shared.getState(noteId: "note-\(i)") != nil {
                count += 1
            }
        }
        XCTAssertEqual(count, 100)
        // note-0 (oldest) should be evicted
        XCTAssertNil(NoteScrollPositionManager.shared.getState(noteId: "note-0"))
    }
}
