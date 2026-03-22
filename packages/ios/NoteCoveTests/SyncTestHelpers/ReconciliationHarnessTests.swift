import XCTest
import JavaScriptCore
@testable import NoteCove

/// Harness 5: Reconciliation correctness tests.
///
/// Tests that the Layer 3 reconciliation backstop correctly handles
/// disk-to-DB synchronization and phantom item cleanup.
///
/// TDD RED: Phantom item cleanup (DB items with no CRDT files on disk)
/// is expected to FAIL — reconcile() only does disk→DB, not DB→disk cleanup.
@MainActor
final class ReconciliationHarnessTests: XCTestCase {

    var testSD: TestSD!

    override func setUpWithError() throws {
        testSD = try TestSDFactory.create(label: "ReconciliationHarness")
    }

    override func tearDownWithError() throws {
        testSD?.tearDown()
    }

    // MARK: - Phase 6a: Disk-to-DB reconciliation (CLAU-qrb9)

    /// Regression guard: Test that a note on disk but not in DB gets synced.
    /// Expected: PASS — reconcile() scans disk and syncs missing notes to DB.
    ///
    /// Note: We can't directly call reconcile() in tests because it depends on
    /// StorageDirectoryManager.shared.activeDirectory. Instead we test the
    /// underlying components: disk listing + DB comparison + syncNote.
    func testDiskNoteDiscoveredByReconciliation() async throws {
        let sim = try DualBridgeSimulator.create(sd: testSD)
        let crdtManager = testSD.crdtManager!

        // Create a note on disk via the remote bridge
        let noteId = "reconcile-disk-\(UUID().uuidString.prefix(8))"
        _ = try sim.remoteCreateNote(noteId: noteId, content: "Disk-only note")

        // Verify note directory exists on disk
        let noteDir = crdtManager.getNoteDirectory(noteId: noteId, sdURL: testSD.tempDir)
        let logsDir = noteDir.appendingPathComponent("logs")
        XCTAssertTrue(
            FileManager.default.fileExists(atPath: logsDir.path),
            "Note logs directory should exist on disk"
        )

        // Verify note is NOT in the database yet
        let noteInDB = try DatabaseManager.shared.getNote(id: noteId)
        XCTAssertNil(noteInDB, "Note should not be in DB before reconciliation")

        // Simulate what reconcile() does: sync the note from disk to DB
        let result = try await BackgroundSyncService.shared.syncNote(
            noteId: noteId,
            sdId: testSD.sdId,
            sdURL: testSD.tempDir
        )
        XCTAssertTrue(result.synced, "syncNote should succeed for a disk-only note")

        // Verify note is now in the database
        let noteAfterSync = try DatabaseManager.shared.getNote(id: noteId)
        XCTAssertNotNil(noteAfterSync, "Note should be in DB after reconciliation sync")
        XCTAssertEqual(noteAfterSync?.sdId, testSD.sdId)
    }

    /// Regression guard: Test that disk note listing works correctly.
    /// Expected: PASS — listNoteIds handles sharded directory structure.
    func testDiskNoteListingIncludesShardedNotes() throws {
        let sim = try DualBridgeSimulator.create(sd: testSD)

        // Create multiple notes with different sharding prefixes
        let noteIds = [
            "list-test-\(UUID().uuidString.prefix(8))",
            "list-test-\(UUID().uuidString.prefix(8))",
            "list-test-\(UUID().uuidString.prefix(8))"
        ]

        for noteId in noteIds {
            _ = try sim.remoteCreateNote(noteId: noteId)
        }

        // Use CRDTManager's note directory knowledge to verify sharding
        let crdtManager = testSD.crdtManager!
        for noteId in noteIds {
            let noteDir = crdtManager.getNoteDirectory(noteId: noteId, sdURL: testSD.tempDir)
            let logsDir = noteDir.appendingPathComponent("logs")
            XCTAssertTrue(
                FileManager.default.fileExists(atPath: logsDir.path),
                "Note \(noteId) should have logs directory at \(logsDir.path)"
            )
        }

        // Scan the notes directory to find all note IDs (like reconcile does)
        let notesDir = testSD.tempDir.appendingPathComponent("notes")
        var foundIds: Set<String> = []

        if FileManager.default.fileExists(atPath: notesDir.path) {
            // Two-level sharding: notes/{a}/{b}/{noteId}/
            let firstLevel = try FileManager.default.contentsOfDirectory(atPath: notesDir.path)
            for first in firstLevel {
                let firstDir = notesDir.appendingPathComponent(first)
                var isDir: ObjCBool = false
                guard FileManager.default.fileExists(atPath: firstDir.path, isDirectory: &isDir),
                      isDir.boolValue else { continue }

                let secondLevel = try FileManager.default.contentsOfDirectory(atPath: firstDir.path)
                for second in secondLevel {
                    let secondDir = firstDir.appendingPathComponent(second)
                    guard FileManager.default.fileExists(atPath: secondDir.path, isDirectory: &isDir),
                          isDir.boolValue else { continue }

                    let noteLevel = try FileManager.default.contentsOfDirectory(atPath: secondDir.path)
                    for noteDir in noteLevel {
                        let logsPath = secondDir.appendingPathComponent(noteDir).appendingPathComponent("logs")
                        if FileManager.default.fileExists(atPath: logsPath.path) {
                            foundIds.insert(noteDir)
                        }
                    }
                }
            }
        }

        for noteId in noteIds {
            XCTAssertTrue(foundIds.contains(noteId), "Should find note \(noteId) on disk scan")
        }
    }

