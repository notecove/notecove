import XCTest

/// Note list and editor toolbar labels. Fixture: `--create-test-data`.
final class AccessibilityB3EditorTests: AccessibilityFixtureTestCase {

    func testEditorFormattingToolbarButtonsHaveLabels() throws {
        goToEditor()
        for label in ["Bold", "Italic", "Underline", "Strikethrough", "Bullet List", "Numbered List", "Task List", "Undo", "Redo"] {
            assertButton(label, "editor formatting toolbar", timeout: 20)
        }
    }

    func testNoteListHasNewNoteButtonWithLabel() throws {
        goToSidebar()
        let allNotes = app.staticTexts["All Notes and Tasks"]
        XCTAssertTrue(allNotes.waitForExistence(timeout: 10))
        allNotes.tap()
        XCTAssertTrue(app.navigationBars.buttons["New Note"].waitForExistence(timeout: 15), "New Note button has no label")
    }

    /// The editor lives in a WKWebView; its semantics come from the shared web code.
    func testEditorWebContentExposesTextboxAndTaskCheckbox() throws {
        goToEditor()
        let web = app.webViews.firstMatch
        let editorArea = web.descendants(matching: .any).matching(NSPredicate(format: "label == 'Note editor'")).firstMatch
        XCTAssertTrue(editorArea.waitForExistence(timeout: 30), "Web editor has no \"Note editor\" accessibility element")

        // Turn the current line into a task and check the checkbox is exposed with its state.
        editorArea.tap()
        assertButton("Task List", "editor formatting toolbar", timeout: 20)
        // The formatting toolbar scrolls horizontally; bring Task List on screen.
        let taskList = app.buttons["Task List"].firstMatch
        let screen = app.frame
        var swipes = 0
        while taskList.frame.maxX > screen.maxX && swipes < 5 {
            app.buttons["Bold"].firstMatch.swipeLeft(velocity: .slow)
            swipes += 1
        }
        XCTAssertLessThanOrEqual(taskList.frame.maxX, screen.maxX, "Could not scroll Task List into view. Frame: \(taskList.frame)")
        taskList.tap()
        let box = web.descendants(matching: .any).matching(NSPredicate(format: "label == 'Task, not done'")).firstMatch
        XCTAssertTrue(box.waitForExistence(timeout: 15), "Task checkbox not exposed to VoiceOver with label and state")
    }
}
