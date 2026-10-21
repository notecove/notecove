import XCTest
@testable import NoteCove

/// Tests for `ColumnEditorView.subtreeSelectionDisplay` — distinguishing "no task selected" from
/// "selected, but the task record is gone" from "selected, but storage failed to read it"
/// (code review finding #8). All three previously collapsed into the same silent "Select Task" UI.
final class ColumnEditorSubtreeSelectionTests: XCTestCase {

    private func makeTask(id: String, title: String) -> NCTask {
        NCTask(
            id: id, sdId: "sd-1", title: title, projectId: "proj-1", stateId: "todo",
            slugShort: "TST-1", slugFull: "task/TST/1", createdAt: Date(), modifiedAt: Date())
    }

    func testNoSubtreeIdShowsNone() {
        let display = ColumnEditorView.subtreeSelectionDisplay(hasSubtreeId: false, loadedTask: nil, loadThrew: false)
        XCTAssertEqual(display, .none)
    }

    func testLoadedTaskShowsItsTitle() {
        let task = makeTask(id: "t1", title: "My Task")
        let display = ColumnEditorView.subtreeSelectionDisplay(hasSubtreeId: true, loadedTask: task, loadThrew: false)
        XCTAssertEqual(display, .task(title: "My Task"))
    }

    func testDeletedTaskIsDistinctFromNoSelection() {
        // subtreeTaskId is set, the DB read succeeded, but no record came back: the task was
        // deleted. This must not be reported the same as "no selection" (`.none`).
        let display = ColumnEditorView.subtreeSelectionDisplay(hasSubtreeId: true, loadedTask: nil, loadThrew: false)
        XCTAssertEqual(display, .deleted)
    }

    func testTransientLoadErrorIsDistinctFromDeleted() {
        // subtreeTaskId is set, but the DB read itself threw. This must not be conflated with
        // "task deleted" — it's a transient failure, not a confirmed absence.
        let display = ColumnEditorView.subtreeSelectionDisplay(hasSubtreeId: true, loadedTask: nil, loadThrew: true)
        XCTAssertEqual(display, .error)
    }
}
