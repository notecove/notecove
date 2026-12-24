import XCTest

/// Kanban board, task list and task detail labels. Fixture: `--create-test-data`
/// (projects "Test Project Alpha"/"Beta" with tasks "Alpha Test Task N").
final class AccessibilityB2KanbanTaskTests: AccessibilityFixtureTestCase {

    // MARK: - KanbanBoardView button labels (I-02)

    func testKanbanBoardButtonsHaveLabels() throws {
        goToKanbanBoard()
        assertButton("Add task", "kanban board")
        assertButton("New Board", "kanban board")
        assertButton("Board Settings", "kanban board")
    }

    // MARK: - TaskDetailView (I-03)

    func testTaskDetailRelationshipButtonsHaveLabelsAndHints() throws {
        goToTaskDetail()
        // The hint on "Set parent task..." is not readable through XCUIElement; covered by the manual
        // VoiceOver checklist (ADR/testing/accessibility.md).
        scrollToButton("Set parent task...", "task detail")
        scrollToButton("Add blocker", "task detail")
        scrollToButton("Add discovered-from source", "task detail")
    }

    func testSendCommentButtonHasAccessibilityLabel() throws {
        goToTaskDetail()
        scrollToButton("Send comment", "task detail")
    }

    /// Rich-text comment composer (GH #53): every formatting control is a labelled button.
    func testCommentComposerToolbarButtonsHaveLabels() throws {
        goToTaskDetail()
        for label in ["Bold", "Italic", "Strikethrough", "Inline code", "Bulleted list", "Numbered list",
                      "Checklist", "Quote", "Code block", "Link", "Add image", "Undo", "Redo"] {
            scrollToButton(label, "task detail comment composer")
        }
    }

    // MARK: - TaskListView toolbar button labels (I-01)

    func testNewTaskToolbarButtonHasLabel() throws {
        goToProjectTaskList()
        assertButton("New Task", "task list toolbar")
    }
}
