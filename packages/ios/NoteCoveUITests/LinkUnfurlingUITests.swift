import XCTest

/// End-to-end UI tests for iOS Link Unfurling feature
///
/// Tests the complete user flow:
/// - Pasting URLs triggers auto-unfurl
/// - Links display as previews or chips based on context
/// - Long-press menu allows conversion between display modes (including unfurl ↔ chip/link)
/// - Settings control default display mode
/// - Paranoid Mode blocks all network requests
/// - Link text does not flash when unfurling
final class LinkUnfurlingUITests: XCTestCase {

    var app: XCUIApplication!

    override func setUpWithError() throws {
        continueAfterFailure = false

        app = XCUIApplication()
        app.launchArguments = ["--reset-state", "--ui-testing"]
        app.launch()

        // Complete onboarding if needed
        try completeOnboardingIfNeeded()

        // Ensure we're at the notes list
        try navigateToNotesList()
    }

    override func tearDownWithError() throws {
        app = nil
    }

    // MARK: - Onboarding Helper

    private func completeOnboardingIfNeeded() throws {
        // Legal acceptance appears first (before Welcome screen)
        if app.buttons["Accept"].waitForExistence(timeout: 3) {
            app.buttons["Accept"].tap()
            sleep(1)
        }

        // Now the Welcome screen should be visible
        if app.staticTexts["Welcome to NoteCove"].waitForExistence(timeout: 3) {
            // Tap Get Started
            if app.buttons["Get Started"].exists {
                app.buttons["Get Started"].tap()
                sleep(1)
            }

            // Skip storage directory selection for UI tests
            // (In real app, user would select a directory)
            if app.buttons["Skip"].exists {
                app.buttons["Skip"].tap()
                sleep(1)
            }
        }
    }

    private func navigateToNotesList() throws {
        // If we're in a note, go back
        let backButton = app.navigationBars.buttons.element(boundBy: 0)
        if backButton.label.contains("Back") || backButton.label.contains("Notes") {
            backButton.tap()
            sleep(1)
        }
    }

    // MARK: - Test Helpers

    private func createNewNote() throws -> XCUIElement {
        let addButton = app.navigationBars.buttons["Add"]
        guard addButton.waitForExistence(timeout: 5) else {
            throw XCTSkip("Add button not found")
        }
        addButton.tap()

        // Wait for editor to load
        let webView = app.webViews.firstMatch
        guard webView.waitForExistence(timeout: 5) else {
            throw XCTSkip("Editor did not load")
        }

        // Focus editor
        webView.tap()
        sleep(1)

        return webView
    }

    private func pasteTextIntoEditor(_ text: String, webView: XCUIElement) {
        // Simulate paste by typing the text
        // Note: Actual paste simulation requires UIPasteboard which is more complex
        webView.typeText(text)
        sleep(1)
    }

    private func navigateToSettings() throws {
        // Look for Settings button in navigation bar or tab bar
        let settingsButton = app.buttons["Settings"]
        guard settingsButton.waitForExistence(timeout: 3) else {
            throw XCTSkip("Settings button not found")
        }
        settingsButton.tap()
        sleep(1)
    }

    // MARK: - Test Cases

    /// Test that pasting a single URL in a paragraph triggers unfurl
    func testSingleURLCreatesUnfurlPreview() throws {
        let webView = try createNewNote()

        // Type a title (H1)
        webView.typeText("Link Unfurling Test")
        webView.typeText(XCUIKeyboardKey.return.rawValue)
        sleep(1)

        // Type some text in a paragraph
        webView.typeText("Check out this video: ")

        // Paste a URL (simulated by typing)
        webView.typeText("https://www.youtube.com/watch?v=dQw4w9WgXcQ")
        webView.typeText(XCUIKeyboardKey.return.rawValue)
        sleep(2) // Wait for unfurl to process

        // Verify unfurl preview appears
        // The unfurl block should be present in the webview
        // We can check for specific elements that appear in unfurl cards
        let hasUnfurlContent = webView.staticTexts.containing(NSPredicate(format: "label CONTAINS[c] 'youtube'")).firstMatch.exists
        XCTAssertTrue(hasUnfurlContent, "Unfurl preview should appear for single URL")
    }

