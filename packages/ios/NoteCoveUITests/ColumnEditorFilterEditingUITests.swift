import XCTest

/// Custom board column filter editing for tags/depths/subtree/dates (GH #50). Fixture: a second,
/// "custom" board ("Custom Board" / "Filtered" column) alongside the state-based "Alpha Board",
/// added specifically so the custom-filter editor (hidden for state-based boards) is reachable.
final class ColumnEditorFilterEditingUITests: AccessibilityFixtureTestCase {

    private func openCustomColumnEditor() {
        goToKanbanBoard()
        let boardPicker = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Alpha Board'")).firstMatch
        XCTAssertTrue(boardPicker.waitForExistence(timeout: 15), "Board picker not found. Buttons: \(app.buttons.allElementsBoundByIndex.map { $0.label })")
        boardPicker.tap()
        let customOption = app.buttons["Custom Board"].firstMatch
        XCTAssertTrue(customOption.waitForExistence(timeout: 10), "Custom Board option not found. Buttons: \(app.buttons.allElementsBoundByIndex.map { $0.label })")
        customOption.tap()

        reopenColumnEditor()
    }

    /// After `saveBoard()` we're already back on the board view (not the sidebar), so reopening the
    /// editor just needs "Board Settings" → the column row, not a full re-navigation from scratch.
    private func reopenColumnEditor() {
        app.buttons["Board Settings"].tap()
        let column = app.buttons["Column: Filtered"].firstMatch
        XCTAssertTrue(column.waitForExistence(timeout: 15), "Column row not found. Buttons: \(app.buttons.allElementsBoundByIndex.map { $0.label })")
        column.tap()
        XCTAssertTrue(app.navigationBars["Edit Column"].waitForExistence(timeout: 15), "Column editor did not open. NavBars: \(app.navigationBars.allElementsBoundByIndex.map { $0.identifier })")
    }

    /// The Tags section sits below several other sections in the column editor's Form, so the row
    /// may not exist in the accessibility hierarchy yet (SwiftUI Forms render lazily).
    @discardableResult
    private func tagRow(named name: String) -> XCUIElement {
        let row = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", name)).firstMatch
        var swipes = 0
        while !row.waitForExistence(timeout: 2) && swipes < 8 {
            app.swipeUp()
            swipes += 1
        }
        return row
    }

    private func saveBoard() {
        app.navigationBars.buttons.element(boundBy: 0).tap()
        app.buttons["Save board"].tap()
    }

    // MARK: - Tag include/exclude/neutral cycling (Step 2)

    func testTagChipCyclesIncludeExcludeNeutralAndPersists() throws {
        openCustomColumnEditor()

        let row = tagRow(named: "alpha-tag")
        XCTAssertTrue(row.waitForExistence(timeout: 15), "Seeded tag row not found in column editor. Buttons: \(app.buttons.allElementsBoundByIndex.map { $0.label })")

        // neutral -> include
        row.tap()
        XCTAssertTrue(row.waitForExistence(timeout: 5), "Tag row disappeared after tap. NavBars: \(app.navigationBars.allElementsBoundByIndex.map { $0.identifier }) Buttons: \(app.buttons.allElementsBoundByIndex.map { $0.label }) Texts: \(app.staticTexts.allElementsBoundByIndex.map { $0.label })")
        XCTAssertEqual(row.value as? String, "Include", "Tag should be in Include state after first tap")

        // include -> exclude
        row.tap()
        XCTAssertTrue(row.waitForExistence(timeout: 5), "Tag row disappeared after tap")
        XCTAssertEqual(row.value as? String, "Exclude", "Tag should be in Exclude state after second tap")

        // exclude -> neutral
        row.tap()
        XCTAssertTrue(row.waitForExistence(timeout: 5), "Tag row disappeared after tap")
        XCTAssertEqual(row.value as? String, "Not filtered", "Tag should be back to neutral after third tap")

        // Cycle to Include and persist across save/reload
        row.tap()
        XCTAssertTrue(row.waitForExistence(timeout: 5), "Tag row disappeared after tap")
        XCTAssertEqual(row.value as? String, "Include")
        saveBoard()

        reopenColumnEditor()
        let reloadedRow = tagRow(named: "alpha-tag")
        XCTAssertTrue(reloadedRow.waitForExistence(timeout: 15), "Tag row not found after reload")
        XCTAssertEqual(reloadedRow.value as? String, "Include", "Tag selection did not persist across save/reload")
    }

    // MARK: - Depth filter toggling (Step 3)

