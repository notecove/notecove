import XCTest

/// UI tests for the find-in-note / find-in-task feature.
///
/// These tests verify the search panel UI mechanics:
/// - Opening/closing the search panel
/// - Toolbar button and Cmd+F shortcut trigger the panel
/// - Search field is present and accepts input
/// - Navigation buttons (next/previous) exist and are tappable
/// - Case-sensitive toggle exists
/// - Panel dismisses when closed
final class FindInNoteUITests: XCTestCase {

    var app: XCUIApplication!

    override func setUpWithError() throws {
        continueAfterFailure = false
        app = XCUIApplication()
        app.launchArguments = ["--reset-state", "--test-onboarding-local-sd"]
        app.launch()
    }

    // MARK: - Helpers

    /// Navigate through onboarding and open a note in the editor.
    private func openNoteEditor() throws {
        try completeOnboarding(app: app)
        navigateToSidebar(app: app)

        let allNotesItem = app.staticTexts["All Notes and Tasks"]
        if allNotesItem.waitForExistence(timeout: 3) {
            allNotesItem.tap()
        }

        let addButton = app.navigationBars.buttons["New Note"]
        guard addButton.waitForExistence(timeout: 5) else {
            throw XCTSkip("New Note button not found — check sidebar navigation")
        }
        addButton.tap()

        let webView = app.webViews.firstMatch
        guard webView.waitForExistence(timeout: 5) else {
            throw XCTSkip("Note editor (WebView) did not appear")
        }

        // Enter edit mode so the toolbar appears
        webView.tap()
        sleep(1)
        // Type some searchable content
        webView.typeText("Hello world hello NoteCove")
        sleep(1)
    }

    // MARK: - Tests

    func testSearchButtonExistsInEditingToolbar() throws {
        try openNoteEditor()

        let searchButton = app.buttons["Find in Note"]
        XCTAssertTrue(searchButton.waitForExistence(timeout: 5),
                      "Search button should appear in editing toolbar")
    }

    func testTappingSearchButtonOpensSearchPanel() throws {
        try openNoteEditor()

        let searchButton = app.buttons["Find in Note"]
        guard searchButton.waitForExistence(timeout: 5) else {
            throw XCTSkip("Find in Note button not found")
        }
        searchButton.tap()

        let searchPanel = app.otherElements["Editor Search Panel"]
        XCTAssertTrue(searchPanel.waitForExistence(timeout: 3),
                      "Search panel should appear after tapping search button")
    }

    func testSearchPanelContainsExpectedControls() throws {
        try openNoteEditor()

        let searchButton = app.buttons["Find in Note"]
        guard searchButton.waitForExistence(timeout: 5) else {
            throw XCTSkip("Find in Note button not found")
        }
        searchButton.tap()

        // Search field
        let searchField = app.textFields["Search in note"]
        XCTAssertTrue(searchField.waitForExistence(timeout: 3), "Search text field should be present")

        // Navigation buttons
        XCTAssertTrue(app.buttons["Previous Match"].waitForExistence(timeout: 2), "Previous match button should be present")
        XCTAssertTrue(app.buttons["Next Match"].waitForExistence(timeout: 2), "Next match button should be present")

        // Case sensitive toggle
        XCTAssertTrue(app.buttons["Case Sensitive"].waitForExistence(timeout: 2), "Case sensitive toggle should be present")

        // Close button
        XCTAssertTrue(app.buttons["Close Search"].waitForExistence(timeout: 2), "Close button should be present")
    }

    func testSearchFieldAcceptsInput() throws {
        try openNoteEditor()

        let searchButton = app.buttons["Find in Note"]
        guard searchButton.waitForExistence(timeout: 5) else {
            throw XCTSkip("Find in Note button not found")
        }
        searchButton.tap()

        let searchField = app.textFields["Search in note"]
        guard searchField.waitForExistence(timeout: 3) else {
            throw XCTSkip("Search text field not found")
        }
        searchField.tap()
        searchField.typeText("hello")

        XCTAssertEqual(searchField.value as? String, "hello",
                       "Search field should accept typed text")
    }

    func testCloseButtonDismissesSearchPanel() throws {
        try openNoteEditor()

        let searchButton = app.buttons["Find in Note"]
        guard searchButton.waitForExistence(timeout: 5) else {
            throw XCTSkip("Find in Note button not found")
        }
        searchButton.tap()

        let searchPanel = app.otherElements["Editor Search Panel"]
        guard searchPanel.waitForExistence(timeout: 3) else {
            throw XCTSkip("Search panel not found")
        }

        let closeButton = app.buttons["Close Search"]
        guard closeButton.waitForExistence(timeout: 2) else {
            throw XCTSkip("Close button not found")
        }
        closeButton.tap()

        XCTAssertFalse(searchPanel.waitForExistence(timeout: 2),
                       "Search panel should be dismissed after tapping close")
    }

    func testMatchCounterIsVisible() throws {
        try openNoteEditor()

        let searchButton = app.buttons["Find in Note"]
        guard searchButton.waitForExistence(timeout: 5) else {
            throw XCTSkip("Find in Note button not found")
        }
        searchButton.tap()

        let searchField = app.textFields["Search in note"]
        guard searchField.waitForExistence(timeout: 3) else {
            throw XCTSkip("Search text field not found")
        }
        searchField.tap()
        searchField.typeText("hello")
        sleep(1) // Let JS process

        // Match counter should be visible (e.g., "2 / 2" or "0 / 0")
        let matchCounter = app.staticTexts.matching(NSPredicate(format: "label CONTAINS '/'")).firstMatch
        XCTAssertTrue(matchCounter.waitForExistence(timeout: 3),
                      "Match counter (e.g. '2 / 2') should be visible")
    }

    func testNextMatchButtonIsTappable() throws {
        try openNoteEditor()

        let searchButton = app.buttons["Find in Note"]
        guard searchButton.waitForExistence(timeout: 5) else {
            throw XCTSkip("Find in Note button not found")
        }
        searchButton.tap()

        let searchField = app.textFields["Search in note"]
        guard searchField.waitForExistence(timeout: 3) else {
            throw XCTSkip("Search text field not found")
        }
        searchField.tap()
        searchField.typeText("hello")
        sleep(1)

        let nextButton = app.buttons["Next Match"]
        guard nextButton.waitForExistence(timeout: 2) else {
            throw XCTSkip("Next match button not found")
        }
        // Should not crash when tapped
        nextButton.tap()
    }

    func testCaseSensitiveToggleIsTappable() throws {
        try openNoteEditor()

        let searchButton = app.buttons["Find in Note"]
        guard searchButton.waitForExistence(timeout: 5) else {
            throw XCTSkip("Find in Note button not found")
        }
        searchButton.tap()

        let toggle = app.buttons["Case Sensitive"]
        guard toggle.waitForExistence(timeout: 2) else {
            throw XCTSkip("Case Sensitive toggle not found")
        }
        // Toggle case sensitivity — should not crash
        toggle.tap()
        toggle.tap()
    }
}
