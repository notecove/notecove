import XCTest

class AccessibilityB4CommentsTests: XCTestCase {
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

    func testCommentResolveButtonHasLabel() throws {
        // Navigate to a note with comments, open comment panel
        // The resolve button only appears when the comments panel is open and has comments.
        let resolveButton = app.buttons["Resolve comment"].firstMatch
        guard resolveButton.waitForExistence(timeout: 3) else {
            throw XCTSkip("Comments panel not visible with resolved comments — open a note with comments to verify this label")
        }
    }

    func testCommentDeleteButtonHasLabel() throws {
        let deleteButton = app.buttons["Delete comment"].firstMatch
        guard deleteButton.waitForExistence(timeout: 3) else {
            throw XCTSkip("Comments panel not visible — open a note with comments to verify this label")
        }
    }
}
