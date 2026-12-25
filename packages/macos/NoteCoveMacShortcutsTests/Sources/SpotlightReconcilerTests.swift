import XCTest
import AppIntents
import NoteCoveIntents
@testable import NoteCoveMacShortcuts

/// Test double for `SpotlightIndexing`. Records calls instead of touching the real on-device
/// Spotlight index. Duplicated from NoteCove's (iOS) SpotlightSyncCoordinatorTests, since the
/// NoteCoveMacShortcutsTests target cannot import that test module either.
final class FakeSpotlightIndexing: SpotlightIndexing, @unchecked Sendable {
    struct IndexCall: Equatable {
        let identifiers: [String]
        let entityType: String
        let priority: Int
    }

    struct DeleteCall: Equatable {
        let identifiers: [String]
        let type: String
    }

    private(set) var indexCalls: [IndexCall] = []
    private(set) var deleteCalls: [DeleteCall] = []

    func index<Entity: IndexedEntity>(entities: [Entity], priority: Int) async throws {
        let identifiers = entities.map { String(describing: $0.id) }
        indexCalls.append(IndexCall(identifiers: identifiers, entityType: String(describing: Entity.self), priority: priority))
    }

    func deleteIdentifiers(_ identifiers: [String], ofType type: String) async throws {
        deleteCalls.append(DeleteCall(identifiers: identifiers.sorted(), type: type))
    }
}

private func makeStorageDir(id: String = "sd1", encrypted: Bool = false, locked: Bool = false) -> [String: Any] {
    ["id": id, "name": "SD \(id)", "path": "/tmp/\(id)", "encrypted": encrypted, "locked": locked]
}

private func makeNote(id: String, sdId: String = "sd1") -> [String: Any] {
    ["id": id, "title": "Note \(id)", "sdId": sdId, "created": 1_000_000, "modified": 2_000_000,
     "deleted": false, "pinned": false]
}

private func makeTask(id: String, sdId: String = "sd1") -> [String: Any] {
    ["id": id, "title": "Task \(id)", "projectId": "proj1", "stateId": "todo", "sdId": sdId,
     "created": 1_000_000, "modified": 2_000_000]
}

private func makeFolder(id: String, sdId: String = "sd1") -> [String: Any] {
    ["id": id, "name": "Folder \(id)", "sdId": sdId]
}

private func settingJSON(enabled: Bool, forcedOff: Bool = false) -> [String: Any] {
    ["enabled": enabled, "forcedOff": forcedOff]
}

/// Tests for `SpotlightReconciler`'s full bulk-list diff: given the CLI API's current snapshot of
/// notes/tasks/folders (as returned by their respective bulk-list endpoints), diff it against what
/// was indexed on the previous pass and call the shared `NoteCoveIntents` `SpotlightIndexing`
/// implementation with the correct index/delete calls. Per Plan Questions 2 (Q10/Q11): trash
/// de-indexes immediately, modeled simply as the item disappearing from the bulk list (since
/// `GET /cli/notes` and `GET /cli/tasks` already exclude trashed items server-side); encrypted+locked
/// SDs are excluded by default (cross-referenced by `sdId` against `GET /cli/storage-dirs`);
/// encrypted+unlocked SDs are indexed only when `GET /cli/settings/spotlight-index-encrypted` reports
/// `enabled: true` (which the server itself forces to `false` in paranoid mode — the reconciler has
/// no separate paranoid-mode branch of its own); re-locking an SD de-indexes its previously-indexed
/// items again.
///
/// Projects are out of scope here: neither `CLIProjectResponse` nor `ProjectEntity` carries an
/// `sdId` to evaluate eligibility against — the same gap `SpotlightSyncCoordinator` has on iOS.
final class SpotlightReconcilerTests: XCTestCase {
    private var transport: MockHTTPTransport!
    private var apiClient: CLIAPIClient!
    private var indexing: FakeSpotlightIndexing!
    private var reconciler: SpotlightReconciler!

    override func setUp() async throws {
        transport = MockHTTPTransport()
        apiClient = CLIAPIClient(transport: transport, bearerToken: "test-secret")
        indexing = FakeSpotlightIndexing()
        reconciler = SpotlightReconciler(apiClient: apiClient, spotlightIndexing: indexing)
    }

    /// Queues one reconcile pass worth of responses, in the order `SpotlightReconciler.reconcile()`
    /// calls the CLI API: storage dirs, the encrypted-SD-indexing setting, notes, tasks, folders.
    private func queuePass(
        storageDirs: [[String: Any]] = [makeStorageDir()],
        settingEnabled: Bool = false,
        settingForcedOff: Bool = false,
        notes: [[String: Any]] = [],
        tasks: [[String: Any]] = [],
        folders: [[String: Any]] = []
    ) {
        transport.enqueue(json: storageDirs)
        transport.enqueue(json: settingJSON(enabled: settingEnabled, forcedOff: settingForcedOff))
        transport.enqueue(json: ["notes": notes])
        transport.enqueue(json: tasks)
        transport.enqueue(json: ["folders": folders])
    }

    func testIndexesAllEligibleItemsOnFirstReconcile() async throws {
        queuePass(notes: [makeNote(id: "n1")], tasks: [makeTask(id: "t1")], folders: [makeFolder(id: "f1")])

        try await reconciler.reconcile()

        XCTAssertTrue(indexing.indexCalls.contains(
            FakeSpotlightIndexing.IndexCall(identifiers: ["n1"], entityType: "NoteEntity", priority: 0)))
        XCTAssertTrue(indexing.indexCalls.contains(
            FakeSpotlightIndexing.IndexCall(identifiers: ["t1"], entityType: "TaskEntity", priority: 0)))
        XCTAssertTrue(indexing.indexCalls.contains(
            FakeSpotlightIndexing.IndexCall(identifiers: ["f1"], entityType: "FolderEntity", priority: 0)))
        XCTAssertTrue(indexing.deleteCalls.isEmpty)
    }

