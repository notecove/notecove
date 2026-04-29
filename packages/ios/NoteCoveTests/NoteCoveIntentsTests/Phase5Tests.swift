import XCTest
import NoteCoveIntents
import Foundation

// MARK: - Helpers (Phase 5)

private func p5Folder(id: String, name: String, sdId: String = "sd1", parentId: String? = nil) -> FolderResult {
    FolderResult(id: id, name: name, parentId: parentId, storageDirectoryId: sdId)
}

// MARK: - 5.1 CreateFolderIntent

final class CreateFolderIntentTests: XCTestCase {
    private let mock = MockIntentService()

    override func setUp() {
        super.setUp()
        IntentDependencies.service = mock
    }

    override func tearDown() {
        IntentDependencies.service = nil
        super.tearDown()
    }

    func testPerform_createsFolder_returnsEntity() async throws {
        var intent = CreateFolderIntent()
        intent.name = "My New Folder"

        let result = try await intent.perform()
        let entity = try XCTUnwrap(result.value)
        XCTAssertEqual(entity.name, "My New Folder")
        XCTAssertFalse(mock.folders.isEmpty)
    }

    func testPerform_noService_throws() async throws {
        IntentDependencies.service = nil
        var intent = CreateFolderIntent()
        intent.name = "Folder"

        do {
            _ = try await intent.perform()
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }

    func testPerform_withParent_passesParentId() async throws {
        mock.folders = [p5Folder(id: "parent1", name: "Parent")]
        var intent = CreateFolderIntent()
        intent.name = "Child Folder"
        intent.parentFolder = FolderEntity(id: "parent1", name: "Parent", storageDirectoryId: "sd1")

        let result = try await intent.perform()
        let entity = try XCTUnwrap(result.value)
        XCTAssertEqual(entity.name, "Child Folder")
    }

    func testPerform_withoutParent_createsTopLevel() async throws {
        var intent = CreateFolderIntent()
        intent.name = "Top Level"
        intent.parentFolder = nil

        let result = try await intent.perform()
        let entity = try XCTUnwrap(result.value)
        XCTAssertEqual(entity.name, "Top Level")
    }
}

// MARK: - 5.2 FindFoldersIntent

final class FindFoldersIntentTests: XCTestCase {
    private let mock = MockIntentService()

    override func setUp() {
        super.setUp()
        mock.folders = [
            p5Folder(id: "f1", name: "Projects"),
            p5Folder(id: "f2", name: "Archive"),
            p5Folder(id: "f3", name: "Project Alpha"),
        ]
        IntentDependencies.service = mock
    }

    override func tearDown() {
        IntentDependencies.service = nil
        super.tearDown()
    }

    func testPerform_noQuery_returnsAll() async throws {
        let intent = FindFoldersIntent()

        let result = try await intent.perform()
        let folders = try XCTUnwrap(result.value)
        XCTAssertEqual(folders.count, 3)
    }

    func testPerform_withQuery_filtersResults() async throws {
        var intent = FindFoldersIntent()
        intent.searchQuery = "project"

        let result = try await intent.perform()
        let folders = try XCTUnwrap(result.value)
        XCTAssertEqual(folders.count, 2)
        XCTAssertTrue(folders.contains { $0.id == "f1" })
        XCTAssertTrue(folders.contains { $0.id == "f3" })
    }

    func testPerform_noService_throws() async throws {
        IntentDependencies.service = nil
        let intent = FindFoldersIntent()

        do {
            _ = try await intent.perform()
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }

    func testPerform_noMatch_returnsEmpty() async throws {
        var intent = FindFoldersIntent()
        intent.searchQuery = "xyz-no-match"

        let result = try await intent.perform()
        let folders = try XCTUnwrap(result.value)
        XCTAssertTrue(folders.isEmpty)
    }
}

// MARK: - 5.3 OpenFolderIntent

final class OpenFolderIntentTests: XCTestCase {
    private let mock = MockIntentService()

    override func setUp() {
        super.setUp()
        mock.folders = [p5Folder(id: "f1", name: "My Folder")]
        IntentDependencies.service = mock
    }

    override func tearDown() {
        IntentDependencies.service = nil
        super.tearDown()
    }

    func testPerform_noService_throws() async throws {
        IntentDependencies.service = nil
        var intent = OpenFolderIntent()
        intent.folder = FolderEntity(id: "f1", name: "My Folder", storageDirectoryId: "sd1")

        do {
            _ = try await intent.perform()
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }

    func testPerform_withService_doesNotThrow() async throws {
        var intent = OpenFolderIntent()
        intent.folder = FolderEntity(id: "f1", name: "My Folder", storageDirectoryId: "sd1")
        // UIApplication.shared.open fires but is a no-op in test host
        _ = try await intent.perform()
    }
}

// MARK: - 5.4 RenameFolderIntent

final class RenameFolderIntentTests: XCTestCase {
    private let mock = MockIntentService()

    override func setUp() {
        super.setUp()
        mock.folders = [p5Folder(id: "f1", name: "Old Name")]
        IntentDependencies.service = mock
    }

    override func tearDown() {
        IntentDependencies.service = nil
        super.tearDown()
    }

    func testPerform_renamesFolder_returnsEntity() async throws {
        var intent = RenameFolderIntent()
        intent.folder = FolderEntity(id: "f1", name: "Old Name", storageDirectoryId: "sd1")
        intent.newName = "New Name"

        let result = try await intent.perform()
        let entity = try XCTUnwrap(result.value)
        XCTAssertEqual(entity.id, "f1")
    }

    func testPerform_noService_throws() async throws {
        IntentDependencies.service = nil
        var intent = RenameFolderIntent()
        intent.folder = FolderEntity(id: "f1", name: "Old Name", storageDirectoryId: "sd1")
        intent.newName = "New Name"

        do {
            _ = try await intent.perform()
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }

    func testPerform_folderNotFound_throws() async throws {
        var intent = RenameFolderIntent()
        intent.folder = FolderEntity(id: "does-not-exist", name: "Gone", storageDirectoryId: "sd1")
        intent.newName = "New Name"

        do {
            _ = try await intent.perform()
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }
}

// MARK: - 5.5 DeleteFolderIntent

final class DeleteFolderIntentTests: XCTestCase {
    private let mock = MockIntentService()

    override func setUp() {
        super.setUp()
        mock.folders = [p5Folder(id: "f1", name: "To Delete", sdId: "sd1")]
        IntentDependencies.service = mock
    }

    override func tearDown() {
        IntentDependencies.service = nil
        super.tearDown()
    }

    func testPerform_deletesFolder_succeeds() async throws {
        var intent = DeleteFolderIntent()
        intent.folder = FolderEntity(id: "f1", name: "To Delete", storageDirectoryId: "sd1")

        _ = try await intent.perform()
        XCTAssertTrue(mock.folders.isEmpty)
    }

    func testPerform_noService_throws() async throws {
        IntentDependencies.service = nil
        var intent = DeleteFolderIntent()
        intent.folder = FolderEntity(id: "f1", name: "To Delete", storageDirectoryId: "sd1")

        do {
            _ = try await intent.perform()
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }
}
