import XCTest
@testable import NoteCove

/// Tests for ContentNavigationState — verifies that navigation mode transitions
/// behave correctly so the right pane cannot get stuck in projects mode.
final class NavigationStateTests: XCTestCase {

    // MARK: - enterProjects

    func testEnterProjects_setsIsShowingProjects() {
        var state = ContentNavigationState()
        state.enterProjects(sdId: "sd-1")
        XCTAssertTrue(state.isShowingProjects)
    }

    func testEnterProjects_setsSelectedProjectSdId() {
        var state = ContentNavigationState()
        state.enterProjects(sdId: "sd-1")
        XCTAssertEqual(state.selectedProjectSdId, "sd-1")
    }

    func testEnterProjects_clearsSelectedNote() {
        var state = ContentNavigationState()
        state.selectedNote = Note(
            id: "note-1", sdId: "sd-1", title: "Test", preview: "",
            folderId: nil, createdAt: Date(), modifiedAt: Date(), isPinned: false
        )
        state.enterProjects(sdId: "sd-1")
        XCTAssertNil(state.selectedNote)
    }

    func testEnterProjects_clearsSelectedFolder() {
        var state = ContentNavigationState()
        state.selectedFolder = Folder(id: "folder-1", sdId: "sd-1", name: "Work", parentId: nil, order: 0)
        state.enterProjects(sdId: "sd-1")
        XCTAssertNil(state.selectedFolder)
    }

    // MARK: - exitProjects

    func testExitProjects_clearsIsShowingProjects() {
        var state = ContentNavigationState()
        state.enterProjects(sdId: "sd-1")
        state.exitProjects()
        XCTAssertFalse(state.isShowingProjects)
    }

    func testExitProjects_clearsSelectedProjectSdId() {
        var state = ContentNavigationState()
        state.enterProjects(sdId: "sd-1")
        state.exitProjects()
        XCTAssertNil(state.selectedProjectSdId)
    }

    func testExitProjects_clearsSelectedProject() {
        var state = ContentNavigationState()
        state.enterProjects(sdId: "sd-1")
        // Simulate a project being selected
        state.selectedProject = Project(
            id: "proj-1", sdId: "sd-1", name: "My Project",
            slugPrefix: "MP", createdAt: Date(), modifiedAt: Date()
        )
        state.exitProjects()
        XCTAssertNil(state.selectedProject)
    }

    /// Core regression test: selecting a folder after viewing a project
    /// must exit projects mode. This is the root cause of the stuck pane bug.
    func testExitProjects_afterFolderSelection_isNotShowingProjects() {
        var state = ContentNavigationState()
        state.enterProjects(sdId: "sd-1")
        XCTAssertTrue(state.isShowingProjects, "Should be in projects mode")

        // Simulate user tapping a folder in the sidebar
        state.exitProjects()
        state.selectedFolder = Folder(id: "folder-1", sdId: "sd-1", name: "Work", parentId: nil, order: 0)

        XCTAssertFalse(state.isShowingProjects, "Should NOT be in projects mode after folder selection")
        XCTAssertNil(state.selectedProject, "selectedProject should be cleared")
    }

    func testEnterProjects_withNilSdId_setsIsShowingProjectsForAllSDs() {
        var state = ContentNavigationState()
        state.enterProjects(sdId: nil)
        XCTAssertTrue(state.isShowingProjects)
        XCTAssertNil(state.selectedProjectSdId)
    }

    // MARK: - Default state

    func testDefaultState_isNotShowingProjects() {
        let state = ContentNavigationState()
        XCTAssertFalse(state.isShowingProjects)
        XCTAssertNil(state.selectedProjectSdId)
        XCTAssertNil(state.selectedProject)
    }

    // MARK: - exitProjectsForNavigation

    /// Regression: deep-link handler must exit projects mode before navigating to
    /// a note, smart-folder, or folder — otherwise the detail column stays as
    /// TaskListView and the destination is never shown (NOTE-fcv).
    func testExitProjectsForNavigation_whileInProjectsMode_clearsIsShowingProjects() {
        var state = ContentNavigationState()
        state.enterProjects(sdId: "sd-1")
        state.exitProjectsForNavigation()
        XCTAssertFalse(state.isShowingProjects)
    }

    func testExitProjectsForNavigation_whileInProjectsMode_clearsSelectedProject() {
        var state = ContentNavigationState()
        state.enterProjects(sdId: "sd-1")
        state.selectedProject = Project(
            id: "proj-1", sdId: "sd-1", name: "My Project",
            slugPrefix: "MP", createdAt: Date(), modifiedAt: Date()
        )
        state.exitProjectsForNavigation()
        XCTAssertNil(state.selectedProject)
    }

    func testExitProjectsForNavigation_whenNotInProjectsMode_remainsFalse() {
        var state = ContentNavigationState()
        XCTAssertFalse(state.isShowingProjects)
        state.exitProjectsForNavigation()
        XCTAssertFalse(state.isShowingProjects)
    }
}
