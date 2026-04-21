import XCTest

class AccessibilityB4CommentsTests: XCTestCase {
    var app: XCUIApplication!

    override func setUpWithError() throws {
        app = XCUIApplication()
        continueAfterFailure = false
        app.launch()
        if app.staticTexts["Welcome to NoteCove"].waitForExistence(timeout: 2) {
            throw XCTSkip("Accessibility tests require a configured storage directory")
        }
    }

    func testCommentResolveButtonHasLabel() {
        // Navigate to a note with comments, open comment panel
        // Before fix: resolve button has no label
        let resolveButton = app.buttons["Resolve comment"].firstMatch
        XCTAssertTrue(resolveButton.waitForExistence(timeout: 3))
    }

    func testCommentDeleteButtonHasLabel() {
        let deleteButton = app.buttons["Delete comment"].firstMatch
        XCTAssertTrue(deleteButton.waitForExistence(timeout: 3))
    }
}
