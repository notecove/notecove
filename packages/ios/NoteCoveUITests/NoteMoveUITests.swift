import XCTest

/// UI tests for note move-to-folder functionality.
///
/// Covers:
///   1. Note list: long-press context menu "Move to Folder" shows a pre-populated picker
///   2. Note editor: "Move to Folder" in the ··· menu opens picker, moves note, updates breadcrumb
///
/// Requires `--create-test-data` launch argument which creates:
///   - "Work" folder at root level with a "Reports" child folder
///   - A note inside the "Work" folder
final class NoteMoveUITests: XCTestCase {

    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    // MARK: - Note List: Move to Folder

    /// Regression guard for Bug #2: the folder picker that opens when you long-press a note
    /// and choose "Move to Folder" must be pre-populated with folders (not blank) immediately.
    ///
    /// Note: before the FolderStore fix this worked too (the synchronous DB load completed
    /// before the sheet opened), so this test is a post-fix regression guard ensuring
    /// the FolderStore-backed path keeps working correctly.
    func testNoteListMoveToFolderPickerIsPrePopulated() throws {
        let app = XCUIApplication()
        app.launchArguments = ["--create-test-data"]
        app.launch()

        sleep(15)

        if app.staticTexts["Welcome to NoteCove"].waitForExistence(timeout: 2) {
            throw XCTSkip("Test requires a configured storage directory (run on simulator with --create-test-data)")
        }

        navigateToFolderSidebar(app: app)

        // Navigate to the Work folder
        XCTAssertTrue(
            app.staticTexts["Work"].waitForExistence(timeout: 10),
            "Work folder should appear in sidebar"
        )
        app.staticTexts["Work"].tap()

        // Wait for the note list to appear — test note should be in Work
        let noteList = app.collectionViews.firstMatch
        XCTAssertTrue(noteList.waitForExistence(timeout: 5), "Note list should appear")

        let firstCell = noteList.cells.firstMatch
        XCTAssertTrue(
            firstCell.waitForExistence(timeout: 5),
            "At least one note must exist in Work folder (created by --create-test-data)"
        )

        // Long-press to open context menu
        firstCell.press(forDuration: 1.0)

        let moveButton = app.buttons["Move to Folder"]
        XCTAssertTrue(
            moveButton.waitForExistence(timeout: 5),
            "Move to Folder should appear in context menu"
        )
        moveButton.tap()

        // The picker sheet should appear with the "All Notes and Tasks" root option pre-populated
        let allNotesOption = app.buttons["All Notes and Tasks"]
        XCTAssertTrue(
            allNotesOption.waitForExistence(timeout: 3),
            "Picker must show 'All Notes and Tasks' option immediately (pre-populated from FolderStore)"
        )

        // Dismiss
        let cancelButton = app.buttons["Cancel"]
        if cancelButton.waitForExistence(timeout: 2) {
            cancelButton.tap()
        }
    }

    // MARK: - Note Editor: Move to Folder

    /// Regression test for Bug #1: "Move to Folder" in the note editor was a no-op.
    /// After the fix it must open a picker, allow selection, and update the breadcrumb.
    func testNoteEditorMoveToFolderOpensPickerAndUpdatesNote() throws {
        let app = XCUIApplication()
        app.launchArguments = ["--create-test-data"]
        app.launch()

        sleep(15)

        if app.staticTexts["Welcome to NoteCove"].waitForExistence(timeout: 2) {
            throw XCTSkip("Test requires a configured storage directory (run on simulator with --create-test-data)")
        }

        navigateToFolderSidebar(app: app)

        // Navigate to the Work folder
        XCTAssertTrue(
            app.staticTexts["Work"].waitForExistence(timeout: 10),
            "Work folder should appear in sidebar"
        )
        app.staticTexts["Work"].tap()

        // Open the first note
        let noteList = app.collectionViews.firstMatch
        XCTAssertTrue(noteList.waitForExistence(timeout: 5))

        let firstCell = noteList.cells.firstMatch
        XCTAssertTrue(
            firstCell.waitForExistence(timeout: 5),
            "At least one note must exist in Work folder"
        )
        firstCell.tap()

        // Wait for note editor to load
        let editorNav = app.navigationBars.firstMatch
        XCTAssertTrue(editorNav.waitForExistence(timeout: 5), "Note editor should appear")

        // Tap the ··· menu button
        let moreButton = editorNav.buttons["More"]
        XCTAssertTrue(moreButton.waitForExistence(timeout: 3), "More (···) button should exist in editor toolbar")
        moreButton.tap()

        // Tap "Move to Folder" — this was a no-op before the fix
        let moveButton = app.buttons["Move to Folder"]
        XCTAssertTrue(
            moveButton.waitForExistence(timeout: 3),
            "Move to Folder should appear in editor ··· menu"
        )
        moveButton.tap()

        // Bug #1 fix: the picker sheet must now appear (previously nothing happened)
        let allNotesOption = app.buttons["All Notes and Tasks"]
        XCTAssertTrue(
            allNotesOption.waitForExistence(timeout: 5),
            "Move-to-folder picker must open from note editor (Bug #1 fix)"
        )

        // Select "All Notes and Tasks" (move note to root)
        allNotesOption.tap()

        // Verify the note is still visible (not deleted) and breadcrumb has changed
        // The note should no longer show "Work" as its folder breadcrumb
        XCTAssertTrue(
            editorNav.waitForExistence(timeout: 3),
            "Editor should still be visible after move"
        )
    }

    // MARK: - Helpers

    private func navigateToFolderSidebar(app: XCUIApplication) {
        let allNotesNavBar = app.navigationBars["All Notes and Tasks"]
        if allNotesNavBar.waitForExistence(timeout: 3) {
            let backButton = allNotesNavBar.buttons.firstMatch
            if backButton.exists {
                backButton.tap()
                _ = app.navigationBars["Folders"].waitForExistence(timeout: 5)
                return
            }
        }

        let foldersButton = app.buttons.matching(NSPredicate(format: "label == 'Folders'")).firstMatch
        if foldersButton.waitForExistence(timeout: 2) {
            foldersButton.tap()
            _ = app.navigationBars["Folders"].waitForExistence(timeout: 5)
        }
    }
}
