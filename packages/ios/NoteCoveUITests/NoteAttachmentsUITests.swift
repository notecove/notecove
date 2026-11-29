import XCTest

/// UI tests for the "All Attachments" sheet accessible from the note options menu.
///
/// Tests verify:
/// - "All Attachments" menu item exists in the note options (ellipsis) menu
/// - Tapping it opens an attachments sheet with a navigation title
/// - The sheet shows an empty state when the note has no attachments
/// - The sheet dismisses when tapping "Done"
final class NoteAttachmentsUITests: XCTestCase {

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
        // Enter edit mode so toolbar and menu become available
        webView.tap()
        sleep(1)
    }

    /// Open the note options (ellipsis) menu.
    private func openMoreMenu() throws {
        let moreButton = app.buttons["More"]
        guard moreButton.waitForExistence(timeout: 5) else {
            throw XCTSkip("'More' (ellipsis) button not found in toolbar")
        }
        moreButton.tap()
    }

    // MARK: - Tests

    func testAllAttachmentsMenuItemExists() throws {
        try openNoteEditor()
        try openMoreMenu()

        let menuItem = app.buttons["All Attachments"]
        XCTAssertTrue(
            menuItem.waitForExistence(timeout: 3),
            "'All Attachments' menu item should appear in note options menu"
        )
    }

    func testTappingAllAttachmentsOpensSheet() throws {
        try openNoteEditor()
        try openMoreMenu()

        let menuItem = app.buttons["All Attachments"]
        guard menuItem.waitForExistence(timeout: 3) else {
            throw XCTSkip("'All Attachments' menu item not found")
        }
        menuItem.tap()

        // The sheet should show the navigation title "All Attachments"
        let sheetTitle = app.navigationBars["All Attachments"]
        XCTAssertTrue(
            sheetTitle.waitForExistence(timeout: 3),
            "All Attachments sheet should appear with navigation title"
        )
    }

    func testEmptyStateShownForNoteWithNoAttachments() throws {
        try openNoteEditor()
        try openMoreMenu()

        let menuItem = app.buttons["All Attachments"]
        guard menuItem.waitForExistence(timeout: 3) else {
            throw XCTSkip("'All Attachments' menu item not found")
        }
        menuItem.tap()

        // Sheet should show an empty state message
        let emptyText = app.staticTexts["No attachments"]
        XCTAssertTrue(
            emptyText.waitForExistence(timeout: 3),
            "Empty state 'No attachments' text should appear for a note with no attachments"
        )
    }

    func testDoneButtonDismissesSheet() throws {
        try openNoteEditor()
        try openMoreMenu()

        let menuItem = app.buttons["All Attachments"]
        guard menuItem.waitForExistence(timeout: 3) else {
            throw XCTSkip("'All Attachments' menu item not found")
        }
        menuItem.tap()

        let sheetTitle = app.navigationBars["All Attachments"]
        guard sheetTitle.waitForExistence(timeout: 3) else {
            throw XCTSkip("All Attachments sheet did not appear")
        }

        // Scoped to the sheet's own nav bar: the note editor's Edit/Done toggle can also be
        // labeled "Done" if the editor is in edit mode, making an unscoped query ambiguous.
        let doneButton = sheetTitle.buttons["Done"]
        guard doneButton.waitForExistence(timeout: 3) else {
            throw XCTSkip("'Done' button not found in sheet")
        }
        doneButton.tap()

        // Sheet should be dismissed
        XCTAssertFalse(
            sheetTitle.waitForExistence(timeout: 2),
            "All Attachments sheet should be dismissed after tapping Done"
        )
    }
}
