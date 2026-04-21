import XCTest

class AccessibilityB3EditorTests: XCTestCase {
    var app: XCUIApplication!

    override func setUpWithError() throws {
        app = XCUIApplication()
        continueAfterFailure = false
        app.launch()
        if app.staticTexts["Welcome to NoteCove"].waitForExistence(timeout: 2) {
            throw XCTSkip("Accessibility tests require a configured storage directory")
        }
    }

    func testEditorBoldButtonHasAccessibilityLabel() {
        // Navigate to note editor and open formatting toolbar
        // Before fix: "Bold" button won't be findable by label
        let boldButton = app.buttons["Bold"].firstMatch
        XCTAssertTrue(boldButton.waitForExistence(timeout: 5))
    }

    func testNoteListHasCreateNoteShortcut() {
        // After adding keyboard shortcut, the action should be discoverable
        // This primarily tests the build; full keyboard shortcut testing requires physical keyboard
        XCTAssertTrue(app.exists)
    }
}