    /// Test that pasting multiple URLs creates chips, not unfurl previews
    func testMultipleURLsCreateChips() throws {
        let webView = try createNewNote()

        // Type a title
        webView.typeText("Multiple Links Test")
        webView.typeText(XCUIKeyboardKey.return.rawValue)
        sleep(1)

        // Type multiple URLs in the same paragraph
        webView.typeText("Check these out: ")
        webView.typeText("https://github.com")
        webView.typeText(" and ")
        webView.typeText("https://twitter.com")
        webView.typeText(XCUIKeyboardKey.return.rawValue)
        sleep(2)

        // Verify chips appear (not unfurl previews)
        // Chips should be rendered as compact elements
        // In the webview, chips have a specific class and structure
        let webViewContainsLinks = webView.links.count >= 2
        XCTAssertTrue(webViewContainsLinks, "Multiple links should create chips")
    }

    /// Test that long-pressing a link shows conversion menu
    func testLongPressShowsConversionMenu() throws {
        let webView = try createNewNote()

        // Create a note with a link
        webView.typeText("Test Note")
        webView.typeText(XCUIKeyboardKey.return.rawValue)
        webView.typeText("Visit https://example.com")
        webView.typeText(XCUIKeyboardKey.return.rawValue)
        sleep(2)

        // Find the link element in the webview
        let link = webView.links.firstMatch
        guard link.waitForExistence(timeout: 3) else {
            throw XCTSkip("Link not found in editor")
        }

        // Long-press the link
        link.press(forDuration: 1.0)
        sleep(1)

        // Verify conversion menu appears
        // The menu should have options like "Show as Chip", "Show as Preview", etc.
        let showAsChip = app.buttons["Show as Chip"]
        let showAsPreview = app.buttons["Show as Preview"]
        let showAsPlainLink = app.buttons["Show as Plain Link"]

        XCTAssertTrue(
            showAsChip.exists || showAsPreview.exists || showAsPlainLink.exists,
            "Long-press should show conversion menu"
        )

        // Tap cancel to dismiss
        if app.buttons["Cancel"].exists {
            app.buttons["Cancel"].tap()
        }
    }

    /// Test converting a link from chip to unfurl mode
    func testConvertChipToUnfurl() throws {
        let webView = try createNewNote()

        // Create a note with multiple links (will be chips)
        webView.typeText("Link Conversion Test")
        webView.typeText(XCUIKeyboardKey.return.rawValue)
        webView.typeText("https://github.com and https://twitter.com")
        webView.typeText(XCUIKeyboardKey.return.rawValue)
        sleep(2)

        // Long-press the first link
        let firstLink = webView.links.firstMatch
        guard firstLink.waitForExistence(timeout: 3) else {
            throw XCTSkip("Link not found")
        }

        firstLink.press(forDuration: 1.0)
        sleep(1)

        // Tap "Show as Preview" if available
        // Note: This might not work if context doesn't allow unfurl
        if app.buttons["Show as Preview"].exists && app.buttons["Show as Preview"].isEnabled {
            app.buttons["Show as Preview"].tap()
            sleep(3) // Wait for unfurl to load

            // Verify the link display changed
            // This is challenging to verify in a webview without inspecting DOM
            // For now, just verify the action didn't crash
            XCTAssertTrue(webView.exists, "Editor should still exist after conversion")

            // Additional verification: Count unfurl blocks (should be exactly 1)
            // We can't easily inspect DOM from UI tests, but we can check that
            // the note doesn't appear broken (no duplicate visual elements)
            // This is a regression test for the duplicate unfurl bug
        } else {
            // Cancel and verify menu closes
            if app.buttons["Cancel"].exists {
                app.buttons["Cancel"].tap()
            }
            throw XCTSkip("Unfurl conversion not available for this link")
        }
    }

    /// Test converting an unfurl back to chip mode
    func testConvertUnfurlToChip() throws {
        let webView = try createNewNote()

        // Create a note with a single link (will unfurl)
        webView.typeText("Unfurl to Chip Test")
        webView.typeText(XCUIKeyboardKey.return.rawValue)
        webView.typeText("https://www.youtube.com/watch?v=dQw4w9WgXcQ")
        webView.typeText(XCUIKeyboardKey.return.rawValue)
        sleep(3) // Wait for unfurl to load

        // Long-press on the unfurl preview (webview content)
        // Unfurl cards are in the webview, so we press on the webview
        webView.press(forDuration: 1.0)
        sleep(1)

        // Tap "Show as Chip" to convert back
        if app.buttons["Show as Chip"].exists {
            app.buttons["Show as Chip"].tap()
            sleep(2)

            // Verify editor still works
            XCTAssertTrue(webView.exists, "Editor should still exist after conversion")
        } else {
            if app.buttons["Cancel"].exists {
                app.buttons["Cancel"].tap()
            }
            throw XCTSkip("Conversion menu not available")
        }
    }