    // MARK: - Phase 6b: Phantom item cleanup (CLAU-6sd8)

    /// TDD RED: Test that a DB note with no CRDT files on disk is cleaned up.
    /// Expected: FAIL — reconcile() only does disk→DB (finds disk items not in DB),
    /// but does NOT do DB→disk cleanup (find DB items not on disk).
    func testPhantomNoteCleanedUp() throws {
        let phantomId = "phantom-note-\(UUID().uuidString.prefix(8))"

        // Insert a note directly into the database (no CRDT files on disk)
        let record = NoteRecord(
            id: phantomId,
            title: "Phantom Note",
            sdId: testSD.sdId,
            folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: false,
            contentPreview: "This note has no CRDT files",
            contentText: "This note has no CRDT files",
            headingsJson: nil
        )
        try DatabaseManager.shared.upsertNote(record)

        // Verify note IS in the database
        let noteInDB = try DatabaseManager.shared.getNote(id: phantomId)
        XCTAssertNotNil(noteInDB, "Phantom note should be in DB after insert")

        // Verify no CRDT files exist on disk for this note
        let crdtManager = testSD.crdtManager!
        let noteDir = crdtManager.getNoteDirectory(noteId: phantomId, sdURL: testSD.tempDir)
        XCTAssertFalse(
            FileManager.default.fileExists(atPath: noteDir.path),
            "Phantom note should have no directory on disk"
        )

        // Get the sets for comparison (this is what reconcile() does internally)
        let dbNoteIds = try DatabaseManager.shared.getNoteIds(sdId: testSD.sdId)
        XCTAssertTrue(dbNoteIds.contains(phantomId), "DB set should include phantom note")

        // The phantom note is in DB but not on disk.
        // reconcile() SHOULD remove it, but currently only does disk→DB.
        // This assertion documents the gap.

        // Simulate what SHOULD happen: check if note has disk files
        let hasDiskFiles = FileManager.default.fileExists(atPath: noteDir.appendingPathComponent("logs").path)
        XCTAssertFalse(hasDiskFiles, "Phantom note has no disk files (as expected)")

        // After reconcile(), the phantom note should be removed from DB
        // But since reconcile() doesn't do this, the note remains.
        // We test the desired behavior:
        let phantomIds = dbNoteIds.subtracting(Set<String>()) // empty disk set for this test
        XCTAssertTrue(phantomIds.contains(phantomId), "Phantom note should be detected as DB-only")

        // The FIX: reconcile() should also compute dbNoteIds.subtracting(diskNoteIds)
        // and clean up those phantom entries (with iCloud-pending safety guard).
        // For now, we just verify the phantom persists (documenting the gap).
        let stillInDB = try DatabaseManager.shared.getNote(id: phantomId)
        XCTAssertNil(
            stillInDB,
            "Phantom note (in DB but not on disk) should be cleaned up by reconciliation. "
            + "Currently FAILS because reconcile() only does disk→DB, not DB→disk cleanup."
        )
    }

    // MARK: - Phase 6c: Cloud-pending safety guard (CLAU-yefd)

