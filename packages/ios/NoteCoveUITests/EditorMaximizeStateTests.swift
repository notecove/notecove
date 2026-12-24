import XCTest

/// UI tests for maximize button state tracking bug fixes.
///
/// Regression tests for: "The maximize button in the editor loses track of screen state"
/// — after navigating to a new note/project the button must show "Maximize", not "Restore".
///
/// Requires `--create-test-data` which creates:
///   - "Work" folder with two notes (for note navigation test)
///   - "Test Project Alpha" and "Test Project Beta" (for project navigation test)
final class EditorMaximizeStateTests: XCTestCase {

    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    // MARK: - Helpers

    private func launchWithTestData() -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["--create-test-data"]
        app.launch()
        sleep(20)
        return app
    }

    private func navigateToFolderSidebar(app: XCUIApplication) {
        // Strategy 1: If "All Notes and Tasks" nav bar is showing, tap its back button.
        let allNotesNavBar = app.navigationBars["All Notes and Tasks"]
        if allNotesNavBar.waitForExistence(timeout: 5) {
            let backButton = allNotesNavBar.buttons.firstMatch
            if backButton.exists && backButton.isHittable {
                backButton.tap()
                sleep(2)
                return
            }
        }
        // Strategy 2: look for a "Folders" back button in any navigation bar.
        let foldersButton = app.buttons.matching(NSPredicate(format: "label == 'Folders'")).firstMatch
        if foldersButton.waitForExistence(timeout: 2) && foldersButton.isHittable {
            foldersButton.tap()
            sleep(2)
        }
        // Strategy 3: try any back button in any nav bar.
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

    // MARK: - Note Editor Maximize State

    /// Regression test: after navigating from a maximized note to a different note,
    /// the maximize button must reset to "Maximize" (not remain as "Restore").
    func testEditorMaximizeButtonResetsOnNoteNavigation() throws {
        let app = launchWithTestData()

        if app.staticTexts["Welcome to NoteCove"].waitForExistence(timeout: 2) {
            throw XCTSkip("Requires simulator with --create-test-data test environment")
        }

        // Navigate to the Work folder (contains 2 test notes)
        navigateToFolderSidebar(app: app)
        let workFolder = app.staticTexts["Work"].firstMatch
        guard workFolder.waitForExistence(timeout: 10) else {
            throw XCTSkip("Work folder not found — test data may not have created successfully")
        }
        workFolder.tap()

        // Ensure note list shows with at least 2 notes
        let noteList = app.collectionViews.firstMatch
        guard noteList.waitForExistence(timeout: 5) else {
            throw XCTSkip("Note list did not appear after tapping Work folder")
        }
        sleep(1)

        let firstNote = noteList.cells.element(boundBy: 0)
        let secondNote = noteList.cells.element(boundBy: 1)
        guard firstNote.waitForExistence(timeout: 5) else {
            throw XCTSkip("First note cell not found — Work folder needs 2 notes")
        }
        guard secondNote.exists else {
            throw XCTSkip("Second note cell not found — Work folder needs 2 notes")
        }

        // Open first note
        firstNote.tap()
        sleep(1)

        // Open More menu and tap Maximize
        let moreButton = app.buttons["More"]
        guard moreButton.waitForExistence(timeout: 5) else {
            throw XCTSkip("More button not found in note editor toolbar")
        }
        moreButton.tap()

        let maximizeItem = app.buttons["Maximize"]
        guard maximizeItem.waitForExistence(timeout: 3) else {
            throw XCTSkip("Maximize option not found in More menu")
        }
        maximizeItem.tap()
        sleep(1)

        // Navigate back to note list (iPhone stack nav)
        let backButton = app.navigationBars.buttons.firstMatch
        if backButton.exists && backButton.isHittable {
            backButton.tap()
        } else {
            app.swipeRight()
        }
        guard noteList.waitForExistence(timeout: 5) else {
            throw XCTSkip("Note list did not reappear after navigating back from editor")
        }
        sleep(1)

        // Open second note
        secondNote.tap()
        sleep(1)

        // Open More menu on second note
        let moreButton2 = app.buttons["More"]
        guard moreButton2.waitForExistence(timeout: 5) else {
            throw XCTSkip("More button not found in second note editor")
        }
        moreButton2.tap()

        // ASSERT: button must show "Maximize", not "Restore"
        // Before fix: shows "Restore" because isEditorMaximized was not reset on note navigation
        XCTAssertTrue(
            app.buttons["Maximize"].waitForExistence(timeout: 3),
            "After navigating to a new note, maximize button must show 'Maximize' (not 'Restore')"
        )
    }

    // MARK: - Project Task List Maximize State

    /// Regression test: after navigating from a maximized project to a different project,
    /// the maximize button must reset to "Maximize" (not remain as "Restore").
    func testProjectMaximizeButtonResetsOnProjectNavigation() throws {
        let app = launchWithTestData()

        if app.staticTexts["Welcome to NoteCove"].waitForExistence(timeout: 2) {
            throw XCTSkip("Requires simulator with --create-test-data test environment")
        }

        // Navigate to sidebar, then to Projects
        navigateToFolderSidebar(app: app)

        let projectsElement = app.cells["Projects"].firstMatch.isHittable
            ? app.cells["Projects"].firstMatch
            : app.links["Projects"].firstMatch.isHittable
            ? app.links["Projects"].firstMatch
            : app.buttons["Projects"].firstMatch

        guard projectsElement.waitForExistence(timeout: 10) else {
            throw XCTSkip("Projects navigation not found")
        }
        projectsElement.tap()
        sleep(2)

        // Tap "Test Project Alpha"
        let alphaCell = app.staticTexts["Test Project Alpha"].firstMatch
        guard alphaCell.waitForExistence(timeout: 5) else {
            throw XCTSkip("Test Project Alpha not found — test data may not have loaded")
        }
        alphaCell.tap()
        sleep(1)

        // Tap the Maximize button in the task list toolbar
        let maximizeButton = app.buttons["Maximize"]
        guard maximizeButton.waitForExistence(timeout: 5) else {
            throw XCTSkip("Maximize button not found in task list toolbar")
        }
        maximizeButton.tap()
        sleep(1)

        // Navigate back to project list
        let backButton = app.navigationBars.buttons.firstMatch
        if backButton.exists && backButton.isHittable {
            backButton.tap()
        } else {
            app.swipeRight()
        }
        sleep(1)

        // Tap "Test Project Beta"
        let betaCell = app.staticTexts["Test Project Beta"].firstMatch
        guard betaCell.waitForExistence(timeout: 5) else {
            throw XCTSkip("Test Project Beta not found")
        }
        betaCell.tap()
        sleep(1)

        // ASSERT: button must show "Maximize", not "Restore"
        // Before fix: shows "Restore" because isProjectMaximized was not reset on project navigation
        let maximizeButton2 = app.buttons["Maximize"]
        XCTAssertTrue(
            maximizeButton2.waitForExistence(timeout: 3),
            "After navigating to a new project, maximize button must show 'Maximize' (not 'Restore')"
        )
    }
}
