import XCTest
@testable import NoteCove

/// CRDTManager's JavaScript-bridge file callbacks must read and write an encrypted SD through the
/// gateway: log files are ciphertext on disk, and a note written by one manager loads in a fresh one.
final class EncryptedSDCRDTTests: XCTestCase {
    var crdtManager: CRDTManager!
    var tempDir: URL!
    var sdId: String!

    override func setUp() async throws {
        let db = FileManager.default.temporaryDirectory.appendingPathComponent("enc-crdt-\(UUID().uuidString).sqlite")
        try await DatabaseManager.shared.setupDatabase(at: db)

        tempDir = FileManager.default.temporaryDirectory.appendingPathComponent("EncCRDT-\(UUID().uuidString)")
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

    private func logFiles(for noteId: String) async throws -> [URL] {
        let dir = await crdtManager.getNoteDirectory(noteId: noteId, sdURL: tempDir).appendingPathComponent("logs")
        return try FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)
            .filter { $0.lastPathComponent.contains(".crdtlog") }
    }

    func testNewNoteLogIsCiphertextOnDisk() async throws {
        let noteId = try await crdtManager.createNewNote()
        let files = try await logFiles(for: noteId)
        XCTAssertFalse(files.isEmpty, "createNewNote must write a log file")
        for f in files {
            let raw = try Data(contentsOf: f)
            XCTAssertEqual(raw.prefix(4), Data("NCE1".utf8), "\(f.lastPathComponent) must be NCE1 ciphertext, not a plaintext NCLG log")
        }
    }

    func testNoteWrittenToEncryptedSDLoadsAfterCacheClear() async throws {
        let noteId = try await crdtManager.createNewNote()
        await crdtManager.clearCache()

        let state = try await crdtManager.loadNoteState(noteId: noteId, sdId: sdId)
        XCTAssertFalse(state.isEmpty, "the note must load back from the encrypted logs")
        let ids = try await crdtManager.listNoteIds(sdURL: tempDir)
        XCTAssertTrue(ids.contains(noteId))
    }

    func testLockedSDRefusesToLoadNote() async throws {
        let noteId = try await crdtManager.createNewNote()
        await crdtManager.clearCache()
        SDKeyRegistry.shared.lock(root: tempDir)

        do {
            _ = try await crdtManager.loadNoteState(noteId: noteId, sdId: sdId)
            XCTFail("loading from a locked SD must not succeed")
        } catch {
            XCTAssertTrue("\(error)".contains("locked"), "expected the gateway's locked error, got \(error)")
        }
    }
}
