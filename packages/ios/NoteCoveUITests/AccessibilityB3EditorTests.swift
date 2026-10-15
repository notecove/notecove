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
}
