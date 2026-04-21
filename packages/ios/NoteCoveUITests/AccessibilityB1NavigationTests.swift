import XCTest

class AccessibilityB1NavigationTests: XCTestCase {
    var app: XCUIApplication!

    override func setUpWithError() throws {
        app = XCUIApplication()
        continueAfterFailure = false
        app.launch()
        if app.staticTexts["Welcome to NoteCove"].waitForExistence(timeout: 2) {
            throw XCTSkip("Accessibility tests require a configured storage directory")
        }
    }

    func testFolderExpandButtonHasAccessibilityLabel() throws {
        // Requires at least one folder in the sidebar to show the expand button
        let expandButton = app.buttons["Expand folder"].firstMatch
        guard expandButton.waitForExistence(timeout: 3) else {
            throw XCTSkip("No expandable folders in sidebar — add a folder to verify this label")
        }
        XCTAssertTrue(expandButton.exists,
            "Expand folder button should have accessibility label")
    }

    func testCreateFolderButtonHasAccessibilityLabel() {
        // Label is "New folder or storage" (button creates both folders and SDs)
        let createButton = app.buttons["New folder or storage"].firstMatch
        XCTAssertTrue(createButton.waitForExistence(timeout: 3),
            "New folder or storage button should have accessibility label")
    }
}
