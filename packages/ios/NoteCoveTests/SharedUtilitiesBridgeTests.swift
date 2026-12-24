import XCTest
@testable import NoteCove

@MainActor
class SharedUtilitiesBridgeTests: XCTestCase {
    override func setUp() async throws {
        try await super.setUp()

        // Initialize CRDT bridge before running tests
        try? await CRDTManager.shared.initialize()
    }

    // MARK: - extractTags Tests

    func testExtractTags() {
        let bridge = SharedUtilitiesBridge.shared

        let text = "This is a note with #project and #work tags"
        let tags = bridge.extractTags(from: text)

        XCTAssertEqual(tags.count, 2)
        XCTAssertTrue(tags.contains("project"))
        XCTAssertTrue(tags.contains("work"))
    }

    func testExtractTagsMultiple() {
        let bridge = SharedUtilitiesBridge.shared

        let text = "#one #two #three #four"
        let tags = bridge.extractTags(from: text)

        XCTAssertEqual(tags.count, 4)
        XCTAssertTrue(tags.contains("one"))
        XCTAssertTrue(tags.contains("two"))
        XCTAssertTrue(tags.contains("three"))
        XCTAssertTrue(tags.contains("four"))
    }

    func testExtractTagsNone() {
        let bridge = SharedUtilitiesBridge.shared

        let text = "This is a note without any tags"
        let tags = bridge.extractTags(from: text)

        XCTAssertEqual(tags.count, 0)
    }

    func testExtractTagsDuplicates() {
        let bridge = SharedUtilitiesBridge.shared

        let text = "#project appears #project multiple times #project"
        let tags = bridge.extractTags(from: text)

        // extractTags should deduplicate
        XCTAssertEqual(tags.count, 1)
        XCTAssertTrue(tags.contains("project"))
    }

    // MARK: - buildFolderPath Tests

    func testBuildFolderPathSingleFolder() {
        let bridge = SharedUtilitiesBridge.shared

        let folders = [
            FolderInfo(
                id: "folder-1",
                name: "Work",
                parentId: nil,
                sdId: "sd-1",
                order: 0,
                deleted: false
            )
        ]

        let path = bridge.buildFolderPath(folderId: "folder-1", folders: folders)
        XCTAssertEqual(path, "Work")
    }

    func testBuildFolderPathNested() {
        let bridge = SharedUtilitiesBridge.shared

        let folders = [
            FolderInfo(
                id: "folder-1",
                name: "Work",
                parentId: nil,
                sdId: "sd-1",
                order: 0,
                deleted: false
            ),
            FolderInfo(
                id: "folder-2",
                name: "Projects",
                parentId: "folder-1",
                sdId: "sd-1",
                order: 0,
                deleted: false
            ),
            FolderInfo(
                id: "folder-3",
                name: "2024",
                parentId: "folder-2",
                sdId: "sd-1",
                order: 0,
                deleted: false
            ),
        ]

        let path = bridge.buildFolderPath(folderId: "folder-3", folders: folders)
        XCTAssertEqual(path, "Work / Projects / 2024")
    }

    func testBuildFolderPathMissingFolder() {
        let bridge = SharedUtilitiesBridge.shared

        let folders = [
            FolderInfo(
                id: "folder-1",
                name: "Work",
                parentId: nil,
                sdId: "sd-1",
                order: 0,
                deleted: false
            )
        ]

        let path = bridge.buildFolderPath(folderId: "non-existent", folders: folders)
        XCTAssertEqual(path, "")
    }

    // MARK: - getFolderPathForNote Tests

    func testGetFolderPathForNoteWithSDAndFolder() {
        let bridge = SharedUtilitiesBridge.shared

        let folders = [
            FolderInfo(
                id: "folder-1",
                name: "Work",
                parentId: nil,
                sdId: "sd-1",
                order: 0,
                deleted: false
            )
        ]

        let path = bridge.getFolderPathForNote(
            folderId: "folder-1",
            sdName: "My Notes",
            folders: folders
        )
        XCTAssertEqual(path, "My Notes / Work")
    }

    func testGetFolderPathForNoteOnlySD() {
        let bridge = SharedUtilitiesBridge.shared

        let path = bridge.getFolderPathForNote(
            folderId: nil,
            sdName: "My Notes",
            folders: []
        )
        XCTAssertEqual(path, "My Notes")
    }

    func testGetFolderPathForNoteOnlyFolder() {
        let bridge = SharedUtilitiesBridge.shared

        let folders = [
            FolderInfo(
                id: "folder-1",
                name: "Work",
                parentId: nil,
                sdId: "sd-1",
                order: 0,
                deleted: false
            )
        ]

        let path = bridge.getFolderPathForNote(
            folderId: "folder-1",
            sdName: nil,
            folders: folders
        )
        XCTAssertEqual(path, "Work")
    }

    func testGetFolderPathForNoteNoSDNoFolder() {
        let bridge = SharedUtilitiesBridge.shared

        let path = bridge.getFolderPathForNote(
            folderId: nil,
            sdName: nil,
            folders: []
        )
        XCTAssertNil(path)
    }

    func testGetFolderPathForNoteNestedPath() {
        let bridge = SharedUtilitiesBridge.shared

        let folders = [
            FolderInfo(
                id: "folder-1",
                name: "Work",
                parentId: nil,
                sdId: "sd-1",
                order: 0,
                deleted: false
            ),
            FolderInfo(
                id: "folder-2",
                name: "Projects",
                parentId: "folder-1",
                sdId: "sd-1",
                order: 0,
                deleted: false
            ),
        ]

        let path = bridge.getFolderPathForNote(
            folderId: "folder-2",
            sdName: "My Notes",
            folders: folders
        )
        XCTAssertEqual(path, "My Notes / Work / Projects")
    }
}
