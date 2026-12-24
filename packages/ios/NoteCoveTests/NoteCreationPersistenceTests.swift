import XCTest
import JavaScriptCore
@testable import NoteCove

/// Regression guard for: newly-created iOS notes vanish and fail to replicate.
///
/// Three compounding bugs:
/// 1. createNote() never calls initializeNote(), so extractNoteMetadata() returns
///    deleted:true → note is upserted with deleted=true → invisible in all queries.
/// 2. createNewNote() hardcodes sequenceNumber:1 without getNextSequenceNumber(),
///    causing a collision when the first saveNoteUpdate() also returns seq=1.
/// 3. flushPendingChanges() (TS) only fires when autoSaveTimer is set.
@MainActor
final class NoteCreationPersistenceTests: XCTestCase {
    var crdtManager: CRDTManager!
    var tempDir: URL!
    var testDatabaseURL: URL!
    var sdId: String!

    override func setUp() async throws {
        testDatabaseURL = FileManager.default.temporaryDirectory
            .appendingPathComponent("note-creation-\(UUID().uuidString).sqlite")
        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)

        tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("NoteCreationTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)

        let notesDir = tempDir.appendingPathComponent("notes")
        try FileManager.default.createDirectory(at: notesDir, withIntermediateDirectories: true)
        let activityDir = tempDir.appendingPathComponent("activity")
        try FileManager.default.createDirectory(at: activityDir, withIntermediateDirectories: true)

        sdId = "test-sd-\(UUID().uuidString.prefix(8))"
        try sdId.write(to: tempDir.appendingPathComponent("SD_ID"), atomically: true, encoding: .utf8)

        StorageDirectoryManager.shared.setTestDirectory(url: tempDir, id: sdId)

        crdtManager = CRDTManager.shared
        if !crdtManager.isInitialized {
            try await crdtManager.initialize()
        }
    }

    override func tearDown() async throws {
        await crdtManager?.clearCache()
        if let tempDir = tempDir {
            try? FileManager.default.removeItem(at: tempDir)
        }
        StorageDirectoryManager.shared.clearTestDirectory()
    }

    // MARK: - Bug 1: Note metadata and DB persistence

    /// createNewNote() must write a CRDT log file with metadata so that
    /// extractNoteMetadata returns a valid (non-deleted) note.
    func testCreateNewNoteWritesCRDTLogFile() async throws {
        let noteId = try await crdtManager.createNewNote()

        // Mirror getNoteDirectory sharding: {SD}/notes/{a}/{b}/{noteId}/
        let a = String(noteId.prefix(1)).lowercased()
        let b = String(noteId.dropFirst().prefix(1)).lowercased()
        let noteDir = tempDir
            .appendingPathComponent("notes")
            .appendingPathComponent(a)
            .appendingPathComponent(b)
            .appendingPathComponent(noteId)
        let logsDir = noteDir.appendingPathComponent("logs")

        XCTAssertTrue(
            FileManager.default.fileExists(atPath: logsDir.path),
            "Logs directory must exist after note creation"
        )

        let logFiles = try FileManager.default.contentsOfDirectory(
            at: logsDir, includingPropertiesForKeys: nil
        ).filter { $0.lastPathComponent.hasSuffix(".crdtlog") }

        XCTAssertGreaterThan(logFiles.count, 0, "At least one CRDT log file must be written")
    }

    /// The CRDT written at creation must contain valid metadata so that
    /// loadNoteInfo doesn't treat the note as deleted.
    func testCreateNewNoteHasValidMetadata() async throws {
        let noteId = try await crdtManager.createNewNote()

        let noteInfo = try await crdtManager.loadNoteInfo(noteId: noteId)

        XCTAssertFalse(noteInfo.deleted,
            "Note created by createNewNote() must NOT be deleted. " +
            "Bug: createNote() without initializeNote() causes extractNoteMetadata to return deleted:true.")
        XCTAssertEqual(noteInfo.id, noteId, "Note ID in CRDT must match the returned note ID")
    }

    /// createNewNote() must upsert the new note into the database with deleted=false.
    func testCreateNewNoteSyncsToDatabaseAsNotDeleted() async throws {
        let noteId = try await crdtManager.createNewNote()

        let record = try DatabaseManager.shared.getNote(id: noteId)
        XCTAssertNotNil(record, "createNewNote() must insert the note into the database")
        XCTAssertFalse(
            record?.deleted ?? true,
            "Note in database must have deleted=false. " +
            "Bug: without initializeNote(), extractNoteMetadata returns deleted:true and " +
            "the note is upserted as deleted, making it invisible after the first DB refresh.")
    }

