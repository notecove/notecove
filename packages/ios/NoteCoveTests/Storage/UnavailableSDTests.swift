import XCTest
@testable import NoteCove

/// A registered storage directory whose folder can't be reached (moved, deleted, stale bookmark)
/// used to vanish silently; the user is now offered to remove it from this device (GH #42).
final class UnavailableSDTests: XCTestCase {
    private func record(_ id: String, _ name: String, path: String = "/x") -> StorageDirRecord {
        StorageDirRecord(id: id, name: name, path: path, uuid: nil, created: 0, isActive: false, keepDownloaded: false)
    }

    func testRecordsThatDidNotRestoreAreUnavailable() {
        let records = [record("a", "Work", path: "/vol/Work"), record("b", "Home")]
        let result = StorageDirectoryManager.unavailableDirectories(records: records, restoredIds: ["b"])
        XCTAssertEqual(result.map(\.id), ["a"])
        XCTAssertEqual(result.first?.name, "Work")
        XCTAssertEqual(result.first?.path, "/vol/Work")
    }

    func testNothingIsUnavailableWhenAllRestored() {
        let records = [record("a", "Work")]
        XCTAssertTrue(StorageDirectoryManager.unavailableDirectories(records: records, restoredIds: ["a"]).isEmpty)
    }

    @MainActor
    func testRemovingAnUnavailableDirectoryForgetsIt() {
        let manager = StorageDirectoryManager.shared
        manager.setUnavailableForTesting([UnavailableSD(id: "gone", name: "Gone", path: "/vol/Gone")])
        manager.removeUnavailable(id: "gone")
        XCTAssertTrue(manager.unavailableDirectories.isEmpty)
    }

    /// A registered SD with no usable bookmark (as after its folder was moved or deleted) is
    /// reported by a real restore, not just by the helper.
    @MainActor
    func testRestoreReportsARegisteredDirectoryThatCannotBeReached() async throws {
        let sd = try await TestSDFactory.create(label: "UnavailableRestore")
        defer { Task { await sd.tearDown() } }
        try DatabaseManager.shared.upsertStorageDir(record("ghost-sd", "Ghost", path: "/nonexistent/Ghost"))

        let manager = StorageDirectoryManager.shared
        await manager._performRestoreAccess()

        XCTAssertEqual(manager.unavailableDirectories.map(\.id), ["ghost-sd"])
        XCTAssertEqual(manager.unavailableDirectories.first?.path, "/nonexistent/Ghost")

        manager.removeUnavailable(id: "ghost-sd")
        XCTAssertTrue(manager.unavailableDirectories.isEmpty)
        XCTAssertNil(try DatabaseManager.shared.fetchStorageDir(id: "ghost-sd"))
    }
}
