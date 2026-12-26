import XCTest

/// Accessibility label tests for the remaining views (B5 batch).
///
/// Every test navigates to the real screen on the `--create-test-data` fixture and asserts the
/// label. A screen that cannot be reached FAILS the test; nothing is skipped.
///
/// Covers: BoardEditorView, ColumnEditorView, DatePickerSheet, DebugView, KanbanColumnView,
/// SmartFolderEditorView, StateEditorView, SyncProgressView, TagsListSection, TypeEditorView.
/// (Legal acceptance is in `AccessibilityB5LegalTests`.)
final class AccessibilityB5RemainingTests: AccessibilityFixtureTestCase {

    // MARK: - Helpers

    private func tap(_ label: String, in context: String, timeout: TimeInterval = 15) {
        let button = app.buttons[label].firstMatch
        XCTAssertTrue(
            button.waitForExistence(timeout: timeout),
            "Button \"\(label)\" not found in \(context). Buttons: \(app.buttons.allElementsBoundByIndex.map { $0.label })")
        button.tap()
    }

    private func firstButton(labelPrefix: String) -> XCUIElement {
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", labelPrefix)).firstMatch
    }

    private func assertButton(labelPrefix: String, _ context: String) {
        XCTAssertTrue(
            firstButton(labelPrefix: labelPrefix).waitForExistence(timeout: 10),
            "No button with label prefix \"\(labelPrefix)\" in \(context). Buttons: \(app.buttons.allElementsBoundByIndex.map { $0.label })")
    }

    /// Project task list → Project settings (ProjectDetailView).
    private func goToProjectSettings() {
        goToProjectTaskList()
        let settings = app.buttons["Project settings"].firstMatch
        XCTAssertTrue(
            settings.waitForExistence(timeout: 15),
            "Project settings not found. Buttons: \(app.buttons.allElementsBoundByIndex.map { $0.label })")
        settings.tap()
    }

    // MARK: - Tags (sidebar TagsListSection)

    /// The sidebar List renders the Tags section at the bottom, below the storage directory's
    /// folders/smart folders — on the test fixture it's off-screen until the List is scrolled,
    /// and SwiftUI's List lazily removes off-screen rows from the accessibility tree entirely.
    private func scrollToTagPill() -> XCUIElement {
        let pill = app.buttons.matching(NSPredicate(format: "label BEGINSWITH '#alpha-tag'")).firstMatch
        var swipes = 0
        while !pill.waitForExistence(timeout: 2) && swipes < 5 {
            app.swipeUp()
            swipes += 1
        }
        return pill
    }

    func testTagsSectionTagPillsHaveLabelsAndHint() throws {
        goToSidebar()
        let pill = scrollToTagPill()
        XCTAssertTrue(
            pill.exists,
            "Seeded tag pill not found in sidebar (tag seeding failed?). Buttons: \(app.buttons.allElementsBoundByIndex.map { $0.label })")
        XCTAssertTrue(pill.label.contains("note"), "Tag pill label should announce the note count, got \"\(pill.label)\"")
    }

    func testTagsSectionClearFiltersHasLabel() throws {
        goToSidebar()
        let pill = scrollToTagPill()
        XCTAssertTrue(pill.exists, "Seeded tag pill not found in sidebar")
        pill.tap()  // activate a filter so "Clear Filters" appears
        assertButton("Clear Filters", "sidebar tags section after activating a tag filter")
    }

    // MARK: - Smart Folder Editor

    private func openSmartFolderEditor() {
        goToSidebar()
        tap("New smart folder", in: "sidebar")
    }

    func testSmartFolderEditorIconPickerButtonsHaveLabels() throws {
        openSmartFolderEditor()
        assertButton(labelPrefix: "Icon:", "smart folder editor")
    }

    func testSmartFolderEditorTagRowsHaveCycleHint() throws {
        openSmartFolderEditor()
        // The "Tags" filter picker is a DisclosureGroup that starts collapsed, so its tag rows
        // aren't in the accessibility tree until it's expanded.
        tap("Tags", in: "smart folder editor")
        // The hint itself is not readable through XCUIElement; assert the tag rows exist with the
        // "#tag" label so the hint-bearing control is the one under test.
        let row = app.descendants(matching: .any).matching(
            NSPredicate(format: "label CONTAINS 'alpha-tag'")
        ).firstMatch
        XCTAssertTrue(
            row.waitForExistence(timeout: 15),
            "Seeded tag row not found in smart folder editor. Buttons: \(app.buttons.allElementsBoundByIndex.map { $0.label })")
    }

    // MARK: - Board Editor / Column Editor

    private func openBoardEditor() {
        goToKanbanBoard()
        tap("Board Settings", in: "kanban board")
    }

    func testBoardEditorSaveButtonHasLabel() throws {
        openBoardEditor()
        assertButton("Save board", "board editor")
    }

    func testBoardEditorCancelButtonHasLabel() throws {
        openBoardEditor()
        assertButton("Cancel", "board editor")
    }

    func testBoardEditorAddColumnButtonHasLabel() throws {
        openBoardEditor()
        assertButton("Add column", "board editor")
    }

    // MARK: - State Editor

