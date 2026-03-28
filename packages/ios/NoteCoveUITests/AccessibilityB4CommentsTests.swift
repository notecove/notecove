import XCTest

class AccessibilityB4CommentsTests: XCTestCase {
    var app: XCUIApplication!

    override func setUp() {
        super.setUp()
        app = XCUIApplication()
        continueAfterFailure = false
        app.launch()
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
