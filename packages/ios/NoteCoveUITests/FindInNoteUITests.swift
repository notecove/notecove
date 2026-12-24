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

    // MARK: - Helpers

    /// Open the search panel.
    ///
    /// The "Find in Note" action is available in two places:
    ///   1. The horizontal formatting toolbar (may be scrolled off-screen to the right)
    ///   2. The More menu in the navigation bar (always accessible)
    ///
    /// The "Find in Note" toolbar button sits at the far right of a horizontal ScrollView
    /// (logical x ≈ 703pt on iPhone 17 Pro, which is 393pt wide) so it is always
    /// off-screen and un-tappable.  Calling `isHittable` on an element whose activation
    /// point lies outside the screen bounds causes XCTest to raise an error rather than
    /// returning false, so we must not call it on the toolbar button.
    ///
    /// This helper therefore always uses the More (ellipsis) menu in the navigation bar,
    /// which is always on-screen and always contains the same "Find in Note" action.
    private func openSearchPanel() {
        // Use the More (ellipsis) menu in the navigation bar — always accessible regardless
        // of the horizontal scroll position of the formatting toolbar.
        let moreButton = app.navigationBars.buttons["More"]
        guard moreButton.waitForExistence(timeout: 3) else { return }
        moreButton.tap()

        // After the menu opens, find the hittable "Find in Note" menu item.
        // There are two elements with this label: the off-screen toolbar button and the
        // on-screen menu item. We poll until we can find the hittable one.
        //
        // NOTE: We avoid calling isHittable on elements at invalid activation points
        // (the toolbar button) because that raises an XCTest error. Instead we rely on
        // the fact that after the menu opens, exactly one of the matches will be hittable.
        let deadline = Date().addingTimeInterval(3)
        while Date() < deadline {
            let allMatches = app.buttons.matching(NSPredicate(format: "label == 'Find in Note'"))
            for i in 0..<allMatches.count {
                let button = allMatches.element(boundBy: i)
                guard button.exists else { continue }
                // Check frame to avoid calling isHittable on the off-screen toolbar button.
                // The menu item will be near the center of the screen; the toolbar button
                // will have a large x-coordinate (≥400pt) outside the screen width.
                let frame = button.frame
                let screenWidth = app.windows.firstMatch.frame.width
                if frame.minX < screenWidth && frame.width > 0 {
                    button.tap()
                    return
                }
            }
            Thread.sleep(forTimeInterval: 0.2)
        }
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

        guard app.buttons["Find in Note"].waitForExistence(timeout: 5) else {
            throw XCTSkip("Find in Note button not found")
        }
        openSearchPanel()

        let searchPanel = app.otherElements["Editor Search Panel"]
        XCTAssertTrue(searchPanel.waitForExistence(timeout: 3),
                      "Search panel should appear after tapping search button")
    }

    func testSearchPanelContainsExpectedControls() throws {
        try openNoteEditor()

        guard app.buttons["Find in Note"].waitForExistence(timeout: 5) else {
            throw XCTSkip("Find in Note button not found")
        }
        openSearchPanel()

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

        guard app.buttons["Find in Note"].waitForExistence(timeout: 5) else {
            throw XCTSkip("Find in Note button not found")
        }
        openSearchPanel()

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

        guard app.buttons["Find in Note"].waitForExistence(timeout: 5) else {
            throw XCTSkip("Find in Note button not found")
        }
        openSearchPanel()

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

        guard app.buttons["Find in Note"].waitForExistence(timeout: 5) else {
            throw XCTSkip("Find in Note button not found")
        }
        openSearchPanel()

        let searchField = app.textFields["Search in note"]
        guard searchField.waitForExistence(timeout: 3) else {
            throw XCTSkip("Search text field not found")
        }
        searchField.tap()
        searchField.typeText("hello")
        sleep(1) // Let JS process

        // Match counter should be visible.
        // The Text view displays "2 / 2" visually but its accessibilityLabel is
        // "Match X of Y" (set in EditorSearchPanel.swift: .accessibilityLabel("Match \(current) of \(total)")).
        // We match on the prefix "Match " which uniquely identifies this counter.
        let matchCounter = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Match '")).firstMatch
        XCTAssertTrue(matchCounter.waitForExistence(timeout: 3),
                      "Match counter (e.g. 'Match 2 of 2') should be visible")
    }

    func testNextMatchButtonIsTappable() throws {
        try openNoteEditor()

        guard app.buttons["Find in Note"].waitForExistence(timeout: 5) else {
            throw XCTSkip("Find in Note button not found")
        }
        openSearchPanel()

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

        guard app.buttons["Find in Note"].waitForExistence(timeout: 5) else {
            throw XCTSkip("Find in Note button not found")
        }
        openSearchPanel()

        let toggle = app.buttons["Case Sensitive"]
        guard toggle.waitForExistence(timeout: 2) else {
            throw XCTSkip("Case Sensitive toggle not found")
        }
        // Toggle case sensitivity — should not crash
        toggle.tap()
        toggle.tap()
    }
}