    /// The database record must have the correct sdId.
    func testCreateNewNoteDatabaseRecordHasCorrectSdId() async throws {
        let noteId = try await crdtManager.createNewNote()

        let record = try DatabaseManager.shared.getNote(id: noteId)
        XCTAssertNotNil(record, "Note record must exist in database")
        XCTAssertEqual(record?.sdId, sdId, "Database record must have the active SD's ID")
    }
}

/// Regression guard for: createNewNote() hardcodes sequenceNumber:1 without
/// calling getNextSequenceNumber(), causing the first saveNoteUpdate() to also
/// return seq=1 — duplicating the sequence number in the activity log.
/// Cross-device sync deduplicates and skips the second entry, so note content
/// never replicates.
@MainActor
final class NoteSequenceNumberTests: XCTestCase {
    var crdtManager: CRDTManager!
    var tempDir: URL!
    var testDatabaseURL: URL!
    var sdId: String!

    override func setUp() async throws {
        testDatabaseURL = FileManager.default.temporaryDirectory
            .appendingPathComponent("note-seqnum-\(UUID().uuidString).sqlite")
        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)

        tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("NoteSeqNumTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)

        let notesDir = tempDir.appendingPathComponent("notes")
        try FileManager.default.createDirectory(at: notesDir, withIntermediateDirectories: true)
        let activityDir = tempDir.appendingPathComponent("activity")
        try FileManager.default.createDirectory(at: activityDir, withIntermediateDirectories: true)

        sdId = "test-sd-\(UUID().uuidString.prefix(8))"
        try sdId.write(to: tempDir.appendingPathComponent("SD_ID"), atomically: true, encoding: .utf8)

        StorageDirectoryManager.shared.setTestDirectory(url: tempDir, id: sdId)

        crdtManager = CRDTManager.shared
        if !crdtManager.isInitialized {
            try await crdtManager.initialize()
        }
    }

    override func tearDown() async throws {
        await crdtManager?.clearCache()
        if let tempDir = tempDir {
            try? FileManager.default.removeItem(at: tempDir)
        }
        StorageDirectoryManager.shared.clearTestDirectory()
    }

    /// createNewNote() must record seq=1 via getNextSequenceNumber(), advancing
    /// the internal counter. The next getNextSequenceNumber call must return 2.
    func testCreateNewNoteSequenceNumberNotDuplicated() async throws {
        let activityDir = tempDir.appendingPathComponent("activity")
        ActivityLogger.shared.configureForTesting(
            profileId: "test-profile",
            instanceId: "test-instance",
            activityDir: activityDir
        )

        let noteId = try await crdtManager.createNewNote()

        // After createNewNote() records seq=1, the next sequence must be 2.
        let nextSeq = await MainActor.run { ActivityLogger.shared.getNextSequenceNumber(for: noteId) }
        XCTAssertEqual(nextSeq, 2,
            "After createNewNote() records seq=1 via getNextSequenceNumber, " +
            "the next call must return 2. " +
            "Bug: createNewNote() hardcodes sequenceNumber:1 without calling " +
            "getNextSequenceNumber(), so the counter stays at 0 and the first " +
            "saveNoteUpdate() also returns seq=1, duplicating the activity log entry.")
    }

    /// The second sequence number call (simulating first saveNoteUpdate) must be 2,
    /// not 1 — confirming there is no collision.
    func testFirstSaveUpdateGetsSequence2() async throws {
        let activityDir = tempDir.appendingPathComponent("activity")
        ActivityLogger.shared.configureForTesting(
            profileId: "test-profile",
            instanceId: "test-instance",
            activityDir: activityDir
        )

        let noteId = try await crdtManager.createNewNote()

        // Simulate what saveNoteUpdate() calls internally
        let seq = await MainActor.run { ActivityLogger.shared.getNextSequenceNumber(for: noteId) }
        XCTAssertEqual(seq, 2,
            "First saveNoteUpdate() must use seq=2, not seq=1. " +
            "seq=1 is reserved for note creation via createNewNote().")
    }
}
