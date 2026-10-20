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

    // MARK: - End-to-end full-filter round-trip (Step 7)

    /// Lazy-scroll finder for a switch located by a predicate, mirroring `depthToggle` for
    /// sections (state/type/priority/blocker) that have no fixed `accessibilityIdentifier`.
    private func switchElement(matching predicate: NSPredicate) -> XCUIElement {
        let toggle = app.switches.matching(predicate).firstMatch
        var swipes = 0
        while !(toggle.exists && toggle.isHittable) && swipes < 8 {
            app.swipeUp()
            swipes += 1
        }
        return toggle
    }

    /// Loads a filter with every criterion populated at once (states, types, priorities,
    /// blockers, terminal, tags, depths, subtree, dates), confirms the full custom-filter form
    /// renders (no desktop-only banner — that code no longer exists after step 6), edits one
    /// value per section, saves, and reloads to confirm the whole filter round-trips correctly.
    func testFullFilterRoundTripAllCriteria() throws {
        openCustomColumnEditor()

        // Interact with each section top-to-bottom, matching customFilterSection's layout order,
        // since the Form renders lazily and these helpers only scroll downward. Finding the first
        // (State Filter) toggle below also confirms the full custom-filter form rendered, not a
        // locked "desktop-only" banner (that code no longer exists after step 6).
        let stateToggle = switchElement(matching: NSPredicate(format: "label CONTAINS %@", "To Do"))
        XCTAssertTrue(stateToggle.waitForExistence(timeout: 10), "State filter toggle 'To Do' not found")
        turnOn(stateToggle)

        let typeToggle = switchElement(matching: NSPredicate(format: "label CONTAINS %@", "Alpha Bug"))
        XCTAssertTrue(typeToggle.waitForExistence(timeout: 5), "Type filter toggle 'Alpha Bug' not found")
        turnOn(typeToggle)

        let priorityToggle = switchElement(matching: NSPredicate(format: "label == %@", "High"))
        XCTAssertTrue(priorityToggle.waitForExistence(timeout: 5), "Priority filter toggle 'High' not found")
        turnOn(priorityToggle)

        let blockerToggle = switchElement(matching: NSPredicate(format: "label == %@", "No blockers"))
        XCTAssertTrue(blockerToggle.waitForExistence(timeout: 5), "Blocker filter toggle 'No blockers' not found")
        turnOn(blockerToggle)

        let tagRowElement = tagRow(named: "alpha-tag")
        XCTAssertTrue(tagRowElement.waitForExistence(timeout: 5), "Seeded tag row not found")
        tagRowElement.tap()
        XCTAssertEqual(tagRowElement.value as? String, "Include", "Tag should be in Include state after tap")

        let leafToggle = depthToggle("depth-filter-leaf")
        XCTAssertTrue(leafToggle.waitForExistence(timeout: 5), "Depth filter 'leaf' toggle not found")
        turnOn(leafToggle)

        let subtreeSelect = scrollTo(app.buttons["subtree-filter-select"])
        subtreeSelect.tap()
        let taskRow = app.staticTexts["Alpha Test Task 2"].firstMatch
        XCTAssertTrue(taskRow.waitForExistence(timeout: 10), "Seeded task 'Alpha Test Task 2' not found in subtree picker")
        taskRow.tap()
        let subtreeButton = scrollTo(app.buttons["subtree-filter-select"])
        XCTAssertTrue(subtreeButton.label.contains("Alpha Test Task 2"), "Subtree button does not show selected task. Label: \(subtreeButton.label)")

        let dateButton = scrollTo(app.buttons["date-filter-createdAfter"])
        dateButton.tap()
        let todayButton = app.buttons["Today"].firstMatch
        XCTAssertTrue(todayButton.waitForExistence(timeout: 10), "DatePickerSheet 'Today' button not found")
        todayButton.tap()
        let selectConfirm = app.buttons["Select date"].firstMatch
        XCTAssertTrue(selectConfirm.waitForExistence(timeout: 5), "DatePickerSheet 'Select' button not found")
        selectConfirm.tap()

        let terminalPicker = scrollTo(app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "Terminal State")).firstMatch)
        XCTAssertTrue(terminalPicker.waitForExistence(timeout: 10), "Completion State picker not found")
        terminalPicker.tap()
        let terminalOption = app.buttons["Terminal"].firstMatch
        XCTAssertTrue(terminalOption.waitForExistence(timeout: 10), "Completion State 'Terminal' option not found")
        terminalOption.tap()

        saveBoard()
        reopenColumnEditor()

        let reloadedState = switchElement(matching: NSPredicate(format: "label CONTAINS %@", "To Do"))
        XCTAssertTrue(reloadedState.waitForExistence(timeout: 10), "State filter toggle not found after reload")
        XCTAssertEqual(reloadedState.value as? String, "1", "State filter did not persist across save/reload")

        let reloadedType = switchElement(matching: NSPredicate(format: "label CONTAINS %@", "Alpha Bug"))
        XCTAssertTrue(reloadedType.waitForExistence(timeout: 5), "Type filter toggle not found after reload")
        XCTAssertEqual(reloadedType.value as? String, "1", "Type filter did not persist across save/reload")

        let reloadedPriority = switchElement(matching: NSPredicate(format: "label == %@", "High"))
        XCTAssertTrue(reloadedPriority.waitForExistence(timeout: 5), "Priority filter toggle not found after reload")
        XCTAssertEqual(reloadedPriority.value as? String, "1", "Priority filter did not persist across save/reload")

        let reloadedBlocker = switchElement(matching: NSPredicate(format: "label == %@", "No blockers"))
        XCTAssertTrue(reloadedBlocker.waitForExistence(timeout: 5), "Blocker filter toggle not found after reload")
        XCTAssertEqual(reloadedBlocker.value as? String, "1", "Blocker filter did not persist across save/reload")

        let reloadedTagRow = tagRow(named: "alpha-tag")
        XCTAssertTrue(reloadedTagRow.waitForExistence(timeout: 5), "Tag row not found after reload")
        XCTAssertEqual(reloadedTagRow.value as? String, "Include", "Tag selection did not persist across save/reload")

        let reloadedLeaf = depthToggle("depth-filter-leaf")
        XCTAssertTrue(reloadedLeaf.waitForExistence(timeout: 5), "Depth filter toggle not found after reload")
        XCTAssertEqual(reloadedLeaf.value as? String, "1", "Depth filter did not persist across save/reload")

        let reloadedSubtree = scrollTo(app.buttons["subtree-filter-select"])
        XCTAssertTrue(reloadedSubtree.label.contains("Alpha Test Task 2"), "Subtree selection did not persist across save/reload. Label: \(reloadedSubtree.label)")

        let reloadedDate = scrollTo(app.buttons["date-filter-createdAfter"])
        XCTAssertFalse(reloadedDate.label.contains("any date"), "Date filter selection did not persist across save/reload. Label: \(reloadedDate.label)")

        let reloadedTerminalPicker = scrollTo(app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "Terminal State")).firstMatch)
        XCTAssertTrue(reloadedTerminalPicker.label.contains("Terminal"), "Completion State selection did not persist across save/reload. Label: \(reloadedTerminalPicker.label)")
    }
}
