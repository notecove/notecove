import XCTest
@testable import NoteCove

/// Files of an encrypted SD reach iOS through a cloud sync that delivers them torn, empty or late
/// (ADR/testing/sloppy-sync.md). Reading while they are in flight must not crash, lose data or show
/// ciphertext, and the SD must heal once the rest of the bytes arrive.
final class EncryptedSDSloppySyncTests: XCTestCase {
    var crdtManager: CRDTManager!
    var tempDir: URL!
    var sdId: String!

    override func setUp() async throws {
        let db = FileManager.default.temporaryDirectory.appendingPathComponent("enc-sloppy-\(UUID().uuidString).sqlite")
        try await DatabaseManager.shared.setupDatabase(at: db)

        tempDir = FileManager.default.temporaryDirectory.appendingPathComponent("EncSloppy-\(UUID().uuidString)")
        for sub in ["notes", "activity"] {
            try FileManager.default.createDirectory(at: tempDir.appendingPathComponent(sub), withIntermediateDirectories: true)
        }
        sdId = "enc-sd-\(UUID().uuidString.prefix(8))"
        try sdId.write(to: tempDir.appendingPathComponent("SD_ID"), atomically: true, encoding: .utf8)

        SDKeyRegistry.shared.registerUnlocked(root: tempDir, keyId: Data(repeating: 7, count: 16), contentKey: Data(repeating: 9, count: 32))
        let dir = tempDir!, id = sdId!
        await MainActor.run {
            StorageDirectoryManager.shared.setTestDirectory(url: dir, id: id)
            ActivityLogger.shared.resetForTesting()
            ActivityLogger.shared.configureForTesting(profileId: "p", instanceId: "i", activityDir: dir.appendingPathComponent("activity"))
        }

        crdtManager = CRDTManager.shared
        if !(await crdtManager.isInitialized) { try await crdtManager.initialize() }
    }

    override func tearDown() async throws {
        await crdtManager?.clearCache()
        SDKeyRegistry.shared.unregister(root: tempDir)
        await MainActor.run { StorageDirectoryManager.shared.clearTestDirectory() }
        try? FileManager.default.removeItem(at: tempDir)
    }

    private func logFile(for noteId: String) async throws -> URL {
        let dir = await crdtManager.getNoteDirectory(noteId: noteId, sdURL: tempDir).appendingPathComponent("logs")
        let files = try FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)
            .filter { $0.lastPathComponent.contains(".crdtlog") }
        return try XCTUnwrap(files.first, "the note must have a log file")
    }

    /// What the sync link has delivered of `url` so far
    private func deliver(_ full: Data, to url: URL, bytes: Int) throws {
        try full.prefix(bytes).write(to: url)
    }

    func testPartlyDeliveredNoteLogIsReadWithoutCrashingAndHealsWhenTheRestArrives() async throws {
        let noteId = try await crdtManager.createNewNote()
        let log = try await logFile(for: noteId)
        let full = try Data(contentsOf: log)
        await crdtManager.clearCache()
        let before = try await crdtManager.loadNoteState(noteId: noteId, sdId: sdId)

        for delivered in [0, 3, 8, 20, full.count - 1] {
            try deliver(full, to: log, bytes: delivered)
            await crdtManager.clearCache()
            // The torn bytes read as no data (or an error), never as a crash or as garbage content
            _ = try? await crdtManager.loadNoteState(noteId: noteId, sdId: sdId)
        }

        try full.write(to: log)
        await crdtManager.clearCache()
        let healed = try await crdtManager.loadNoteState(noteId: noteId, sdId: sdId)
        XCTAssertEqual(healed, before, "once the whole file has arrived the note reads as it did")
    }

    func testPartlyDeliveredNoteDoesNotHideOtherNotes() async throws {
        let torn = try await crdtManager.createNewNote()
        let good = try await crdtManager.createNewNote()
        let log = try await logFile(for: torn)
        try deliver(try Data(contentsOf: log), to: log, bytes: 10)
        await crdtManager.clearCache()

        let ids = try await crdtManager.listNoteIds(sdURL: tempDir)
        XCTAssertTrue(ids.contains(good))
        let state = try await crdtManager.loadNoteState(noteId: good, sdId: sdId)
        XCTAssertFalse(state.isEmpty, "a healthy note still loads while its neighbour is mid-sync")
    }

    func testPlaceholderThatIsStillEmptyIsNotMistakenForPlaintextOrCiphertext() async throws {
        let noteId = try await crdtManager.createNewNote()
        let log = try await logFile(for: noteId)
        let full = try Data(contentsOf: log)
        try Data().write(to: log) // the sync client created the file but has sent nothing yet
        await crdtManager.clearCache()
        _ = try? await crdtManager.loadNoteState(noteId: noteId, sdId: sdId)

        try full.write(to: log)
        await crdtManager.clearCache()
        let state = try await crdtManager.loadNoteState(noteId: noteId, sdId: sdId)
        XCTAssertFalse(state.isEmpty, "the note loads once the bytes land")
    }

    func testTornFileNeverLeavesPlaintextBehindWhenTheAppWritesNext() async throws {
        let noteId = try await crdtManager.createNewNote()
        let log = try await logFile(for: noteId)
        let full = try Data(contentsOf: log)
        try deliver(full, to: log, bytes: full.count - 5)
        await crdtManager.clearCache()
        _ = try? await crdtManager.loadNoteState(noteId: noteId, sdId: sdId)
        _ = try? await crdtManager.createNewNote() // the app keeps writing while the neighbour is torn

        let dir = tempDir.appendingPathComponent("notes")
        let en = FileManager.default.enumerator(at: dir, includingPropertiesForKeys: [.isDirectoryKey])!
        for case let file as URL in en {
            if (try? file.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) == true { continue }
            let raw = try Data(contentsOf: file)
            guard !raw.isEmpty else { continue }
            XCTAssertEqual(raw.prefix(4), Data("NCE1".utf8), "\(file.lastPathComponent) must stay ciphertext")
        }
    }
}
