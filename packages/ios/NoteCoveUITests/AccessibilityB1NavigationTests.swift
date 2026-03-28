import XCTest

class AccessibilityB1NavigationTests: XCTestCase {
    var app: XCUIApplication!

    override func setUp() {
        super.setUp()
        app = XCUIApplication()
        continueAfterFailure = false
        app.launch()
    }

    func testFolderExpandButtonHasAccessibilityLabel() {
        // After adding .accessibilityLabel("Expand folder"), this element should be findable
        // Before the fix, this will fail because the button has no label
        let expandButton = app.buttons["Expand folder"].firstMatch
        XCTAssertTrue(expandButton.waitForExistence(timeout: 3),
            "Expand folder button should have accessibility label")
    }

    func testCreateFolderButtonHasAccessibilityLabel() {
        let createButton = app.buttons["New folder"].firstMatch
        XCTAssertTrue(createButton.waitForExistence(timeout: 3),
            "New folder button should have accessibility label")
    }
}
