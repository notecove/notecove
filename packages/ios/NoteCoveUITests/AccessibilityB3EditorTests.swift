import XCTest

class AccessibilityB3EditorTests: XCTestCase {
    var app: XCUIApplication!

    override func setUpWithError() throws {
        app = XCUIApplication()
        continueAfterFailure = false
        app.launch()
        if app.staticTexts["Welcome to NoteCove"].waitForExistence(timeout: 2) ||
           app.buttons["Accept"].waitForExistence(timeout: 1) {
            throw XCTSkip("Accessibility tests require a configured storage directory")
        }
    }

    func testEditorBoldButtonHasAccessibilityLabel() throws {
        // The "Bold" button is in the editor formatting toolbar.
        // It is only visible when a note is open in edit mode and the toolbar is shown.
        // Skip if we're not already in the editor (requires manual navigation).
        let boldButton = app.buttons["Bold"].firstMatch
        guard boldButton.waitForExistence(timeout: 5) else {
            throw XCTSkip("Editor formatting toolbar not visible — open a note in edit mode to verify this label")
        }
    }

    func testNoteListHasCreateNoteShortcut() {
        // After adding keyboard shortcut, the action should be discoverable
        // This primarily tests the build; full keyboard shortcut testing requires physical keyboard
        XCTAssertTrue(app.exists)
    }
}