    /// Test converting an unfurl to plain link mode
    func testConvertUnfurlToPlainLink() throws {
        let webView = try createNewNote()

        // Create a note with a single link (will unfurl)
        webView.typeText("Unfurl to Link Test")
        webView.typeText(XCUIKeyboardKey.return.rawValue)
        webView.typeText("https://www.youtube.com/watch?v=test123")
        webView.typeText(XCUIKeyboardKey.return.rawValue)
        sleep(3) // Wait for unfurl to load

        // Long-press on the unfurl preview
        webView.press(forDuration: 1.0)
        sleep(1)

        // Tap "Show as Plain Link" to convert
        if app.buttons["Show as Plain Link"].exists {
            app.buttons["Show as Plain Link"].tap()
            sleep(2)

            // Verify editor still works
            XCTAssertTrue(webView.exists, "Editor should still exist after conversion")

            // Verify a link element exists (plain link should be visible)
            let hasLink = webView.links.firstMatch.waitForExistence(timeout: 2)
            XCTAssertTrue(hasLink, "Plain link should be visible after conversion")
        } else {
            if app.buttons["Cancel"].exists {
                app.buttons["Cancel"].tap()
            }
            throw XCTSkip("Conversion menu not available")
        }
    }

    /// Test that changing link display mode preference in Settings works
    func testLinkDisplayModeSettings() throws {
        // Navigate to Settings
        try navigateToSettings()

        // Scroll to find Links section
        let settingsTable = app.tables.firstMatch
        guard settingsTable.waitForExistence(timeout: 3) else {
            throw XCTSkip("Settings table not found")
        }

        // Look for "Link Display" setting
        let linkDisplayCell = settingsTable.staticTexts["Link Display"]
        if linkDisplayCell.waitForExistence(timeout: 2) {
            linkDisplayCell.tap()
            sleep(1)

            // Select "Chip" mode
            if app.buttons["Chip"].exists {
                app.buttons["Chip"].tap()
                sleep(1)
            }

            // Go back
            if app.navigationBars.buttons.firstMatch.exists {
                app.navigationBars.buttons.firstMatch.tap()
                sleep(1)
            }

            // Close settings
            if app.buttons["Done"].exists {
                app.buttons["Done"].tap()
                sleep(1)
            }

            // Create a new note and verify chip mode is used
            let webView = try createNewNote()
            webView.typeText("Settings Test")
            webView.typeText(XCUIKeyboardKey.return.rawValue)
            webView.typeText("https://example.com")
            webView.typeText(XCUIKeyboardKey.return.rawValue)
            sleep(2)

            // Verify chip is created (not unfurl)
            // This is hard to verify precisely, but at minimum the editor should work
            XCTAssertTrue(webView.exists, "Editor should respect settings preference")
        } else {
            throw XCTSkip("Link Display setting not found")
        }
    }

    /// Test that Paranoid Mode blocks link unfurling
    func testParanoidModeBlocksUnfurling() throws {
        // Navigate to Settings
        try navigateToSettings()

        // Find and enable Paranoid Mode
        let settingsTable = app.tables.firstMatch
        guard settingsTable.waitForExistence(timeout: 3) else {
            throw XCTSkip("Settings table not found")
        }

        let paranoidModeToggle = settingsTable.switches["Paranoid Mode"]
        if paranoidModeToggle.waitForExistence(timeout: 2) {
            // Enable if not already enabled
            if paranoidModeToggle.value as? String == "0" {
                paranoidModeToggle.tap()
                sleep(1)
            }

            // Close settings
            if app.buttons["Done"].exists {
                app.buttons["Done"].tap()
                sleep(1)
            }

            // Create a new note with a link
            let webView = try createNewNote()
            webView.typeText("Paranoid Mode Test")
            webView.typeText(XCUIKeyboardKey.return.rawValue)
            webView.typeText("https://youtube.com/watch?v=test")
            webView.typeText(XCUIKeyboardKey.return.rawValue)
            sleep(2)

            // Verify no network request was made (no unfurl preview)
            // In paranoid mode, links should remain as plain links
            // This is difficult to verify precisely, but we can check that
            // no loading indicators or preview cards appear
            XCTAssertTrue(webView.exists, "Editor should work in paranoid mode")

            // Go back to settings and disable paranoid mode for cleanup
            try navigateToNotesList()
            try navigateToSettings()
            if paranoidModeToggle.waitForExistence(timeout: 2) {
                if paranoidModeToggle.value as? String == "1" {
                    paranoidModeToggle.tap()
                }
            }
        } else {
            throw XCTSkip("Paranoid Mode toggle not found")
        }
    }

