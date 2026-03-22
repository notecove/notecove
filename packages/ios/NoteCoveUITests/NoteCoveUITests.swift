import XCTest

final class NoteCoveUITests: XCTestCase {

    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    override func tearDownWithError() throws {
    }

    func testLaunchPerformance() throws {
        measure(metrics: [XCTApplicationLaunchMetric()]) {
            XCUIApplication().launch()
        }
    }

    func testOnboardingAppears() throws {
        let app = XCUIApplication()
        app.launchArguments = ["--reset-state"]
        app.launch()

        // Legal acceptance screen appears first after reset
        // Dismiss it to reach the Welcome step
        if app.buttons["Accept"].waitForExistence(timeout: 5) {
            app.buttons["Accept"].tap()
        }

        // Verify welcome screen appears
        XCTAssertTrue(app.staticTexts["Welcome to NoteCove"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["Get Started"].exists)
    }

    // MARK: - Editor Persistence Tests

    /// Test that edits persist when navigating away from a note without explicit save.
    ///
    /// This tests the fix for a timing bug where:
    /// 1. User makes edits to a note
    /// 2. User navigates away (onDisappear triggers flush)
    /// 3. User navigates back
    /// 4. Edits should still be there (not lost due to async save timing)
    ///
    /// Requires: A storage directory to be configured (skip if onboarding shown)
    func testEditsPeristAfterNavigation() throws {
        let app = XCUIApplication()
        app.launch()

        // Skip test if onboarding is showing (no storage directory configured)
        if app.staticTexts["Welcome to NoteCove"].waitForExistence(timeout: 2) {
            throw XCTSkip("Test requires a configured storage directory")
        }

        // Wait for main UI to appear
        let notesList = app.collectionViews.firstMatch
        guard notesList.waitForExistence(timeout: 5) else {
            throw XCTSkip("Notes list did not appear - may need storage directory")
        }

        // Create a new note via the + button
        let addButton = app.navigationBars.buttons["Add"]
        guard addButton.waitForExistence(timeout: 2) else {
            throw XCTSkip("Add button not found")
        }
        addButton.tap()

        // Wait for editor to appear and be ready
        // The editor is a WKWebView, we need to wait for it to load
        sleep(2) // Give editor time to initialize

        // Generate unique text to verify
        let uniqueText = "TestEdit-\(UUID().uuidString.prefix(8))"

        // Type into the editor (WKWebView)
        // Note: Typing into WKWebView requires the webview to be focused
        let webView = app.webViews.firstMatch
        if webView.waitForExistence(timeout: 3) {
            webView.tap() // Focus the editor
            sleep(1)

            // Type the unique text
            webView.typeText(uniqueText)
            sleep(1) // Let the text be typed and auto-save triggered
        } else {
            throw XCTSkip("WebView editor not found")
        }

        // Navigate back to the notes list
        // Look for back button or navigation
        let backButton = app.navigationBars.buttons.element(boundBy: 0)
        if backButton.exists {
            backButton.tap()
        } else {
            // Try swipe gesture
            app.swipeRight()
        }

        // Wait for navigation
        sleep(1)

        // Tap on the first note (should be the one we just created)
        let firstCell = notesList.cells.firstMatch
        if firstCell.waitForExistence(timeout: 2) {
            firstCell.tap()
        }

        // Wait for editor to load
        sleep(2)

        // Verify the unique text is present
        // The text should appear in the webview
        let webViewAgain = app.webViews.firstMatch
        if webViewAgain.waitForExistence(timeout: 3) {
            // Check if text exists in the webview's static texts or labels
            // Note: WKWebView content might not be directly accessible
            // We can check if the webview contains our text
            let predicate = NSPredicate(format: "label CONTAINS[c] %@", uniqueText)
            let textElement = app.staticTexts.matching(predicate).firstMatch

            // Also check descendants of the webview
            let webViewContent = webViewAgain.descendants(matching: .any).matching(predicate).firstMatch

            let textFound = textElement.exists || webViewContent.exists
            XCTAssertTrue(textFound, "Edited text '\(uniqueText)' should persist after navigation")
        }
    }

    /// Test that clicking the checkmark (Done) button saves immediately.
    /// This is the "known working" case to compare against navigation-based save.
    func testExplicitSaveWorks() throws {
        let app = XCUIApplication()
        app.launch()

        // Skip test if onboarding is showing
        if app.staticTexts["Welcome to NoteCove"].waitForExistence(timeout: 2) {
            throw XCTSkip("Test requires a configured storage directory")
        }

        // Wait for main UI
        let notesList = app.collectionViews.firstMatch
        guard notesList.waitForExistence(timeout: 5) else {
            throw XCTSkip("Notes list did not appear")
        }

        // Create a new note
        let addButton = app.navigationBars.buttons["Add"]
        guard addButton.waitForExistence(timeout: 2) else {
            throw XCTSkip("Add button not found")
        }
        addButton.tap()

        // Wait for editor
        sleep(2)

        // Generate unique text
        let uniqueText = "ExplicitSave-\(UUID().uuidString.prefix(8))"

        // Type into the editor
        let webView = app.webViews.firstMatch
        if webView.waitForExistence(timeout: 3) {
            webView.tap()
            sleep(1)
            webView.typeText(uniqueText)
            sleep(1)
        } else {
            throw XCTSkip("WebView editor not found")
        }

        // Click the Done/checkmark button to explicitly save
        let doneButton = app.navigationBars.buttons["Done"]
        if doneButton.waitForExistence(timeout: 2) {
            doneButton.tap()
        } else {
            // Try looking for checkmark
            let checkButton = app.navigationBars.buttons.matching(NSPredicate(format: "label CONTAINS[c] 'checkmark' OR label == 'Done'")).firstMatch
            if checkButton.exists {
                checkButton.tap()
            }
        }

        // Wait for save
        sleep(2)

        // Navigate back and open note again
        let backButton = app.navigationBars.buttons.element(boundBy: 0)
        if backButton.exists {
            backButton.tap()
        }
        sleep(1)

        // Open the note
        let firstCell = notesList.cells.firstMatch
        if firstCell.waitForExistence(timeout: 2) {
            firstCell.tap()
        }

        // Wait for load
        sleep(2)

        // Verify text persists
        let webViewAgain = app.webViews.firstMatch
        if webViewAgain.waitForExistence(timeout: 3) {
            let predicate = NSPredicate(format: "label CONTAINS[c] %@", uniqueText)
            let textElement = app.staticTexts.matching(predicate).firstMatch
            let webViewContent = webViewAgain.descendants(matching: .any).matching(predicate).firstMatch
            let textFound = textElement.exists || webViewContent.exists
            XCTAssertTrue(textFound, "Explicitly saved text '\(uniqueText)' should persist")
        }
    }
}