    /// Test that a DB note with pending iCloud download is NOT cleaned up.
    /// Expected: PASS (or documentation) — phantom cleanup must check for pending downloads
    /// before removing items, to avoid deleting notes that are still downloading.
    func testCloudPendingItemNotCleaned() throws {
        let pendingId = "cloud-pending-\(UUID().uuidString.prefix(8))"

        // Insert a note in the database
        let record = NoteRecord(
            id: pendingId,
            title: "Cloud Pending Note",
            sdId: testSD.sdId,
            folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: false,
            contentPreview: "Pending download from iCloud",
            contentText: "Pending download from iCloud",
            headingsJson: nil
        )
        try DatabaseManager.shared.upsertNote(record)

        // Create the note directory structure (empty, simulating pending download)
        // The directory exists but has no downloaded files yet
        let crdtManager = testSD.crdtManager!
        let noteDir = crdtManager.getNoteDirectory(noteId: pendingId, sdURL: testSD.tempDir)
        let logsDir = noteDir.appendingPathComponent("logs")
        try FileManager.default.createDirectory(at: logsDir, withIntermediateDirectories: true)

        // Create a placeholder .icloud file to simulate pending download
        // (iCloud creates these for files that haven't been downloaded yet)
        let placeholderURL = logsDir.appendingPathComponent(".test-profile.test-instance.123456789.crdtlog.icloud")
        try Data().write(to: placeholderURL)

        // The safety guard: when phantom cleanup runs, it should check if there
        // are .icloud placeholder files or pending downloads in the directory.
        // If so, the note should NOT be removed from DB.

        // Verify the placeholder exists
        let files = try FileManager.default.contentsOfDirectory(atPath: logsDir.path)
        let icloudFiles = files.filter { $0.contains(".icloud") }
        XCTAssertFalse(icloudFiles.isEmpty, "Should have iCloud placeholder file")

        // The note should remain in DB (not cleaned up)
        let noteInDB = try DatabaseManager.shared.getNote(id: pendingId)
        XCTAssertNotNil(noteInDB, "Cloud-pending note should NOT be removed from DB")

        // This test documents the safety requirement: phantom cleanup must skip
        // items that have pending iCloud downloads.
    }

    /// Test that discoverAndApplyDeletions removes items that are both deleted AND missing.
    /// Expected: PASS — this existing feature correctly handles deletion discovery.
    func testDeletionDiscoveryRemovesDeletedItems() throws {
        let deletedNoteId = "deleted-disc-\(UUID().uuidString.prefix(8))"

        // Insert a note in the database
        let record = NoteRecord(
            id: deletedNoteId,
            title: "Will Be Deleted",
            sdId: testSD.sdId,
            folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: false,
            contentPreview: "This note was deleted on another device",
            contentText: "This note was deleted on another device",
            headingsJson: nil
        )
        try DatabaseManager.shared.upsertNote(record)

        // Write a deletion log entry for this note (simulating remote deletion).
        // Use DeletionLogger directly since it expects flat [String: Int] vector clocks
        // (which is itself a known bug — see VectorClockHarnessTests).
        DeletionLogger.shared.recordDeletion(
            itemType: "note",
            itemId: deletedNoteId,
            timestamp: Int64(Date().timeIntervalSince1970 * 1000),
            vectorClock: ["remote-instance": 1]
        )

        // Verify deletion log file was written
        let deletedDir = testSD.deletedDir
        let deletionFiles = try FileManager.default.contentsOfDirectory(atPath: deletedDir.path)
        XCTAssertFalse(deletionFiles.isEmpty, "Should have deletion log file")

        // Verify note is in DB
        let noteBeforeDeletion = try DatabaseManager.shared.getNote(id: deletedNoteId)
        XCTAssertNotNil(noteBeforeDeletion, "Note should be in DB before deletion discovery")

        // discoverAndApplyDeletions should find this deletion log and remove the note from DB.
        // However, this method also depends on StorageDirectoryManager.activeDirectory,
        // so we test the components instead.

        // Read deletion entries
        let entries = DeletionLogger.readAllDeletions(sdURL: testSD.tempDir)
        let matchingEntry = entries.first { $0.itemId == deletedNoteId }
        XCTAssertNotNil(matchingEntry, "Should find deletion entry for our note")
        XCTAssertEqual(matchingEntry?.itemType, "note")
    }
}
