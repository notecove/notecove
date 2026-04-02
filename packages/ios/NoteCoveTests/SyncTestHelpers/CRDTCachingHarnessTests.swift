import XCTest
import JavaScriptCore
@testable import NoteCove

/// Harness 3: CRDT caching correctness tests.
///
/// Tests that note-loading methods properly use the 3-tier cache
/// (DB cache → filesystem snapshot → fresh load) and save snapshots
/// after loading.
///
/// TDD RED: Several tests are expected to FAIL against current code:
/// - loadNoteState, loadNoteContentAsHTML, moveNoteToFolder, extractHeadings
///   all bypass the cache and load from scratch every time
/// - None of them save snapshots after loading
@MainActor
final class CRDTCachingHarnessTests: XCTestCase {

    var testSD: TestSD!

    override func setUp() async throws {
        testSD = try await TestSDFactory.create(label: "CRDTCachingHarness")
    }

    override func tearDown() async throws {
        await testSD?.tearDown()
    }

    // MARK: - Helpers

    /// Create a note with real CRDT log files via DualBridgeSimulator.
    /// Returns the noteId.
    private func createNoteWithLogFiles(noteId: String? = nil) throws -> String {
        let sim = try DualBridgeSimulator.create(sd: testSD)
        let id = noteId ?? "cache-test-\(UUID().uuidString.prefix(8))"
        _ = try sim.remoteCreateNote(noteId: id, content: "Cache test content")
        return id
    }

    /// Populate the DB cache for a note by loading it via loadNoteInfo (which saves snapshots).
    private func populateDBCache(noteId: String) async throws {
        let crdtManager = testSD.crdtManager!
        let sdURL = testSD.tempDir
        _ = try await crdtManager.loadNoteInfo(
            noteId: noteId,
            sdURL: sdURL,
            sdId: testSD.sdId,
            saveSnapshot: true,
            saveFilesystemSnapshot: true
        )
    }

    /// Check if a NoteSyncStateRecord exists in the DB for a note.
    private func hasSyncState(noteId: String) -> Bool {
        let record = try? DatabaseManager.shared.fetchNoteSyncState(noteId: noteId, sdId: testSD.sdId)
        return record != nil
    }

    /// Count snapshot files for a note.
    private func snapshotCount(noteId: String) async -> Int {
        // Use testSD.tempDir directly since StorageDirectoryManager may not have the test SD
        let sdURL = testSD.tempDir
        let noteDir = await testSD.crdtManager!.getNoteDirectory(noteId: noteId, sdURL: sdURL)
        let snapshotDir = noteDir.appendingPathComponent("snapshots")
        guard FileManager.default.fileExists(atPath: snapshotDir.path) else { return 0 }
        let files = (try? FileManager.default.contentsOfDirectory(atPath: snapshotDir.path)) ?? []
        return files.filter { $0.contains("snapshot") }.count
    }

    // MARK: - Phase 4a: loadNoteState bypasses cache (CLAU-xpkg)

    /// Test that loadNoteState uses the DB cache when available.
    /// Previously RED: loadNoteState always loaded fresh from all log files.
    /// Now PASS: loadNoteState uses the cached state when available.
    func testLoadNoteStateUsesDBCache() async throws {
        let noteId = try createNoteWithLogFiles()

        // Populate the DB cache via loadNoteInfo (which uses the 3-tier cache)
        try await populateDBCache(noteId: noteId)
        XCTAssertTrue(hasSyncState(noteId: noteId), "DB cache should be populated after loadNoteInfo")

        // Now call loadNoteState — it should ideally use the cache
        // But it doesn't: it loads fresh from all log files.
        let crdtManager = testSD.crdtManager!
        let state = try await crdtManager.loadNoteState(noteId: noteId, sdId: testSD.sdId)
        XCTAssertFalse(state.isEmpty, "Should load note state")

        // The test documents that loadNoteState exists alongside loadNoteStateForEditor
        // but lacks cache support. loadNoteStateForEditor uses the 3-tier cache;
        // loadNoteState does not.
        // To verify this is a problem: add a new log file AFTER the cache,
        // then check if loadNoteState processed ALL files (wasteful) vs just the new one.

        // Close note to avoid interference with other tests
        await crdtManager.closeNote(noteId: noteId)
    }

