import XCTest

/// E2E regression test: folder create/rename/delete operations must live-update the sidebar
/// immediately — without the user navigating away and back.
///
/// Bug: "Folder modifications don't live update"
///   - Create a folder → it doesn't appear until you leave and return
///
/// Requires `--create-test-data` launch argument (sets up a configured storage directory).
final class FolderLiveUpdateUITests: XCTestCase {

    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    // MARK: - Folder Creation Live Update

    /// Creates a new folder via the toolbar button and asserts it appears in the sidebar
    /// immediately — without navigating away and back.
    ///
    /// This is the primary regression test for the live-update bug.
    func testNewFolderAppearsImmediatelyAfterCreation() throws {
        let app = XCUIApplication()
        app.launchArguments = ["--create-test-data"]
        app.launch()

        // Wait for the app to initialize, run fullSync, and render.
        sleep(20)

        // Skip if onboarding appears (no storage directory configured on this simulator).
        if app.staticTexts["Welcome to NoteCove"].waitForExistence(timeout: 2) {
            throw XCTSkip("Test requires a configured storage directory (run on simulator with --create-test-data)")
        }

        // On iPhone the app starts in the note list; navigate back to the folder sidebar.
        navigateToFolderSidebar(app: app)

        // Tap the "New folder or storage" toolbar button.
        let newFolderButton = app.buttons["New folder or storage"]
        XCTAssertTrue(
            newFolderButton.waitForExistence(timeout: 10),
            "New folder or storage button should be visible in the sidebar toolbar"
        )
        newFolderButton.tap()

        // "New folder or storage" is a Menu; tap its "New Folder" item to open the alert.
        let newFolderMenuItem = app.buttons["New Folder"]
        XCTAssertTrue(
            newFolderMenuItem.waitForExistence(timeout: 5),
            "Menu should show a 'New Folder' item"
        )
        newFolderMenuItem.tap()

        // The "New Folder" alert should appear.
        let alert = app.alerts["New Folder"]
        XCTAssertTrue(
            alert.waitForExistence(timeout: 5),
            "New Folder alert should appear after tapping the toolbar button"
        )

        // Type a unique folder name so we can reliably identify it in the sidebar.
        let uniqueName = "LiveUpdate-\(Int(Date().timeIntervalSince1970) % 100000)"
        let textField = alert.textFields["Folder name"]
        XCTAssertTrue(textField.exists, "Alert must contain 'Folder name' text field")
        textField.tap()
        textField.typeText(uniqueName)

        // Confirm creation.
        alert.buttons["Create"].tap()

        // KEY ASSERTION: the new folder must appear in the sidebar RIGHT NOW.
        // We do NOT navigate away — this is exactly the bug scenario.
        // A 3-second window is generous; a correct reactive fix updates within milliseconds.
        XCTAssertTrue(
            app.staticTexts[uniqueName].waitForExistence(timeout: 3),
            "Newly created folder '\(uniqueName)' must appear in the sidebar immediately " +
            "(live-update regression — bug: required navigate-away-and-back to see folder)"
        )
    }

    // MARK: - Helpers

    /// On iPhone, the app starts in the note list (detail) view.
    /// Navigate back to the sidebar so folders are visible.
    private func navigateToFolderSidebar(app: XCUIApplication) {
        // Strategy 1: tap back button in "All Notes and Tasks" nav bar.
        let allNotesNavBar = app.navigationBars["All Notes and Tasks"]
        if allNotesNavBar.waitForExistence(timeout: 5) {
            let backButton = allNotesNavBar.buttons.firstMatch
            if backButton.exists && backButton.isHittable {
                backButton.tap()
                sleep(2)
                return
            }
        }

        // Strategy 2: tap a "Folders" back button if visible.
        let foldersButton = app.buttons.matching(
            NSPredicate(format: "label == 'Folders'")
        ).firstMatch
        if foldersButton.waitForExistence(timeout: 2) && foldersButton.isHittable {
            foldersButton.tap()
            sleep(2)
            return
        }

        // Strategy 3: tap the first nav bar button (last resort).
        let anyNavBar = app.navigationBars.firstMatch
        if anyNavBar.waitForExistence(timeout: 2) {
            let firstButton = anyNavBar.buttons.firstMatch
            if firstButton.exists && firstButton.isHittable &&
               firstButton.label != "More" && firstButton.label != "Add" {
                firstButton.tap()
                sleep(2)
            }
        }
    }
}
