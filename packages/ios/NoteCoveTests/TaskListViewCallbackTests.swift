import XCTest
@testable import NoteCove

/// Regression tests for TaskListView link-navigation callbacks.
///
/// Bug: TaskListView.navigationDestination created TaskDetailView without passing
/// onNoteLinkClicked / onTaskLinkClicked / onFolderLinkClicked. As a result, tapping
/// a doc/note/task/folder link from a task detail opened via the Kanban board or list
/// view silently did nothing (callbacks were nil).
///
/// Fix: TaskListView now accepts and stores these three optional callbacks and passes
/// them through to TaskDetailView in its navigationDestination handler.
final class TaskListViewCallbackTests: XCTestCase {

    private func makeProject() -> Project {
        Project(
            id: "p1",
            sdId: "sd1",
            name: "Test Project",
            slugPrefix: "TST",
            createdAt: Date(),
            modifiedAt: Date()
        )
    }

    // MARK: - API surface

    /// TaskListView must compile with all three link callbacks in its initializer.
    /// Before the fix this test would not compile (the parameters didn't exist).
    func testTaskListViewAcceptsAllLinkCallbacks() {
        var noteLinkNoteId: String?
        var noteLinkHeadingId: String??  // double-optional: outer = was it set, inner = actual value
        var taskLinkTaskId: String?
        var folderLinkFolderId: String?

        let view = TaskListView(
            project: makeProject(),
            onNoteLinkClicked: { noteId, headingId in
                noteLinkNoteId = noteId
                noteLinkHeadingId = headingId
            },
            onTaskLinkClicked: { taskId in
                taskLinkTaskId = taskId
            },
            onFolderLinkClicked: { folderId in
                folderLinkFolderId = folderId
            }
        )

        // Invoke the stored callbacks directly
        view.onNoteLinkClicked?("note-abc", "heading-1")
        view.onTaskLinkClicked?("task-xyz")
        view.onFolderLinkClicked?("folder-qrs")

        XCTAssertEqual(noteLinkNoteId, "note-abc",
                       "onNoteLinkClicked should be stored and invoked with noteId")
        XCTAssertEqual(noteLinkHeadingId, "heading-1",
                       "onNoteLinkClicked should be stored and invoked with headingId")
        XCTAssertEqual(taskLinkTaskId, "task-xyz",
                       "onTaskLinkClicked should be stored and invoked")
        XCTAssertEqual(folderLinkFolderId, "folder-qrs",
                       "onFolderLinkClicked should be stored and invoked")
    }

    /// Calling onNoteLinkClicked with a nil headingId must forward nil correctly.
    func testTaskListViewNoteLinkCallbackForwardsNilHeadingId() {
        var capturedHeadingId: String??

        let view = TaskListView(
            project: makeProject(),
            onNoteLinkClicked: { _, headingId in
                capturedHeadingId = headingId
            }
        )

        view.onNoteLinkClicked?("note-abc", nil)

        XCTAssertNotNil(capturedHeadingId, "Callback should have been invoked")
        XCTAssertNil(capturedHeadingId as? String,
                     "headingId should have been forwarded as nil")
    }

    // MARK: - Default init

    /// Default init (no callbacks) must still compile and produce nil callbacks.
    /// This verifies backward-compat: existing call sites with no callbacks still work.
    func testTaskListViewDefaultCallbacksAreNil() {
        let view = TaskListView(project: makeProject())
        XCTAssertNil(view.onNoteLinkClicked, "Default onNoteLinkClicked should be nil")
        XCTAssertNil(view.onTaskLinkClicked, "Default onTaskLinkClicked should be nil")
        XCTAssertNil(view.onFolderLinkClicked, "Default onFolderLinkClicked should be nil")
    }
}
