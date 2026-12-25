import XCTest
import JavaScriptCore
import NoteCoveIntents
@testable import NoteCove

/// End-to-end integration test for Spotlight indexing: drives real `CRDTManager` writes
/// (create/delete) against a real temp SQLite DB + Storage Directory, and asserts that
/// `SpotlightSyncStartup`'s real GRDB `ValueObservation` wiring reconciles those changes into
/// the correct index/delete calls on an injected fake `SpotlightIndexing` — exercising the
/// local-CRDT-edit write path end to end (CRDTManager → DatabaseManager → ValueObservation →
/// SpotlightSyncCoordinator.reconcile). Complements SpotlightSyncCoordinatorTests, which only
/// unit-tests the pure reconciliation core against a hand-fed snapshot.
@MainActor
final class SpotlightSyncIntegrationTests: XCTestCase {
    var crdtManager: CRDTManager!
    var tempDir: URL!
    var testDatabaseURL: URL!
    var sdId: String!
    var fakeIndexing: FakeSpotlightIndexing!
    var startup: SpotlightSyncStartup!

    override func setUp() async throws {
        testDatabaseURL = FileManager.default.temporaryDirectory
            .appendingPathComponent("spotlight-sync-integration-\(UUID().uuidString).sqlite")
        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)

        tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("SpotlightSyncIntegrationTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: tempDir.appendingPathComponent("notes"), withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: tempDir.appendingPathComponent("activity"), withIntermediateDirectories: true)

        sdId = "test-sd-\(UUID().uuidString.prefix(8))"
        try sdId.write(to: tempDir.appendingPathComponent("SD_ID"), atomically: true, encoding: .utf8)
        StorageDirectoryManager.shared.setTestDirectory(url: tempDir, id: sdId)

        crdtManager = CRDTManager.shared
        if !crdtManager.isInitialized {
            try await crdtManager.initialize()
        }

        fakeIndexing = FakeSpotlightIndexing()
        let coordinator = SpotlightSyncCoordinator(spotlightIndexing: fakeIndexing)
        startup = SpotlightSyncStartup(coordinator: coordinator)
        startup.setupObservation()
    }

    override func tearDown() async throws {
        startup?.reset()
        await crdtManager?.clearCache()
        if let tempDir = tempDir {
            try? FileManager.default.removeItem(at: tempDir)
        }
        StorageDirectoryManager.shared.clearTestDirectory()
    }

    private func waitUntil(timeout: TimeInterval = 2.0, _ predicate: () -> Bool) async throws {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            if predicate() { return }
            try await Task.sleep(nanoseconds: 50_000_000)
        }
        XCTFail("Timed out waiting for condition")
    }

    func testCreatingNoteIndexesItInSpotlight() async throws {
        let noteId = try await crdtManager.createNewNote()

        try await waitUntil {
            self.fakeIndexing.indexCalls.contains { $0.identifiers.contains(noteId) }
        }

        XCTAssertTrue(fakeIndexing.indexCalls.contains { $0.identifiers.contains(noteId) && $0.entityType == "NoteEntity" })
    }

    func testDeletingNoteDeIndexesItFromSpotlight() async throws {
        let noteId = try await crdtManager.createNewNote()
        try await waitUntil {
            self.fakeIndexing.indexCalls.contains { $0.identifiers.contains(noteId) }
        }

        try await crdtManager.deleteNote(noteId: noteId, sdId: sdId)

        try await waitUntil {
            self.fakeIndexing.deleteCalls.contains { $0.identifiers.contains(noteId) }
        }
        XCTAssertTrue(fakeIndexing.deleteCalls.contains { $0.identifiers.contains(noteId) && $0.type == "NoteEntity" })
    }
}