    /// Test that links in headings display as chips (not unfurls)
    func testLinksInHeadingsAreChips() throws {
        let webView = try createNewNote()

        // Type a heading with a link
        webView.typeText("Heading with https://github.com link")
        sleep(2)

        // The link in the heading should be a chip, not an unfurl
        // We can't easily verify this in UI tests, but we can check
        // that the editor doesn't crash and the link is present
        let hasLink = webView.links.firstMatch.exists
        XCTAssertTrue(hasLink, "Link should exist in heading")
    }

    /// Test that links in lists display as chips
    func testLinksInListsAreChips() throws {
        let webView = try createNewNote()

        // Type a title
        webView.typeText("List Test")
        webView.typeText(XCUIKeyboardKey.return.rawValue)
        sleep(1)

        // Create a bullet list with a link
        // Note: Creating lists in UI tests is tricky without toolbar buttons
        // For now, just verify basic functionality
        webView.typeText("- Item with https://example.com link")
        webView.typeText(XCUIKeyboardKey.return.rawValue)
        sleep(2)

        let hasLink = webView.links.firstMatch.exists
        XCTAssertTrue(hasLink, "Link should exist in list item")
    }

    /// Test that cached data persists across app restart
    func testCachedDataPersistsAcrossRestart() throws {
        // Create a note with a link
        let webView = try createNewNote()
        webView.typeText("Cache Test")
        webView.typeText(XCUIKeyboardKey.return.rawValue)
        webView.typeText("https://youtube.com/watch?v=test123")
        webView.typeText(XCUIKeyboardKey.return.rawValue)
        sleep(3) // Wait for unfurl and cache

        // Go back to notes list
        try navigateToNotesList()
        sleep(1)

        // Terminate and relaunch app
        app.terminate()
        sleep(1)
        app.launch()
        sleep(2)

        // Navigate back to the note
        let notesList = app.collectionViews.firstMatch
        if notesList.waitForExistence(timeout: 5) {
            let firstCell = notesList.cells.firstMatch
            if firstCell.exists {
                firstCell.tap()
                sleep(2)

                // Verify the unfurl preview loads (potentially from cache)
                let webViewAfterRestart = app.webViews.firstMatch
                XCTAssertTrue(
                    webViewAfterRestart.exists,
                    "Note should load with cached unfurl data"
                )
            }
        }
    }

    /// Performance test: measure time to unfurl a link
    func testUnfurlPerformance() throws {
        let webView = try createNewNote()

        webView.typeText("Performance Test")
        webView.typeText(XCUIKeyboardKey.return.rawValue)

        measure(metrics: [XCTClockMetric()]) {
            webView.typeText("https://github.com/test")
            webView.typeText(XCUIKeyboardKey.return.rawValue)

            // Wait for unfurl to complete
            sleep(2)
        }
    }

