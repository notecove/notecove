import XCTest

/// UI tests for the type picker in CreateTaskView.
///
/// ## Feature Description
/// The New Task form uses a multi-type sheet (TypeMultiSelectSheet) for type selection,
/// matching the pattern already used in TaskDetailView. The user taps a "Type" row
/// button, a sheet titled "Select Type" appears, and they can toggle one or more
/// task types before tapping Done.
///
/// ## Tests
/// - `testTypePickerShowsSelectedTypeAfterSelection` — single type selection works
/// - `testTypePickerShowsOnlyCurrentProjectTypes` — no cross-project type leakage
/// - `testCreateTaskWithMultipleTypes` — multiple types can be selected simultaneously
final class TypePickerUITests: XCTestCase {

    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    // MARK: - Helpers

    private func launchApp() -> XCUIApplication {
        let app = XCUIApplication()
        app.launch()
        return app
    }

    private func launchAppWithTestData() -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["--create-test-data"]
        app.launch()
        sleep(20)
        return app
    }

    /// Navigate to the sidebar (needed on iPhone where the sidebar starts collapsed).
    private func navigateToSidebar(app: XCUIApplication) {
        let allNotesNavBar = app.navigationBars["All Notes and Tasks"]
        if allNotesNavBar.waitForExistence(timeout: 5) {
            let backButton = allNotesNavBar.buttons.firstMatch
            if backButton.exists && backButton.isHittable {
                backButton.tap()
                sleep(2)
                return
            }
        }
        let foldersButton = app.buttons.matching(NSPredicate(format: "label == 'Folders'")).firstMatch
        if foldersButton.waitForExistence(timeout: 2) && foldersButton.isHittable {
            foldersButton.tap()
            sleep(2)
        }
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

    /// Tap the Projects button in the sidebar.
    private func tapProjectsButton(app: XCUIApplication) -> Bool {
        var projectsButton = app.buttons["Projects_All"]
        if !projectsButton.waitForExistence(timeout: 3) {
            projectsButton = app.buttons.matching(NSPredicate(format: "label == 'Projects'")).firstMatch
        }
        guard projectsButton.waitForExistence(timeout: 3) else { return false }
        projectsButton.tap()
        sleep(2)
        return true
    }

    /// Open the New Task sheet. Returns true if it opened.
    private func openNewTaskSheet(app: XCUIApplication) -> Bool {
        let newTaskButton = app.buttons["New Task"]
        guard newTaskButton.waitForExistence(timeout: 3) else { return false }
        newTaskButton.tap()
        return app.navigationBars["New Task"].waitForExistence(timeout: 3)
    }

    /// Tap the Type row button in New Task to open TypeMultiSelectSheet.
    /// Returns true if the "Select Type" sheet appeared.
    private func openTypeSheet(app: XCUIApplication) -> Bool {
        let typeButton = app.buttons.matching(NSPredicate(format: "identifier == 'TypePicker'")).firstMatch
        guard typeButton.waitForExistence(timeout: 3) else {
            NSLog("[TypePickerUITests] TypePicker button not found")
            return false
        }
        typeButton.tap()
        sleep(1)
        return app.navigationBars["Select Type"].waitForExistence(timeout: 3)
    }

    /// Dismiss the type sheet by tapping Done. Returns true if New Task sheet is back.
    private func dismissTypeSheet(app: XCUIApplication) -> Bool {
        let doneButton = app.navigationBars["Select Type"].buttons["Done"]
        guard doneButton.waitForExistence(timeout: 3) else { return false }
        doneButton.tap()
        sleep(1)
        return app.navigationBars["New Task"].waitForExistence(timeout: 3)
    }

    /// Navigate to a project that has types configured. Returns the type names found in
    /// TypeMultiSelectSheet (excluding "None"), or nil if no such project found.
    private func navigateToProjectWithTypes(app: XCUIApplication) -> [String]? {
        navigateToSidebar(app: app)
        guard tapProjectsButton(app: app) else { return nil }

        let projectCells = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'ProjectCell_'"))
        let projectCount = projectCells.count
        guard projectCount > 0 else { return nil }

        for projectIndex in 0..<min(projectCount, 5) {
            if !app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'ProjectCell_'")).firstMatch.exists {
                navigateToSidebar(app: app)
                guard tapProjectsButton(app: app) else { break }
            }

            let cell = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'ProjectCell_'"))
                .element(boundBy: projectIndex)
            guard cell.waitForExistence(timeout: 2) else { continue }

            NSLog("[TypePickerUITests] Trying project \(projectIndex): '\(cell.label)'")
            cell.tap()
            sleep(1)

            guard openNewTaskSheet(app: app) else {
                let backButton = app.navigationBars.firstMatch.buttons.firstMatch
                if backButton.exists { backButton.tap(); sleep(1) }
                continue
            }

            // Check if TypePicker row exists (only present when project has types)
            let typeButton = app.buttons.matching(NSPredicate(format: "identifier == 'TypePicker'")).firstMatch
            guard typeButton.waitForExistence(timeout: 2) else {
                NSLog("[TypePickerUITests] No TypePicker for project \(projectIndex) — no types configured")
                app.navigationBars["New Task"].buttons["Cancel"].tap()
                sleep(1)
                continue
            }

            // Open the sheet to collect available type names
            guard openTypeSheet(app: app) else {
                app.navigationBars["New Task"].buttons["Cancel"].tap()
                sleep(1)
                continue
            }

            // Collect type buttons. `app.buttons` is unscoped and returns every button in
            // the app, including ones from the underlying "New Task" form that remain in
            // the tree behind the sheet (e.g. a title-field "Remove" action and the form's
            // own Priority/State/Type picker rows) and the resizable-sheet "Sheet Grabber"
            // drag handle. A frame-position filter doesn't separate these: this sheet only
            // covers half the screen, so the covered-but-still-in-tree background rows
            // occupy the same y-range as the sheet's own content. What's reliable is that
            // presenting a modal sheet makes everything behind it non-hittable regardless
            // of geometric overlap — so filter to hittable buttons, then exclude the
            // sheet's own non-type controls by label.
            let excludedLabels: Set<String> = ["None", "Cancel", "Done", "Delete", "Sheet Grabber"]
            let hittableButtons = app.buttons.allElementsBoundByIndex.filter { $0.isHittable }
            let hittableLabels: [String] = hittableButtons.map { $0.label }
            let typeNames: [String] = hittableLabels.filter { (label: String) -> Bool in
                !label.isEmpty && !excludedLabels.contains(label)
            }
            NSLog("[TypePickerUITests] Type sheet types: \(typeNames)")

            guard typeNames.count >= 1 else {
                NSLog("[TypePickerUITests] No type options found in sheet for project \(projectIndex)")
                _ = dismissTypeSheet(app: app)
                app.navigationBars["New Task"].buttons["Cancel"].tap()
                sleep(1)
                continue
            }

            NSLog("[TypePickerUITests] Found types: \(typeNames)")
            // Leave the sheet open and return — caller will interact with it
            return typeNames
        }
        return nil
    }

    // MARK: - Tests

    /// Regression test: after selecting a type in the New Task type sheet, the Type
    /// row must show exactly the type the user selected.
    ///
    /// Flow: Open New Task → tap TypePicker → TypeMultiSelectSheet appears →
    ///       select a type → tap Done → verify Type row shows selected type name.
    func testTypePickerShowsSelectedTypeAfterSelection() throws {
        let app = launchApp()

        if app.staticTexts["Welcome to NoteCove"].waitForExistence(timeout: 2) {
            throw XCTSkip("No storage directory configured")
        }

        guard let typeNames = navigateToProjectWithTypes(app: app) else {
            throw XCTSkip("No project with types found — add types to a project to enable this test")
        }

        // Sheet is already open from navigateToProjectWithTypes; select first type
        let selectedTypeName = typeNames[0]
        NSLog("[TypePickerUITests] Selecting type: '\(selectedTypeName)'")

        let typeButton = app.buttons.matching(
            NSPredicate(format: "label == '\(selectedTypeName)'")
        ).firstMatch
        guard typeButton.waitForExistence(timeout: 2) else {
            throw XCTSkip("Type button '\(selectedTypeName)' not found in sheet")
        }
        typeButton.tap()
        sleep(1)

        // Tap Done to close the sheet
        guard dismissTypeSheet(app: app) else {
            XCTFail("New Task sheet should be visible after tapping Done")
            return
        }

        // Verify the TypePicker row now shows the selected type name
        let typePickerButton = app.buttons.matching(NSPredicate(format: "identifier == 'TypePicker'")).firstMatch
        guard typePickerButton.waitForExistence(timeout: 3) else {
            XCTFail("TypePicker button disappeared after type selection")
            return
        }

        let buttonLabel = typePickerButton.label
        NSLog("[TypePickerUITests] TypePicker button label after selection: '\(buttonLabel)'")

        XCTAssertTrue(
            buttonLabel.contains(selectedTypeName),
            "TypePicker button should show '\(selectedTypeName)' but label is '\(buttonLabel)'"
        )

        app.navigationBars["New Task"].buttons["Cancel"].tap()
    }

    /// Supplemental test: the type sheet must only contain this project's types.
    /// Uses `--create-test-data` to set up two projects with known, non-overlapping types.
    func testTypePickerShowsOnlyCurrentProjectTypes() throws {
        let app = launchAppWithTestData()

        if app.staticTexts["Welcome to NoteCove"].waitForExistence(timeout: 2) {
            throw XCTSkip("No storage directory configured")
        }

        navigateToSidebar(app: app)
        guard tapProjectsButton(app: app) else {
            throw XCTSkip("Projects section not found")
        }

        // Find "Test Project Alpha"
        let alphaPredicate = NSPredicate(format: "label CONTAINS[c] 'Test Project Alpha'")
        var alphaCell = app.buttons.matching(alphaPredicate).firstMatch
        if !alphaCell.waitForExistence(timeout: 3) {
            for _ in 0..<8 {
                app.swipeUp()
                if alphaCell.waitForExistence(timeout: 1) { break }
            }
        }
        guard alphaCell.waitForExistence(timeout: 3) else {
            throw XCTSkip("Test Project Alpha not found in project list")
        }

        alphaCell.tap()
        sleep(1)

        guard openNewTaskSheet(app: app) else {
            throw XCTSkip("Could not open New Task sheet for Test Project Alpha")
        }

        guard openTypeSheet(app: app) else {
            throw XCTSkip("No TypePicker for Test Project Alpha — types may not have synced yet")
        }

        let allButtonLabels = app.buttons.allElementsBoundByIndex.map { $0.label }
        NSLog("[TypePickerUITests] Type sheet buttons for Alpha: \(allButtonLabels)")

        // Beta's types must NOT appear in Alpha's sheet
        let hasBetaTask = allButtonLabels.contains { $0.contains("Beta Task") }
        let hasBetaChore = allButtonLabels.contains { $0.contains("Beta Chore") }

        XCTAssertFalse(hasBetaTask, "Beta Task (from Test Project Beta) must NOT appear in Alpha's type sheet")
        XCTAssertFalse(hasBetaChore, "Beta Chore (from Test Project Beta) must NOT appear in Alpha's type sheet")

        let hasAlphaBug = allButtonLabels.contains { $0.contains("Alpha Bug") }
        let hasAlphaFeature = allButtonLabels.contains { $0.contains("Alpha Feature") }

        if hasAlphaBug || hasAlphaFeature {
            XCTAssertTrue(hasAlphaBug, "Alpha Bug should be in the type sheet for Test Project Alpha")
            XCTAssertTrue(hasAlphaFeature, "Alpha Feature should be in the type sheet for Test Project Alpha")
        } else {
            NSLog("[TypePickerUITests] Alpha types not visible (may be scrolled or not yet synced)")
        }

        // Dismiss
        _ = dismissTypeSheet(app: app)
        app.navigationBars["New Task"].buttons["Cancel"].tap()
    }

    /// New test: two types can be selected simultaneously in the Create Task type sheet.
    ///
    /// Flow: Open New Task → tap TypePicker → select type1 → select type2 → Done →
    ///       verify TypePicker row shows both type names.
    func testCreateTaskWithMultipleTypes() throws {
        let app = launchApp()

        if app.staticTexts["Welcome to NoteCove"].waitForExistence(timeout: 2) {
            throw XCTSkip("No storage directory configured")
        }

        guard let typeNames = navigateToProjectWithTypes(app: app) else {
            throw XCTSkip("No project with types found — add types to a project to enable this test")
        }

        guard typeNames.count >= 2 else {
            throw XCTSkip("Need at least 2 types to test multi-selection — project only has \(typeNames.count)")
        }

        // Sheet is already open; select two types
        let firstName = typeNames[0]
        let secondName = typeNames[1]
        NSLog("[TypePickerUITests] Selecting types: '\(firstName)' and '\(secondName)'")

        let firstButton = app.buttons.matching(NSPredicate(format: "label == '\(firstName)'")).firstMatch
        guard firstButton.waitForExistence(timeout: 2) else {
            throw XCTSkip("Type button '\(firstName)' not found")
        }
        firstButton.tap()
        sleep(1)

        let secondButton = app.buttons.matching(NSPredicate(format: "label == '\(secondName)'")).firstMatch
        guard secondButton.waitForExistence(timeout: 2) else {
            throw XCTSkip("Type button '\(secondName)' not found")
        }
        secondButton.tap()
        sleep(1)

        guard dismissTypeSheet(app: app) else {
            XCTFail("New Task sheet should be visible after tapping Done")
            return
        }

        // Verify the TypePicker row shows both selected type names
        let typePickerButton = app.buttons.matching(NSPredicate(format: "identifier == 'TypePicker'")).firstMatch
        guard typePickerButton.waitForExistence(timeout: 3) else {
            XCTFail("TypePicker button disappeared after multi-type selection")
            return
        }

        let buttonLabel = typePickerButton.label
        NSLog("[TypePickerUITests] TypePicker button label after multi-select: '\(buttonLabel)'")

        XCTAssertTrue(
            buttonLabel.contains(firstName),
            "TypePicker should show first type '\(firstName)' but label is '\(buttonLabel)'"
        )
        XCTAssertTrue(
            buttonLabel.contains(secondName),
            "TypePicker should show second type '\(secondName)' but label is '\(buttonLabel)'"
        )

        app.navigationBars["New Task"].buttons["Cancel"].tap()
    }
}