    /// A labelled Toggle's element centre is its label; the switch is at the trailing edge
    private func flip(_ toggle: XCUIElement) {
        toggle.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.5)).tap()
    }

    /// Turn a switch on and check that it took; a single tap occasionally does not register in a long run
    private func turnOn(_ toggle: XCUIElement, file: StaticString = #filePath, line: UInt = #line) {
        for _ in 0..<3 where (toggle.value as? String) != "1" {
            flip(toggle)
            usleep(500_000)
        }
        XCTAssertEqual(toggle.value as? String, "1", "switch did not turn on", file: file, line: line)
    }

    /// The Depth Filter section sits below several others, so switches may not be in the
    /// accessibility hierarchy yet (SwiftUI Forms render lazily).
    private func depthToggle(_ identifier: String) -> XCUIElement {
        let toggle = app.switches[identifier]
        var swipes = 0
        while !(toggle.exists && toggle.isHittable) && swipes < 8 {
            app.swipeUp()
            swipes += 1
        }
        return toggle
    }

    func testDepthFilterTogglesPersist() throws {
        openCustomColumnEditor()

        let rootToggle = depthToggle("depth-filter-root")
        XCTAssertTrue(rootToggle.waitForExistence(timeout: 10), "Depth filter 'root' toggle not found")
        turnOn(rootToggle)

        let leafToggle = depthToggle("depth-filter-leaf")
        XCTAssertTrue(leafToggle.waitForExistence(timeout: 5), "Depth filter 'leaf' toggle not found")
        turnOn(leafToggle)

        saveBoard()
        reopenColumnEditor()

        let reloadedRoot = depthToggle("depth-filter-root")
        XCTAssertTrue(reloadedRoot.waitForExistence(timeout: 10), "Depth filter 'root' toggle not found after reload")
        XCTAssertEqual(reloadedRoot.value as? String, "1", "'root' depth filter did not persist across save/reload")

        let reloadedLeaf = depthToggle("depth-filter-leaf")
        XCTAssertTrue(reloadedLeaf.waitForExistence(timeout: 5), "Depth filter 'leaf' toggle not found after reload")
        XCTAssertEqual(reloadedLeaf.value as? String, "1", "'leaf' depth filter did not persist across save/reload")
    }

    // MARK: - Subtree picker selection (Step 4)

    /// The Subtree section sits below several others, so the button may not be in the
    /// accessibility hierarchy yet (SwiftUI Forms render lazily).
    private func scrollTo(_ element: XCUIElement) -> XCUIElement {
        var swipes = 0
        while !(element.exists && element.isHittable) && swipes < 8 {
            app.swipeUp()
            swipes += 1
        }
        return element
    }

    func testSubtreePickerSelectionPersists() throws {
        openCustomColumnEditor()

        let selectButton = scrollTo(app.buttons["subtree-filter-select"])
        XCTAssertTrue(selectButton.waitForExistence(timeout: 10), "Subtree 'Select Task' button not found")
        selectButton.tap()

        let taskRow = app.staticTexts["Alpha Test Task 1"].firstMatch
        XCTAssertTrue(taskRow.waitForExistence(timeout: 10), "Seeded task 'Alpha Test Task 1' not found in subtree picker")
        taskRow.tap()

        let reselectedButton = scrollTo(app.buttons["subtree-filter-select"])
        XCTAssertTrue(reselectedButton.waitForExistence(timeout: 10), "Subtree button not found after selection")
        XCTAssertTrue(reselectedButton.label.contains("Alpha Test Task 1"), "Subtree button does not show selected task. Label: \(reselectedButton.label)")

        saveBoard()
        reopenColumnEditor()

        let reloadedButton = scrollTo(app.buttons["subtree-filter-select"])
        XCTAssertTrue(reloadedButton.waitForExistence(timeout: 10), "Subtree button not found after reload")
        XCTAssertTrue(reloadedButton.label.contains("Alpha Test Task 1"), "Subtree selection did not persist across save/reload. Label: \(reloadedButton.label)")
    }

    // MARK: - Date range filter set/clear (Step 5)

    func testDateRangeFilterSetAndClearPersist() throws {
        openCustomColumnEditor()

        let selectButton = scrollTo(app.buttons["date-filter-createdAfter"])
        XCTAssertTrue(selectButton.waitForExistence(timeout: 10), "Date filter 'Created from' button not found")
        selectButton.tap()

        let todayButton = app.buttons["Today"].firstMatch
        XCTAssertTrue(todayButton.waitForExistence(timeout: 10), "DatePickerSheet 'Today' button not found")
        todayButton.tap()

        let selectConfirm = app.buttons["Select date"].firstMatch
        XCTAssertTrue(selectConfirm.waitForExistence(timeout: 5), "DatePickerSheet 'Select' button not found")
        selectConfirm.tap()

        let reselectedButton = scrollTo(app.buttons["date-filter-createdAfter"])
        XCTAssertTrue(reselectedButton.waitForExistence(timeout: 10), "Date filter button not found after selection")
        XCTAssertFalse(reselectedButton.label.contains("any date"), "Date filter button should show a date after selection. Label: \(reselectedButton.label)")

        saveBoard()
        reopenColumnEditor()

        let reloadedButton = scrollTo(app.buttons["date-filter-createdAfter"])
        XCTAssertTrue(reloadedButton.waitForExistence(timeout: 10), "Date filter button not found after reload")
        XCTAssertFalse(reloadedButton.label.contains("any date"), "Date filter selection did not persist across save/reload. Label: \(reloadedButton.label)")

        let clearButton = app.buttons["date-filter-createdAfter-clear"].firstMatch
        XCTAssertTrue(clearButton.waitForExistence(timeout: 10), "Date filter clear button not found")
        clearButton.tap()

        let clearedButton = scrollTo(app.buttons["date-filter-createdAfter"])
        XCTAssertTrue(clearedButton.waitForExistence(timeout: 5), "Date filter button not found after clear")
        XCTAssertTrue(clearedButton.label.contains("any date"), "Date filter did not clear. Label: \(clearedButton.label)")
    }
}
