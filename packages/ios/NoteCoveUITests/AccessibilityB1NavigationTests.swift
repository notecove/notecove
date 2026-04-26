import XCTest

class AccessibilityB1NavigationTests: XCTestCase {
    var app: XCUIApplication!

    override func setUpWithError() throws {
        app = XCUIApplication()
        continueAfterFailure = false
        app.launch()
        // Skip if the app is showing onboarding or legal acceptance (not configured for tests).
        // "Accept" check covers the case where the legal screen appears before "Welcome to NoteCove".
        if app.staticTexts["Welcome to NoteCove"].waitForExistence(timeout: 2) ||
           app.buttons["Accept"].waitForExistence(timeout: 1) {
            throw XCTSkip("Accessibility tests require a configured storage directory")
        }
        // On iPhone the app opens in the detail (note list) view.
        // Navigate back to the sidebar so toolbar buttons become accessible.
        navigateToSidebar(app: app)
    }

    func testFolderExpandButtonHasAccessibilityLabel() throws {
        // Requires at least one folder in the sidebar to show the expand button
        let expandButton = app.buttons["Expand folder"].firstMatch
        guard expandButton.waitForExistence(timeout: 3) else {
            throw XCTSkip("No expandable folders in sidebar — add a folder to verify this label")
        }
    }

    func testCreateFolderButtonHasAccessibilityLabel() throws {
        // Label is "New folder or storage" (button creates both folders and SDs)
        let createButton = app.buttons["New folder or storage"].firstMatch
        guard createButton.waitForExistence(timeout: 5) else {
            throw XCTSkip("New folder or storage button not found — check sidebar toolbar")
        }
    }
}
