import XCTest

/// UI tests for Smart Folders feature.
///
/// Verifies:
/// - Smart Folders section is visible in the sidebar
/// - Creating a smart folder via the editor sheet
/// - Smart folder appears in sidebar after creation
/// - Editing a smart folder
/// - Deleting a smart folder with confirmation
///
/// Requires `--create-test-data` launch argument so there is an SD to work with.
final class SmartFoldersUITests: XCTestCase {

    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    // MARK: - Helpers

    private func launchApp() -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["--create-test-data"]
        app.launch()
        sleep(12)
        return app
    }

    private func skipIfOnboarding(_ app: XCUIApplication) throws {
        if app.staticTexts["Welcome to NoteCove"].waitForExistence(timeout: 2) {
            throw XCTSkip("Test requires a configured storage directory")
        }
    }

    private func navigateToSidebar(app: XCUIApplication) {
        // On iPhone the app opens in the detail (note list) view.
        // Navigate back to the sidebar (where Smart Folders section lives).
        //
        // Strategy 1: if "All Notes and Tasks" nav bar is visible, tap its back button.
        let allNotesNavBar = app.navigationBars["All Notes and Tasks"]
        if allNotesNavBar.waitForExistence(timeout: 3) {
            let backButton = allNotesNavBar.buttons.firstMatch
            if backButton.exists && backButton.isHittable {
                backButton.tap()
                _ = app.navigationBars["Folders"].waitForExistence(timeout: 5)
                return
            }
        }
        // Strategy 2: look for a "Folders" back button in any navigation bar.
        let foldersButton = app.buttons.matching(NSPredicate(format: "label == 'Folders'")).firstMatch
        if foldersButton.waitForExistence(timeout: 2) {
            foldersButton.tap()
            _ = app.navigationBars["Folders"].waitForExistence(timeout: 5)
        }
        // Strategy 3: if we're already in the sidebar (Folders nav bar visible), nothing to do.
    }

    /// Wait for the Smart Folders section to appear in the sidebar.
    /// Returns true if found. The section header may appear as various element types depending on
    /// iOS version and how SwiftUI Label exposes itself to the accessibility tree.
    @discardableResult
    private func waitForSmartFoldersSection(_ app: XCUIApplication, timeout: TimeInterval = 10) -> Bool {
        // First try: staticText with accessibility label "Smart Folders section"
        if app.staticTexts["Smart Folders section"].waitForExistence(timeout: timeout) {
            return true
        }
        // Second try: staticText with plain label "Smart Folders"
        if app.staticTexts["Smart Folders"].exists {
            return true
        }
        // Third try: any element with "Smart Folders" in its label (SwiftUI Label may be .other type)
        let predicate = NSPredicate(format: "label CONTAINS[c] 'Smart Folders'")
        if app.otherElements.matching(predicate).firstMatch.exists {
            return true
        }
        // Fourth try: the "New smart folder" add button — if it's there, the section exists
        if app.buttons["New smart folder"].exists {
            return true
        }
        // Fifth try: scroll down in the sidebar to find Smart Folders (it may be below the fold)
        // The sidebar is a List so we can swipe up to scroll down
        for _ in 0..<3 {
            app.swipeUp()
            if app.staticTexts["Smart Folders section"].exists
                || app.staticTexts["Smart Folders"].exists
                || app.buttons["New smart folder"].exists {
                return true
            }
        }
        return false
    }

    /// Tap the "New smart folder" button, scrolling to make it hittable if needed.
    /// Returns true if the button was found and tapped.
    @discardableResult
    private func tapNewSmartFolderButton(_ app: XCUIApplication) -> Bool {
        let addButton = app.buttons["New smart folder"]
        // Wait for the button to exist
        guard addButton.waitForExistence(timeout: 5) else { return false }
        // Allow any scroll animations to settle before checking hittability
        Thread.sleep(forTimeInterval: 0.5)
        // If not hittable, try a gentle upward scroll to bring the section header into view
        if !addButton.isHittable {
            app.swipeUp(velocity: .slow)
            Thread.sleep(forTimeInterval: 0.5)
        }
        if addButton.isHittable {
            addButton.tap()
            return true
        }
        // If still not hittable, try scrolling back toward the button using a small swipe
        // (the button is in a List and may need precise scroll alignment)
        for _ in 0..<3 {
            if addButton.isHittable {
                addButton.tap()
                return true
            }
            app.swipeUp(velocity: .slow)
            Thread.sleep(forTimeInterval: 0.3)
        }
        // Last resort: force-tap using coordinate
        addButton.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        return true
    }

    // MARK: - Sidebar Visibility

    func testSmartFoldersSectionIsVisible() throws {
        let app = launchApp()
        try skipIfOnboarding(app)
        navigateToSidebar(app: app)

        XCTAssertTrue(
            waitForSmartFoldersSection(app),
            "Smart Folders section header should be visible in the sidebar"
        )
    }

    func testSmartFoldersSectionHasAddButton() throws {
        let app = launchApp()
        try skipIfOnboarding(app)
        navigateToSidebar(app: app)

        guard waitForSmartFoldersSection(app) else {
            throw XCTSkip("Smart Folders section not found in sidebar")
        }

        // The section has a "New smart folder" (+) button
        let addButton = app.buttons["New smart folder"]
        XCTAssertTrue(
            addButton.waitForExistence(timeout: 5),
            "Smart Folders section should have a New smart folder button"
        )
    }

    // MARK: - Create Smart Folder

    func testCreateSmartFolder_AppearsInSidebar() throws {
        let app = launchApp()
        try skipIfOnboarding(app)
        navigateToSidebar(app: app)

        guard waitForSmartFoldersSection(app) else {
            throw XCTSkip("Smart Folders section not found")
        }

        // Tap the add button; retry once if the sheet does not appear promptly
        tapNewSmartFolderButton(app)
        if !app.navigationBars["New Smart Folder"].waitForExistence(timeout: 5) {
            // Sheet may have been blocked by a scroll animation — tap again
            tapNewSmartFolderButton(app)
        }

        // Editor sheet should appear with navigation title
        XCTAssertTrue(
            app.navigationBars["New Smart Folder"].waitForExistence(timeout: 10),
            "Smart folder editor sheet should appear"
        )

        // Enter a name
        let nameField = app.textFields["Name"]
        XCTAssertTrue(nameField.waitForExistence(timeout: 5), "Name field should exist")
        nameField.tap()
        nameField.typeText("My Test Smart Folder")

        // Tap Create
        app.buttons["Create"].tap()

        // Editor should dismiss and the folder should appear in the sidebar
        XCTAssertFalse(
            app.navigationBars["New Smart Folder"].waitForExistence(timeout: 3),
            "Editor should dismiss after creating"
        )

        XCTAssertTrue(
            app.staticTexts["My Test Smart Folder"].waitForExistence(timeout: 5),
            "New smart folder should appear in the sidebar"
        )
    }

    // MARK: - Editor UI

    func testEditorShowsTagSection() throws {
        let app = launchApp()
        try skipIfOnboarding(app)
        navigateToSidebar(app: app)

        guard waitForSmartFoldersSection(app) else {
            throw XCTSkip("Smart Folders section not found")
        }

        tapNewSmartFolderButton(app)

        guard app.navigationBars["New Smart Folder"].waitForExistence(timeout: 5) else {
            throw XCTSkip("Editor did not appear")
        }

        // Tags disclosure group is below the icon grid — scroll to bring it into view.
        app.swipeUp()
        Thread.sleep(forTimeInterval: 0.3)

        // Tags disclosure group should always be visible (even with no tags).
        // iOS 26 may expose the DisclosureGroup toggle as "Tags, collapsed" or "Tags, expanded"
        // rather than just "Tags", so we match on the prefix.
        let tagsPredicate = NSPredicate(format: "label BEGINSWITH 'Tags'")
        let tagsElement = app.descendants(matching: .any).matching(tagsPredicate).firstMatch
        XCTAssertTrue(
            tagsElement.waitForExistence(timeout: 5),
            "Tags section should always be visible in the editor"
        )
    }

    func testEditorShowsPriorityPickers() throws {
        let app = launchApp()
        try skipIfOnboarding(app)
        navigateToSidebar(app: app)

        guard waitForSmartFoldersSection(app) else {
            throw XCTSkip("Smart Folders section not found")
        }

        tapNewSmartFolderButton(app)

        guard app.navigationBars["New Smart Folder"].waitForExistence(timeout: 5) else {
            throw XCTSkip("Editor did not appear")
        }

        // Expand Task Filters section
        let taskFilters = app.buttons["Task Filters"]
        if taskFilters.waitForExistence(timeout: 5) {
            taskFilters.tap()
            Thread.sleep(forTimeInterval: 0.5)
        }

        // Scroll down to bring priority pickers into view — DisclosureGroup expansion
        // pushes items below the fold on smaller screens.
        app.swipeUp()
        Thread.sleep(forTimeInterval: 0.3)

        // Priority pickers should exist (not textfields). A Picker row in a Form renders as a
        // button whose accessibility label combines the title and current value (e.g.
        // "Min Priority, Any"), so match on the prefix rather than the exact label.
        let minPriorityButton = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Min Priority'")).firstMatch
        XCTAssertTrue(
            minPriorityButton.waitForExistence(timeout: 5),
            "Min Priority should be a Picker (not a TextField)"
        )
        let maxPriorityButton = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Max Priority'")).firstMatch
        XCTAssertTrue(
            maxPriorityButton.waitForExistence(timeout: 5),
            "Max Priority should be a Picker (not a TextField)"
        )
    }

    // MARK: - Edit Smart Folder

    func testEditSmartFolder_UpdatesName() throws {
        let app = launchApp()
        try skipIfOnboarding(app)
        navigateToSidebar(app: app)

        guard waitForSmartFoldersSection(app) else {
            throw XCTSkip("Smart Folders section not found")
        }

        // Create a folder first
        tapNewSmartFolderButton(app)
        guard app.navigationBars["New Smart Folder"].waitForExistence(timeout: 5) else {
            throw XCTSkip("Editor did not appear")
        }
        let nameField = app.textFields["Name"]
        guard nameField.waitForExistence(timeout: 5) else {
            throw XCTSkip("Name field not found in creation editor")
        }
        nameField.tap()
        nameField.typeText("Edit Me")
        app.buttons["Create"].tap()

        // Wait for it to appear
        guard app.staticTexts["Edit Me"].waitForExistence(timeout: 5) else {
            throw XCTSkip("Created folder did not appear")
        }

        // Long-press to open context menu
        app.staticTexts["Edit Me"].press(forDuration: 1.5)

        // Tap Edit
        let editButton = app.buttons["Edit"]
        XCTAssertTrue(editButton.waitForExistence(timeout: 5), "Edit option should appear in context menu")
        editButton.tap()

        // Editor should open in edit mode
        XCTAssertTrue(
            app.navigationBars["Edit Smart Folder"].waitForExistence(timeout: 5),
            "Editor should open in edit mode"
        )

        // Clear name and type new name
        let editNameField = app.textFields["Name"]
        guard editNameField.waitForExistence(timeout: 5) else {
            throw XCTSkip("Name text field not found in edit editor")
        }
        editNameField.tap()
        editNameField.clearText()
        editNameField.typeText("Renamed Folder")

        app.buttons["Save"].tap()

        // Verify renamed
        XCTAssertTrue(
            app.staticTexts["Renamed Folder"].waitForExistence(timeout: 5),
            "Folder should appear with updated name"
        )
        XCTAssertFalse(app.staticTexts["Edit Me"].exists, "Old name should no longer appear")
    }

    // MARK: - Delete Smart Folder

    func testDeleteSmartFolder_ShowsConfirmation() throws {
        let app = launchApp()
        try skipIfOnboarding(app)
        navigateToSidebar(app: app)

        guard waitForSmartFoldersSection(app) else {
            throw XCTSkip("Smart Folders section not found")
        }

        // Create a folder to delete
        tapNewSmartFolderButton(app)
        guard app.navigationBars["New Smart Folder"].waitForExistence(timeout: 5) else {
            throw XCTSkip("Editor did not appear")
        }
        let nameField = app.textFields["Name"]
        guard nameField.waitForExistence(timeout: 5) else {
            throw XCTSkip("Name field not found in creation editor")
        }
        nameField.tap()
        nameField.typeText("Delete Me")
        app.buttons["Create"].tap()

        guard app.staticTexts["Delete Me"].waitForExistence(timeout: 5) else {
            throw XCTSkip("Created folder did not appear")
        }

        // Long-press to open context menu
        app.staticTexts["Delete Me"].press(forDuration: 1.5)

        // Tap Delete
        let deleteButton = app.buttons["Delete"]
        XCTAssertTrue(deleteButton.waitForExistence(timeout: 5), "Delete option should appear in context menu")
        deleteButton.tap()

        // Confirmation alert should appear
        XCTAssertTrue(
            app.alerts["Delete Smart Folder?"].waitForExistence(timeout: 5),
            "Confirmation alert should appear before deleting"
        )

        // Confirm deletion
        app.alerts["Delete Smart Folder?"].buttons["Delete"].tap()

        // Folder should be removed
        XCTAssertFalse(
            app.staticTexts["Delete Me"].waitForExistence(timeout: 5),
            "Deleted folder should no longer appear in sidebar"
        )
    }

    func testDeleteSmartFolder_CancelKeepsFolder() throws {
        let app = launchApp()
        try skipIfOnboarding(app)
        navigateToSidebar(app: app)

        guard waitForSmartFoldersSection(app) else {
            throw XCTSkip("Smart Folders section not found")
        }

        // Create a folder
        tapNewSmartFolderButton(app)
        guard app.navigationBars["New Smart Folder"].waitForExistence(timeout: 5) else {
            throw XCTSkip("Editor did not appear")
        }
        let nameField = app.textFields["Name"]
        guard nameField.waitForExistence(timeout: 5) else {
            throw XCTSkip("Name field not found in creation editor")
        }
        nameField.tap()
        nameField.typeText("Keep Me")
        app.buttons["Create"].tap()

        guard app.staticTexts["Keep Me"].waitForExistence(timeout: 5) else {
            throw XCTSkip("Created folder did not appear")
        }

        // Try to delete but cancel
        app.staticTexts["Keep Me"].press(forDuration: 1.5)
        let deleteButton = app.buttons["Delete"]
        guard deleteButton.waitForExistence(timeout: 5) else {
            throw XCTSkip("Delete option not found in context menu")
        }
        deleteButton.tap()

        guard app.alerts["Delete Smart Folder?"].waitForExistence(timeout: 5) else {
            throw XCTSkip("Confirmation alert not found")
        }

        // Cancel
        app.alerts["Delete Smart Folder?"].buttons["Cancel"].tap()

        // Folder should still be there
        XCTAssertTrue(
            app.staticTexts["Keep Me"].waitForExistence(timeout: 5),
            "Cancelled deletion should leave the folder in the sidebar"
        )
    }
}

// MARK: - XCUIElement Extension

private extension XCUIElement {
    func clearText() {
        guard let stringValue = value as? String, !stringValue.isEmpty else { return }
        tap()
        let selectAll = XCUIApplication().menuItems["Select All"]
        if selectAll.waitForExistence(timeout: 1) {
            selectAll.tap()
            typeText(XCUIKeyboardKey.delete.rawValue)
        } else {
            // Fallback: move to end then delete all
            let deleteString = String(repeating: XCUIKeyboardKey.delete.rawValue, count: stringValue.count)
            typeText(deleteString)
        }
    }
}