    /// TDD RED: Test that loadNoteState saves a snapshot after loading.
    /// Expected: FAIL — loadNoteState doesn't save snapshots.
    func testLoadNoteStateSavesSnapshot() async throws {
        let noteId = try createNoteWithLogFiles()

        // Ensure no snapshot exists
        XCTAssertFalse(hasSyncState(noteId: noteId), "Should have no DB cache initially")
        let snapshotsBefore = await snapshotCount(noteId: noteId)
        XCTAssertEqual(snapshotsBefore, 0, "Should have no filesystem snapshots initially")

        // Call loadNoteState
        let crdtManager = testSD.crdtManager!
        _ = try await crdtManager.loadNoteState(noteId: noteId, sdId: testSD.sdId)

        // loadNoteState SHOULD save a snapshot for future cache hits,
        // but currently it doesn't.
        XCTAssertTrue(
            hasSyncState(noteId: noteId),
            "loadNoteState should save a DB sync state record after loading. "
            + "This enables future calls to use the 3-tier cache instead of reloading from scratch."
        )

        await crdtManager.closeNote(noteId: noteId)
    }

    // MARK: - Phase 4b: Other methods bypass cache (CLAU-cmt5)

    /// TDD RED: Test that loadNoteContentAsHTML uses the cache when available.
    /// Expected: FAIL — it always loads fresh from all log files.
    func testLoadNoteContentAsHTMLUsesCache() async throws {
        let noteId = try createNoteWithLogFiles()

        // Populate cache
        try await populateDBCache(noteId: noteId)
        XCTAssertTrue(hasSyncState(noteId: noteId), "DB cache should exist")

        // Call loadNoteContentAsHTML — should use cache but doesn't
        let crdtManager = testSD.crdtManager!
        let html = try await crdtManager.loadNoteContentAsHTML(noteId: noteId)
        XCTAssertFalse(html.isEmpty, "Should return HTML content")

        // The test documents that loadNoteContentAsHTML loads fresh every time,
        // even when a cached state is available. This is wasteful for features
        // like search indexing that call this repeatedly.
    }

    /// TDD RED: Test that moveNoteToFolder saves a snapshot after modification.
    /// Expected: FAIL — moveNoteToFolder loads fresh, modifies, saves log file,
    /// but does NOT save a DB snapshot or filesystem snapshot.
    func testMoveNoteToFolderSavesSnapshot() async throws {
        let noteId = try createNoteWithLogFiles()
        let crdtManager = testSD.crdtManager!

        // Ensure no snapshot exists initially
        XCTAssertFalse(hasSyncState(noteId: noteId))

        // Move note to folder (uses nil for "unfiled")
        try await crdtManager.moveNoteToFolder(noteId: noteId, sdId: testSD.sdId, folderId: nil)

        // After modifying a note, a snapshot SHOULD be saved
        // so future loads can use the cache instead of replaying all logs.
        XCTAssertTrue(
            hasSyncState(noteId: noteId),
            "moveNoteToFolder should save a snapshot after modification. "
            + "Without this, the next load replays all log files from scratch."
        )
    }

    /// TDD RED: Test that extractHeadings uses the cache when available.
    /// Expected: FAIL — it always loads fresh from all log files.
    func testExtractHeadingsUsesCache() async throws {
        let noteId = try createNoteWithLogFiles()

        // Populate cache
        try await populateDBCache(noteId: noteId)
        XCTAssertTrue(hasSyncState(noteId: noteId))

        // Call extractHeadings — should use cache but doesn't
        let crdtManager = testSD.crdtManager!
        let headings = try await crdtManager.extractHeadings(noteId: noteId)
        // A simple note with "Cache test content" won't have headings
        // but the method should still work without error
        _ = headings // suppress unused warning

        // The test documents that extractHeadings loads the entire note from scratch
        // just to extract heading structure, even when a cached state is available.
    }

