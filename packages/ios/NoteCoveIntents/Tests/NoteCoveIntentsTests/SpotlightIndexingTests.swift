import XCTest
import AppIntents
@testable import NoteCoveIntents

/// Test double for `SpotlightIndexing`. Records calls instead of touching the real on-device
/// Spotlight index, so sync logic (SpotlightSyncCoordinator, SpotlightReconciler, etc.) can be
/// unit tested.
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
        deleteCalls.append(DeleteCall(identifiers: identifiers, type: type))
    }
}

final class SpotlightIndexingTests: XCTestCase {
    func testIndexRecordsEntityIdentifiersTypeAndPriority() async throws {
        let fake = FakeSpotlightIndexing()
        let note = NoteEntity(id: "n1", title: "Hello", storageDirectoryId: "sd1")

        try await fake.index(entities: [note], priority: 5)

        XCTAssertEqual(fake.indexCalls, [
            FakeSpotlightIndexing.IndexCall(identifiers: ["n1"], entityType: "NoteEntity", priority: 5)
        ])
    }

    func testIndexRecordsMultipleEntitiesInOneCall() async throws {
        let fake = FakeSpotlightIndexing()
        let folder1 = FolderEntity(id: "f1", name: "Work", storageDirectoryId: "sd1")
        let folder2 = FolderEntity(id: "f2", name: "Personal", storageDirectoryId: "sd1")

        try await fake.index(entities: [folder1, folder2], priority: 0)

        XCTAssertEqual(fake.indexCalls.count, 1)
        XCTAssertEqual(fake.indexCalls.first?.identifiers, ["f1", "f2"])
        XCTAssertEqual(fake.indexCalls.first?.entityType, "FolderEntity")
    }

    func testDeleteIdentifiersRecordsIdentifiersAndType() async throws {
        let fake = FakeSpotlightIndexing()

        try await fake.deleteIdentifiers(["n1", "n2"], ofType: "NoteEntity")

        XCTAssertEqual(fake.deleteCalls, [
            FakeSpotlightIndexing.DeleteCall(identifiers: ["n1", "n2"], type: "NoteEntity")
        ])
    }

    func testFakeIsUsableAsSpotlightIndexingExistential() {
        let fake: any SpotlightIndexing = FakeSpotlightIndexing()
        XCTAssertTrue(fake is FakeSpotlightIndexing)
    }
}