    func testDeletesItemsRemovedFromCurrentBulkList() async throws {
        queuePass(notes: [makeNote(id: "n1"), makeNote(id: "n2")])
        try await reconciler.reconcile()

        queuePass(notes: [makeNote(id: "n1")])
        try await reconciler.reconcile()

        XCTAssertTrue(indexing.deleteCalls.contains(
            FakeSpotlightIndexing.DeleteCall(identifiers: ["n2"], type: "NoteEntity")))
    }

    func testTrashedItemIsDeIndexedLikeAnyOtherRemoval() async throws {
        // GET /cli/notes already excludes trashed notes server-side, so a trashed note simply
        // disappears from the bulk list on the next pass — same mechanism as any other removal.
        queuePass(notes: [makeNote(id: "n1")])
        try await reconciler.reconcile()

        queuePass(notes: [])
        try await reconciler.reconcile()

        XCTAssertEqual(indexing.deleteCalls, [
            FakeSpotlightIndexing.DeleteCall(identifiers: ["n1"], type: "NoteEntity"),
        ])
    }

    func testReindexesChangedItemOnSubsequentReconcile() async throws {
        queuePass(notes: [makeNote(id: "n1")])
        try await reconciler.reconcile()

        queuePass(notes: [makeNote(id: "n1")])
        try await reconciler.reconcile()

        XCTAssertEqual(indexing.indexCalls.filter { $0.entityType == "NoteEntity" }.count, 2)
        XCTAssertTrue(indexing.deleteCalls.isEmpty)
    }

    func testExcludesItemsFromLockedEncryptedSDByDefault() async throws {
        queuePass(
            storageDirs: [makeStorageDir(id: "sd1", encrypted: true, locked: true)],
            notes: [makeNote(id: "n1", sdId: "sd1")]
        )

        try await reconciler.reconcile()

        XCTAssertTrue(indexing.indexCalls.isEmpty)
        XCTAssertTrue(indexing.deleteCalls.isEmpty)
    }

    func testExcludesItemsFromUnlockedEncryptedSDWhenOptInDisabled() async throws {
        queuePass(
            storageDirs: [makeStorageDir(id: "sd1", encrypted: true, locked: false)],
            settingEnabled: false,
            notes: [makeNote(id: "n1", sdId: "sd1")]
        )

        try await reconciler.reconcile()

        XCTAssertTrue(indexing.indexCalls.isEmpty)
    }

    func testIndexesItemsFromUnlockedEncryptedSDWhenOptInEnabled() async throws {
        queuePass(
            storageDirs: [makeStorageDir(id: "sd1", encrypted: true, locked: false)],
            settingEnabled: true,
            notes: [makeNote(id: "n1", sdId: "sd1")]
        )

        try await reconciler.reconcile()

        XCTAssertEqual(indexing.indexCalls, [
            FakeSpotlightIndexing.IndexCall(identifiers: ["n1"], entityType: "NoteEntity", priority: 0),
        ])
    }

    func testDeIndexesItemsWhenEncryptedSDBecomesLockedAfterBeingIndexed() async throws {
        queuePass(
            storageDirs: [makeStorageDir(id: "sd1", encrypted: true, locked: false)],
            settingEnabled: true,
            notes: [makeNote(id: "n1", sdId: "sd1")]
        )
        try await reconciler.reconcile()

        queuePass(
            storageDirs: [makeStorageDir(id: "sd1", encrypted: true, locked: true)],
            settingEnabled: true,
            notes: [makeNote(id: "n1", sdId: "sd1")]
        )
        try await reconciler.reconcile()

        XCTAssertEqual(indexing.deleteCalls, [
            FakeSpotlightIndexing.DeleteCall(identifiers: ["n1"], type: "NoteEntity"),
        ])
    }

    func testServerForcedOffSettingExcludesEncryptedUnlockedItemsEvenIfPreviouslyEnabled() async throws {
        // The server reports forcedOff (e.g. paranoid mode) via the same `enabled: false` the
        // reconciler already honors — it has no separate paranoid-mode branch of its own.
        queuePass(
            storageDirs: [makeStorageDir(id: "sd1", encrypted: true, locked: false)],
            settingEnabled: false, settingForcedOff: true,
            notes: [makeNote(id: "n1", sdId: "sd1")]
        )

        try await reconciler.reconcile()

        XCTAssertTrue(indexing.indexCalls.isEmpty)
    }

    func testTracksEntityTypesIndependently() async throws {
        queuePass(notes: [makeNote(id: "n1")], folders: [makeFolder(id: "f1")])
        try await reconciler.reconcile()

        // Removing all notes must not affect the independently-tracked folder entry.
        queuePass(notes: [], folders: [makeFolder(id: "f1")])
        try await reconciler.reconcile()

        XCTAssertEqual(indexing.deleteCalls, [
            FakeSpotlightIndexing.DeleteCall(identifiers: ["n1"], type: "NoteEntity"),
        ])
    }

    func testFetchesStorageDirsAndSettingBeforeBulkLists() async throws {
        queuePass(notes: [makeNote(id: "n1")])

        try await reconciler.reconcile()

        XCTAssertEqual(transport.requests[0].path, "/cli/storage-dirs")
        XCTAssertEqual(transport.requests[1].path, "/cli/settings/spotlight-index-encrypted")
    }
}
