import XCTest
@testable import NoteCove

@MainActor
final class FolderStoreTests: XCTestCase {
    var testDatabaseURL: URL!

    override func setUpWithError() throws {
        let tempDir = FileManager.default.temporaryDirectory
        testDatabaseURL = tempDir.appendingPathComponent("FolderStoreTest-\(UUID().uuidString).sqlite")
        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)

        // Reset shared store between tests
        FolderStore.shared.reset()
    }

    override func tearDownWithError() throws {
        if let url = testDatabaseURL {
            try? FileManager.default.removeItem(at: url)
        }
        FolderStore.shared.reset()
    }

    // MARK: - load()

    func testLoadPopulatesFolders() async throws {
        try DatabaseManager.shared.upsertFolder(FolderRecord(id: "f1", name: "Work", parentId: nil, sdId: "sd-a", order: 0, deleted: false))
        try DatabaseManager.shared.upsertFolder(FolderRecord(id: "f2", name: "Personal", parentId: nil, sdId: "sd-a", order: 1, deleted: false))
        try DatabaseManager.shared.upsertFolder(FolderRecord(id: "f3", name: "Archive", parentId: nil, sdId: "sd-b", order: 0, deleted: false))

        await FolderStore.shared.load()

        XCTAssertEqual(FolderStore.shared.folders.count, 3)
    }

    func testLoadExcludesDeletedFolders() async throws {
        try DatabaseManager.shared.upsertFolder(FolderRecord(id: "f1", name: "Active", parentId: nil, sdId: "sd-a", order: 0, deleted: false))
        try DatabaseManager.shared.upsertFolder(FolderRecord(id: "f2", name: "Deleted", parentId: nil, sdId: "sd-a", order: 1, deleted: true))

        await FolderStore.shared.load()

        XCTAssertEqual(FolderStore.shared.folders.count, 1)
        XCTAssertEqual(FolderStore.shared.folders.first?.name, "Active")
    }

    // MARK: - foldersForSD()

    func testFoldersForSDFiltersCorrectly() async throws {
        try DatabaseManager.shared.upsertFolder(FolderRecord(id: "f1", name: "Work", parentId: nil, sdId: "sd-a", order: 0, deleted: false))
        try DatabaseManager.shared.upsertFolder(FolderRecord(id: "f2", name: "Personal", parentId: nil, sdId: "sd-a", order: 1, deleted: false))
        try DatabaseManager.shared.upsertFolder(FolderRecord(id: "f3", name: "Archive", parentId: nil, sdId: "sd-b", order: 0, deleted: false))

        await FolderStore.shared.load()

        let foldersA = FolderStore.shared.foldersForSD("sd-a")
        XCTAssertEqual(foldersA.count, 2)
        XCTAssertTrue(foldersA.allSatisfy { $0.sdId == "sd-a" })

        let foldersB = FolderStore.shared.foldersForSD("sd-b")
        XCTAssertEqual(foldersB.count, 1)
        XCTAssertEqual(foldersB.first?.name, "Archive")
    }

    func testFoldersForSDReturnsEmptyForUnknownSD() async throws {
        await FolderStore.shared.load()
        let folders = FolderStore.shared.foldersForSD("nonexistent-sd")
        XCTAssertTrue(folders.isEmpty)
    }

    // MARK: - Lazy-load fallback

    func testFoldersForSDTriggersLoadWhenEmpty() async throws {
        try DatabaseManager.shared.upsertFolder(FolderRecord(id: "f1", name: "Work", parentId: nil, sdId: "sd-a", order: 0, deleted: false))

        // Don't call load() explicitly — foldersForSD should trigger it lazily
        let folders = await FolderStore.shared.foldersForSDLazy("sd-a")
        XCTAssertEqual(folders.count, 1)
    }
}