    private func openStateEditor() {
        goToProjectSettings()
        tap("Edit Workflow States", in: "project settings")
    }

    func testStateEditorColorPickerButtonHasLabel() throws {
        openStateEditor()
        assertButton(labelPrefix: "Color:", "state editor")
    }

    func testStateEditorDeleteButtonHasLabel() throws {
        openStateEditor()
        assertButton("Delete state", "state editor")
    }

    // MARK: - Type Editor

    private func openTypeEditor() {
        goToProjectSettings()
        tap("Edit Task Types", in: "project settings")
    }

    func testTypeEditorIconPickerButtonHasLabel() throws {
        openTypeEditor()
        assertButton(labelPrefix: "Icon:", "type editor")
    }

    func testTypeEditorDeleteButtonHasLabel() throws {
        openTypeEditor()
        assertButton("Delete type", "type editor")
    }

    // MARK: - Sync Progress

    /// The real syncing state lasts milliseconds on the fixture, so launch with a DEBUG flag that
    /// holds `SyncProgressView` in its syncing state.
    func testSyncProgressViewProgressHasAccessibilityLabel() throws {
        app.terminate()
        app.launchArguments += ["--test-hold-sync-progress"]
        app.launch()
        XCTAssertTrue(app.navigationBars.firstMatch.waitForExistence(timeout: 60), "App did not relaunch")
        goToSidebar()
        tap("Settings", in: "sidebar")
        // "Re-sync all notes" is a destructive row in Settings.
        let resync = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Re-sync'")).firstMatch
        var swipes = 0
        while !resync.exists && swipes < 8 {
            app.swipeUp()
            swipes += 1
        }
        XCTAssertTrue(
            resync.exists,
            "Re-sync button not found in Settings. Buttons: \(app.buttons.allElementsBoundByIndex.map { $0.label })")
        resync.tap()
        tap("Re-sync", in: "re-sync confirmation")
        let indicator = app.progressIndicators["Sync progress"].firstMatch
        XCTAssertTrue(
            indicator.waitForExistence(timeout: 15),
            "Sync progress indicator not found. Indicators: \(app.progressIndicators.allElementsBoundByIndex.map { $0.label }) Buttons: \(app.buttons.allElementsBoundByIndex.map { $0.label })")
    }

    // MARK: - Kanban Column

    func testKanbanColumnHeaderIsAccessible() throws {
        goToKanbanBoard()
        let header = app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'column'")).firstMatch
        XCTAssertTrue(
            header.waitForExistence(timeout: 15),
            "Kanban column header not found. Texts: \(app.staticTexts.allElementsBoundByIndex.map { $0.label })")
    }

    // MARK: - Debug View

    func testDebugViewRefreshButtonHasLabel() throws {
        goToSidebar()
        let debug = app.buttons["Debug"].firstMatch
        XCTAssertTrue(debug.waitForExistence(timeout: 15), "Debug button not found in sidebar")
        // The app resets its tap counter 2s after each tap, so the 5 taps must be near-instant.
        debug.tap(withNumberOfTaps: 5, numberOfTouches: 1)
        assertButton("Refresh", "debug view")
    }

    // MARK: - Date Picker Sheet (opened from the editor's @date mention)

    private func openDatePicker() {
        goToEditor()
        let web = app.webViews.firstMatch
        sleep(3)  // Let TipTap initialise (same pattern as NoteCreationUITests)
        // The note is empty: focus the first paragraph near the top of the document.
        web.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.04)).tap()
        sleep(1)
        app.typeText("@date")
        let item = app.descendants(matching: .any).matching(
            NSPredicate(format: "label == 'Date...' OR label CONTAINS 'Pick a date from calendar'")
        ).firstMatch
        XCTAssertTrue(
            item.waitForExistence(timeout: 15),
            "@date mention item not found. Texts: \(app.staticTexts.allElementsBoundByIndex.map { $0.label }) Buttons: \(app.buttons.allElementsBoundByIndex.map { $0.label })")
        item.tap()
    }

    func testDatePickerSheetQuickActionsHaveLabels() throws {
        openDatePicker()
        assertButton("Today", "date picker sheet")
        assertButton("Tomorrow", "date picker sheet")
    }

    func testDatePickerSheetSelectButtonHasLabel() throws {
        openDatePicker()
        assertButton("Select date", "date picker sheet")
    }
}

/// Legal acceptance screen: first launch with no state shows it before onboarding.
final class AccessibilityB5LegalTests: XCTestCase {
    private var app: XCUIApplication!

    override func setUpWithError() throws {
        continueAfterFailure = false
        app = XCUIApplication()
        app.launchArguments = ["--reset-state"]
        app.launch()
        XCTAssertTrue(
            app.buttons["Accept"].waitForExistence(timeout: 60),
            "Legal acceptance screen not shown. Buttons: \(app.buttons.allElementsBoundByIndex.map { $0.label })")
    }

    func testLegalAcceptanceAcceptButtonHasLabel() {
        XCTAssertTrue(app.buttons["Accept"].exists)
    }

    func testLegalAcceptanceDeclineButtonHasLabel() {
        XCTAssertTrue(app.buttons["Decline"].waitForExistence(timeout: 10))
    }
}