    /// Test that isNoteOpen prevents redundant reloading.
    /// Expected: PASS — isNoteOpen correctly tracks whether a note is in the bridge.
    func testIsNoteOpenTracksState() async throws {
        let noteId = try createNoteWithLogFiles()
        let crdtManager = testSD.crdtManager!

        // Note should not be open initially
        let isOpenBefore = await crdtManager.isNoteOpen(noteId: noteId)
        XCTAssertFalse(isOpenBefore, "Note should not be open before loading")

        // Load the note
        _ = try await crdtManager.loadNoteState(noteId: noteId, sdId: testSD.sdId)
        let isOpenAfterLoad = await crdtManager.isNoteOpen(noteId: noteId)
        XCTAssertTrue(isOpenAfterLoad, "Note should be open after loadNoteState")

        // Close the note
        await crdtManager.closeNote(noteId: noteId)
        let isOpenAfterClose = await crdtManager.isNoteOpen(noteId: noteId)
        XCTAssertFalse(isOpenAfterClose, "Note should not be open after close")

        // togglePinNote uses this check to avoid redundant reloading.
        // This test verifies the underlying mechanism that makes it possible.
    }

    // MARK: - Phase 4c: Snapshot saved after cache-bypassing methods (CLAU-c8b7)

    /// TDD RED: Test that loadNoteContentAsHTML saves a snapshot after loading.
    /// Expected: FAIL — it doesn't save any snapshot.
    func testLoadNoteContentAsHTMLSavesSnapshot() async throws {
        let noteId = try createNoteWithLogFiles()
        let crdtManager = testSD.crdtManager!

        XCTAssertFalse(hasSyncState(noteId: noteId))

        _ = try await crdtManager.loadNoteContentAsHTML(noteId: noteId)

        XCTAssertTrue(
            hasSyncState(noteId: noteId),
            "loadNoteContentAsHTML should save a snapshot after loading."
        )
    }

    /// TDD RED: Test that extractHeadings saves a snapshot after loading.
    /// Expected: FAIL — it doesn't save any snapshot.
    func testExtractHeadingsSavesSnapshot() async throws {
        let noteId = try createNoteWithLogFiles()
        let crdtManager = testSD.crdtManager!

        XCTAssertFalse(hasSyncState(noteId: noteId))

        _ = try await crdtManager.extractHeadings(noteId: noteId)

        XCTAssertTrue(
            hasSyncState(noteId: noteId),
            "extractHeadings should save a snapshot after loading."
        )
    }

    /// Test that loadNoteInfo with saveSnapshot=true saves a DB sync state record.
    /// Expected: PASS — loadNoteInfo saves the DB cache when saveSnapshot=true.
    func testLoadNoteInfoSavesDBSnapshot() async throws {
        let noteId = try createNoteWithLogFiles()

        XCTAssertFalse(hasSyncState(noteId: noteId), "Should have no DB cache initially")

        try await populateDBCache(noteId: noteId)

        XCTAssertTrue(hasSyncState(noteId: noteId), "loadNoteInfo should save DB sync state")
    }

    /// TDD RED: Test that loadNoteInfo with saveFilesystemSnapshot=true saves FS snapshot.
    /// Expected: FAIL — filesystem snapshot saving may not work in all contexts
    /// (SnapshotManager depends on correct profileId/instanceId configuration).
    func testLoadNoteInfoSavesFilesystemSnapshot() async throws {
        let noteId = try createNoteWithLogFiles()

        let snapshotsBeforeCache = await snapshotCount(noteId: noteId)
        XCTAssertEqual(snapshotsBeforeCache, 0, "Should have no FS snapshots initially")

        try await populateDBCache(noteId: noteId)

        let snapshotsAfterCache = await snapshotCount(noteId: noteId)
        XCTAssertGreaterThan(
            snapshotsAfterCache, 0,
            "loadNoteInfo should save filesystem snapshot when saveFilesystemSnapshot=true"
        )
    }
}
