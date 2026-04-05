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
        // On iPhone in split-view, may need to tap the sidebar button
        let sidebarButton = app.buttons["Sidebar"]
        if sidebarButton.waitForExistence(timeout: 3) {
            sidebarButton.tap()
        }
        // Also try the navigation back button pattern used by FolderMoveUITests
        let backButton = app.navigationBars.buttons.firstMatch
        if backButton.exists && app.staticTexts["Smart Folders"].waitForExistence(timeout: 1) == false {
            // We might already be in the right place
        }
    }

    // MARK: - Sidebar Visibility

    func testSmartFoldersSectionIsVisible() throws {
        let app = launchApp()
        try skipIfOnboarding(app)
        navigateToSidebar(app: app)

        // The SmartFoldersSidebarSection shows "Smart Folders" label
        XCTAssertTrue(
            app.staticTexts["Smart Folders"].waitForExistence(timeout: 10),
            "Smart Folders section header should be visible in the sidebar"
        )
    }

    func testSmartFoldersSectionHasAddButton() throws {
        let app = launchApp()
        try skipIfOnboarding(app)
        navigateToSidebar(app: app)

        // Wait for the Smart Folders section
        guard app.staticTexts["Smart Folders"].waitForExistence(timeout: 10) else {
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

        guard app.staticTexts["Smart Folders"].waitForExistence(timeout: 10) else {
            throw XCTSkip("Smart Folders section not found")
        }

        // Tap the add button
        app.buttons["New smart folder"].tap()

        // Editor sheet should appear with navigation title
        XCTAssertTrue(
            app.navigationBars["New Smart Folder"].waitForExistence(timeout: 5),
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

        guard app.staticTexts["Smart Folders"].waitForExistence(timeout: 10) else {
            throw XCTSkip("Smart Folders section not found")
        }

        app.buttons["New smart folder"].tap()

        guard app.navigationBars["New Smart Folder"].waitForExistence(timeout: 5) else {
            throw XCTSkip("Editor did not appear")
        }

        // Tags disclosure group should always be visible (even with no tags)
        XCTAssertTrue(
            app.buttons["Tags"].waitForExistence(timeout: 5),
            "Tags section should always be visible in the editor"
        )
    }

    func testEditorShowsPriorityPickers() throws {
        let app = launchApp()
        try skipIfOnboarding(app)
        navigateToSidebar(app: app)

        guard app.staticTexts["Smart Folders"].waitForExistence(timeout: 10) else {
            throw XCTSkip("Smart Folders section not found")
        }

        app.buttons["New smart folder"].tap()

        guard app.navigationBars["New Smart Folder"].waitForExistence(timeout: 5) else {
            throw XCTSkip("Editor did not appear")
        }

        // Expand Task Filters section
        let taskFilters = app.buttons["Task Filters"]
        if taskFilters.waitForExistence(timeout: 5) {
            taskFilters.tap()
        }

        // Priority pickers should exist (not textfields)
        XCTAssertTrue(
            app.buttons["Min Priority"].waitForExistence(timeout: 5),
            "Min Priority should be a Picker (not a TextField)"
        )
        XCTAssertTrue(
            app.buttons["Max Priority"].waitForExistence(timeout: 5),
            "Max Priority should be a Picker (not a TextField)"
        )
    }

    // MARK: - Edit Smart Folder

    func testEditSmartFolder_UpdatesName() throws {
        let app = launchApp()
        try skipIfOnboarding(app)
        navigateToSidebar(app: app)

        guard app.staticTexts["Smart Folders"].waitForExistence(timeout: 10) else {
            throw XCTSkip("Smart Folders section not found")
        }

        // Create a folder first
        app.buttons["New smart folder"].tap()
        guard app.navigationBars["New Smart Folder"].waitForExistence(timeout: 5) else {
            throw XCTSkip("Editor did not appear")
        }
        let nameField = app.textFields["Name"]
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

        guard app.staticTexts["Smart Folders"].waitForExistence(timeout: 10) else {
            throw XCTSkip("Smart Folders section not found")
        }

        // Create a folder to delete
        app.buttons["New smart folder"].tap()
        guard app.navigationBars["New Smart Folder"].waitForExistence(timeout: 5) else {
            throw XCTSkip("Editor did not appear")
        }
        let nameField = app.textFields["Name"]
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

        guard app.staticTexts["Smart Folders"].waitForExistence(timeout: 10) else {
            throw XCTSkip("Smart Folders section not found")
        }

        // Create a folder
        app.buttons["New smart folder"].tap()
        guard app.navigationBars["New Smart Folder"].waitForExistence(timeout: 5) else {
            throw XCTSkip("Editor did not appear")
        }
        let nameField = app.textFields["Name"]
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