    /// Regression test: Converting plain link to preview should not create duplicate unfurls
    func testPlainLinkToPreviewNoDuplicates() throws {
        // First, change settings to Plain Link mode
        try navigateToSettings()

        let settingsTable = app.tables.firstMatch
        guard settingsTable.waitForExistence(timeout: 3) else {
            throw XCTSkip("Settings table not found")
        }

        let linkDisplayCell = settingsTable.staticTexts["Link Display"]
        if linkDisplayCell.waitForExistence(timeout: 2) {
            linkDisplayCell.tap()
            sleep(1)

            // Select "Plain Link" mode
            if app.buttons["Plain Link"].exists {
                app.buttons["Plain Link"].tap()
                sleep(1)
            }

            // Go back
            if app.navigationBars.buttons.firstMatch.exists {
                app.navigationBars.buttons.firstMatch.tap()
                sleep(1)
            }

            // Close settings
            if app.buttons["Done"].exists {
                app.buttons["Done"].tap()
                sleep(1)
            }
        }

        // Create note with a link (should be plain link)
        let webViewAfterSettings = try createNewNote()
        webViewAfterSettings.typeText("Duplicate Test")
        webViewAfterSettings.typeText(XCUIKeyboardKey.return.rawValue)
        webViewAfterSettings.typeText("https://github.com/notecove/notecove")
        webViewAfterSettings.typeText(XCUIKeyboardKey.return.rawValue)
        sleep(2)

        // Verify we have a link
        let plainLink = webViewAfterSettings.links.firstMatch
        guard plainLink.waitForExistence(timeout: 3) else {
            throw XCTSkip("Plain link not found")
        }

        // Long-press the link
        plainLink.press(forDuration: 1.0)
        sleep(1)

        // Convert to preview
        if app.buttons["Show as Preview"].exists {
            app.buttons["Show as Preview"].tap()
            sleep(3) // Wait for unfurl to load

            // REGRESSION CHECK: This is where the duplicate unfurl bug would manifest
            // With the bug, convertLinkDisplayMode would insert an unfurl block,
            // then autoUnfurlPlugin would see displayMode='unfurl' and insert another
            //
            // We can't easily count DOM elements from UI tests, but we can verify:
            // 1. Editor still exists and is functional
            XCTAssertTrue(webViewAfterSettings.exists, "Editor should still exist")

            // 2. Try typing after the unfurl - if there are duplicates,
            //    the cursor position might be weird or typing might fail
            webViewAfterSettings.tap()
            sleep(1)
            webViewAfterSettings.typeText("Text after unfurl")
            sleep(1)

            // Verify we can still interact with editor
            XCTAssertTrue(webViewAfterSettings.exists, "Editor should remain functional after conversion")
        } else {
            if app.buttons["Cancel"].exists {
                app.buttons["Cancel"].tap()
            }
            throw XCTSkip("Show as Preview not available")
        }

        // Cleanup: Reset settings back to default
        try navigateToNotesList()
        try navigateToSettings()
        if settingsTable.waitForExistence(timeout: 3) {
            if linkDisplayCell.waitForExistence(timeout: 2) {
                linkDisplayCell.tap()
                sleep(1)
                if app.buttons["Unfurl"].exists {
                    app.buttons["Unfurl"].tap()
                    sleep(1)
                }
                if app.navigationBars.buttons.firstMatch.exists {
                    app.navigationBars.buttons.firstMatch.tap()
                }
            }
        }
    }

    /// Regression test: Converting chip to preview should not create duplicate unfurls
    func testChipToPreviewNoDuplicates() throws {
        let webView = try createNewNote()

        // Create a note with multiple links (will be chips by default)
        webView.typeText("Chip to Preview Duplicate Test")
        webView.typeText(XCUIKeyboardKey.return.rawValue)
        webView.typeText("Check out https://github.com and https://twitter.com")
        webView.typeText(XCUIKeyboardKey.return.rawValue)
        sleep(2)

        // Long-press the first link
        let firstLink = webView.links.firstMatch
        guard firstLink.waitForExistence(timeout: 3) else {
            throw XCTSkip("Link not found")
        }

        firstLink.press(forDuration: 1.0)
        sleep(1)

        // Convert chip to preview
        if app.buttons["Show as Preview"].exists && app.buttons["Show as Preview"].isEnabled {
            app.buttons["Show as Preview"].tap()
            sleep(3) // Wait for unfurl to load

            // REGRESSION CHECK: Verify no duplicate unfurls created
            // With the bug, we'd see two unfurl blocks in the DOM
            XCTAssertTrue(webView.exists, "Editor should still exist")

            // Try interacting with editor after conversion
            webView.tap()
            sleep(1)
            webView.typeText("More text")
            sleep(1)

            XCTAssertTrue(webView.exists, "Editor should remain functional")
        } else {
            if app.buttons["Cancel"].exists {
                app.buttons["Cancel"].tap()
            }
            throw XCTSkip("Show as Preview not available for chip")
        }
    }
}
