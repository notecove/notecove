import XCTest
import AppIntents
import NoteCoveIntents
@testable import NoteCove

/// Test double for `SpotlightIndexing`. Records calls instead of touching the real on-device
/// Spotlight index. Duplicated from NoteCoveIntentsTests' FakeSpotlightIndexing: this test target
/// cannot import that package's test module.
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

/// Test double for `SpotlightSyncSDStatusProviding`.
private final class FakeSDStatusProvider: SpotlightSyncSDStatusProviding, @unchecked Sendable {
    var encryptedSDs: Set<String> = []
    var lockedSDs: Set<String> = []

    func isEncrypted(sdId: String) -> Bool { encryptedSDs.contains(sdId) }
    func isLocked(sdId: String) -> Bool { lockedSDs.contains(sdId) }
}

/// Tests for the reconciliation core of SpotlightSyncCoordinator: given a full current snapshot of
/// one entity type (as a GRDB ValueObservation's full-replace `onChange` would deliver), diff it
/// against what was previously indexed and call the SpotlightIndexing fake with the correct
/// index/delete calls. Per Plan Questions 2 (Q10/Q11): trash/soft-delete de-indexes immediately
/// (modeled simply as the item disappearing from the current snapshot, same as permanent deletion,
/// since every "observe all" DB query already filters out deleted rows); encrypted+locked SDs are
/// excluded by default; encrypted+unlocked SDs are indexed only when the opt-in setting is enabled;
/// re-locking an SD de-indexes its previously-indexed items again. Real GRDB/StorageDirectoryManager
/// wiring is exercised separately by the iOS integration test, not here.
@MainActor
final class SpotlightSyncCoordinatorTests: XCTestCase {
    private func makeNote(id: String, title: String = "Title", sdId: String = "sd1") -> NoteEntity {
        NoteEntity(id: id, title: title, storageDirectoryId: sdId)
    }

    func testIndexesAllEligibleItemsOnFirstReconcile() async throws {
        let indexing = FakeSpotlightIndexing()
        let statusProvider = FakeSDStatusProvider()
        let coordinator = SpotlightSyncCoordinator(
            spotlightIndexing: indexing,
            sdStatusProvider: statusProvider,
            indexEncryptedSDsEnabled: { false }
        )

        try await coordinator.reconcile(current: [makeNote(id: "n1")], sdId: { $0.storageDirectoryId })

        XCTAssertEqual(indexing.indexCalls, [
            FakeSpotlightIndexing.IndexCall(identifiers: ["n1"], entityType: "NoteEntity", priority: 0),
        ])
        XCTAssertTrue(indexing.deleteCalls.isEmpty)
    }

    func testDeletesItemsRemovedFromCurrentSnapshot() async throws {
        let indexing = FakeSpotlightIndexing()
        let statusProvider = FakeSDStatusProvider()
        let coordinator = SpotlightSyncCoordinator(
            spotlightIndexing: indexing,
            sdStatusProvider: statusProvider,
            indexEncryptedSDsEnabled: { false }
        )

        try await coordinator.reconcile(current: [makeNote(id: "n1"), makeNote(id: "n2")], sdId: { $0.storageDirectoryId })
        try await coordinator.reconcile(current: [makeNote(id: "n1")], sdId: { $0.storageDirectoryId })

        XCTAssertEqual(indexing.deleteCalls, [
            FakeSpotlightIndexing.DeleteCall(identifiers: ["n2"], type: "NoteEntity"),
        ])
    }

    func testTrashingAnItemDeIndexesItImmediately() async throws {
        // Trash is modeled the same way removal is: DatabaseManager's "observe all" queries already
        // filter out deleted rows, so a trashed item simply vanishes from the next current snapshot.
        let indexing = FakeSpotlightIndexing()
        let statusProvider = FakeSDStatusProvider()
        let coordinator = SpotlightSyncCoordinator(
            spotlightIndexing: indexing,
            sdStatusProvider: statusProvider,
            indexEncryptedSDsEnabled: { false }
        )

        try await coordinator.reconcile(current: [makeNote(id: "n1")], sdId: { $0.storageDirectoryId })
        try await coordinator.reconcile(current: [NoteEntity](), sdId: { $0.storageDirectoryId })

        XCTAssertEqual(indexing.deleteCalls, [
            FakeSpotlightIndexing.DeleteCall(identifiers: ["n1"], type: "NoteEntity"),
        ])
    }

    func testReindexesChangedItemContentOnSubsequentReconcile() async throws {
        let indexing = FakeSpotlightIndexing()
        let statusProvider = FakeSDStatusProvider()
        let coordinator = SpotlightSyncCoordinator(
            spotlightIndexing: indexing,
            sdStatusProvider: statusProvider,
            indexEncryptedSDsEnabled: { false }
        )

        try await coordinator.reconcile(current: [makeNote(id: "n1", title: "Old")], sdId: { $0.storageDirectoryId })
        try await coordinator.reconcile(current: [makeNote(id: "n1", title: "New")], sdId: { $0.storageDirectoryId })

        XCTAssertEqual(indexing.indexCalls.count, 2)
        XCTAssertEqual(indexing.indexCalls.last?.identifiers, ["n1"])
        XCTAssertTrue(indexing.deleteCalls.isEmpty)
    }

    func testExcludesItemsFromLockedEncryptedSDByDefault() async throws {
        let indexing = FakeSpotlightIndexing()
        let statusProvider = FakeSDStatusProvider()
        statusProvider.encryptedSDs = ["sd1"]
        statusProvider.lockedSDs = ["sd1"]
        let coordinator = SpotlightSyncCoordinator(
            spotlightIndexing: indexing,
            sdStatusProvider: statusProvider,
            indexEncryptedSDsEnabled: { false }
        )

        try await coordinator.reconcile(current: [makeNote(id: "n1", sdId: "sd1")], sdId: { $0.storageDirectoryId })

        XCTAssertTrue(indexing.indexCalls.isEmpty)
        XCTAssertTrue(indexing.deleteCalls.isEmpty)
    }

    func testExcludesItemsFromUnlockedEncryptedSDWhenOptInDisabled() async throws {
        let indexing = FakeSpotlightIndexing()
        let statusProvider = FakeSDStatusProvider()
        statusProvider.encryptedSDs = ["sd1"]
        let coordinator = SpotlightSyncCoordinator(
            spotlightIndexing: indexing,
            sdStatusProvider: statusProvider,
            indexEncryptedSDsEnabled: { false }
        )

        try await coordinator.reconcile(current: [makeNote(id: "n1", sdId: "sd1")], sdId: { $0.storageDirectoryId })

        XCTAssertTrue(indexing.indexCalls.isEmpty)
    }

    func testIndexesItemsFromUnlockedEncryptedSDWhenOptInEnabled() async throws {
        let indexing = FakeSpotlightIndexing()
        let statusProvider = FakeSDStatusProvider()
        statusProvider.encryptedSDs = ["sd1"]
        let coordinator = SpotlightSyncCoordinator(
            spotlightIndexing: indexing,
            sdStatusProvider: statusProvider,
            indexEncryptedSDsEnabled: { true }
        )

        try await coordinator.reconcile(current: [makeNote(id: "n1", sdId: "sd1")], sdId: { $0.storageDirectoryId })

        XCTAssertEqual(indexing.indexCalls, [
            FakeSpotlightIndexing.IndexCall(identifiers: ["n1"], entityType: "NoteEntity", priority: 0),
        ])
    }

    func testDeIndexesItemsWhenEncryptedSDBecomesLockedAfterBeingIndexed() async throws {
        let indexing = FakeSpotlightIndexing()
        let statusProvider = FakeSDStatusProvider()
        statusProvider.encryptedSDs = ["sd1"]
        let coordinator = SpotlightSyncCoordinator(
            spotlightIndexing: indexing,
            sdStatusProvider: statusProvider,
            indexEncryptedSDsEnabled: { true }
        )

        try await coordinator.reconcile(current: [makeNote(id: "n1", sdId: "sd1")], sdId: { $0.storageDirectoryId })
        statusProvider.lockedSDs = ["sd1"]
        try await coordinator.reconcile(current: [makeNote(id: "n1", sdId: "sd1")], sdId: { $0.storageDirectoryId })

        XCTAssertEqual(indexing.deleteCalls, [
            FakeSpotlightIndexing.DeleteCall(identifiers: ["n1"], type: "NoteEntity"),
        ])
    }

    func testParanoidModeForcesEncryptedSDIndexingOffRegardlessOfStoredPreference() async throws {
        UserDefaults.standard.set(true, forKey: SpotlightEncryptedSDIndexingPreference.key)
        UserDefaults.standard.set(true, forKey: ParanoidMode.key)
        defer {
            UserDefaults.standard.removeObject(forKey: SpotlightEncryptedSDIndexingPreference.key)
            UserDefaults.standard.removeObject(forKey: ParanoidMode.key)
        }

        let indexing = FakeSpotlightIndexing()
        let statusProvider = FakeSDStatusProvider()
        statusProvider.encryptedSDs = ["sd1"]
        // No indexEncryptedSDsEnabled override: uses the real SpotlightEncryptedSDIndexingPreference.
        let coordinator = SpotlightSyncCoordinator(spotlightIndexing: indexing, sdStatusProvider: statusProvider)

        try await coordinator.reconcile(current: [makeNote(id: "n1", sdId: "sd1")], sdId: { $0.storageDirectoryId })

        XCTAssertTrue(indexing.indexCalls.isEmpty)
    }

    func testTracksDifferentEntityTypesIndependently() async throws {
        let indexing = FakeSpotlightIndexing()
        let statusProvider = FakeSDStatusProvider()
        let coordinator = SpotlightSyncCoordinator(
            spotlightIndexing: indexing,
            sdStatusProvider: statusProvider,
            indexEncryptedSDsEnabled: { false }
        )

        try await coordinator.reconcile(current: [makeNote(id: "n1")], sdId: { $0.storageDirectoryId })
        try await coordinator.reconcile(
            current: [FolderEntity(id: "f1", name: "Work", storageDirectoryId: "sd1")],
            sdId: { $0.storageDirectoryId }
        )
        // Removing all notes must not affect the independently-tracked folder entry.
        try await coordinator.reconcile(current: [NoteEntity](), sdId: { $0.storageDirectoryId })

        XCTAssertEqual(indexing.deleteCalls, [
            FakeSpotlightIndexing.DeleteCall(identifiers: ["n1"], type: "NoteEntity"),
        ])
    }
}
