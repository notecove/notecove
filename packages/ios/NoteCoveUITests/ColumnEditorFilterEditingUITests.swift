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

    /// Several sections in the column editor's Form sit below others, so an element may not be
    /// in the accessibility hierarchy yet (SwiftUI Forms render lazily). Swipe up until it is.
    private func scrollTo(_ element: XCUIElement) -> XCUIElement {
        var swipes = 0
        while !(element.exists && element.isHittable) && swipes < 8 {
            app.swipeUp()
            swipes += 1
        }
        return element
    }

    @discardableResult
    private func tagRow(named name: String) -> XCUIElement {
        scrollTo(app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", name)).firstMatch)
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

    private func depthToggle(_ identifier: String) -> XCUIElement {
        scrollTo(app.switches[identifier])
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

    // MARK: - Relative date filter set/clear persist (GH #133)

    func testRelativeDaysFilterSetAndClearPersist() throws {
        openCustomColumnEditor()

        let field = scrollTo(app.textFields["relative-date-filter-createdWithinDays"])
        XCTAssertTrue(field.waitForExistence(timeout: 10), "Relative date 'Created within (days)' field not found")
        field.tap()
        field.typeText("7")

        saveBoard()
        reopenColumnEditor()

        let reloadedField = scrollTo(app.textFields["relative-date-filter-createdWithinDays"])
        XCTAssertTrue(reloadedField.waitForExistence(timeout: 10), "Relative date field not found after reload")
        XCTAssertEqual(reloadedField.value as? String, "7", "Relative date filter did not persist across save/reload")

        // Double-tap selects the field's whole content (the standard UIKit text-selection
        // gesture), so one delete removes it regardless of where a single tap would have
        // placed the cursor in a short, trailing-aligned field.
        reloadedField.doubleTap()
        reloadedField.typeText(XCUIKeyboardKey.delete.rawValue)
        // An empty UITextField reports its placeholder text as its accessibility value. Checking
        // it here (rather than jumping straight to saveBoard()) also gives SwiftUI's state update
        // time to propagate before navigating away.
        XCTAssertEqual(reloadedField.value as? String, "Any", "Field did not clear before save")
        // Dismiss the keyboard first: with it still up, saveBoard()'s first tap (the back button)
        // only resigns the field's focus instead of navigating.
        app.staticTexts["Date Range"].tap()

        saveBoard()
        reopenColumnEditor()

        let clearedField = scrollTo(app.textFields["relative-date-filter-createdWithinDays"])
        XCTAssertTrue(clearedField.waitForExistence(timeout: 10), "Relative date field not found after clear")
        // An empty UITextField reports its placeholder text as its accessibility value.
        XCTAssertEqual(clearedField.value as? String, "Any", "Relative date filter did not clear")
    }

    // MARK: - End-to-end full-filter round-trip (Step 7)

    /// For sections (state/type/priority/blocker) that have no fixed `accessibilityIdentifier`.
    private func switchElement(matching predicate: NSPredicate) -> XCUIElement {
        scrollTo(app.switches.matching(predicate).firstMatch)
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

    // MARK: - Filter actually changes kanban column membership (code review finding #3)

    /// `KanbanColumnView` combines its header into one accessibility element labelled
    /// "{name} column, {N} tasks" (see `KanbanColumnView.swift`) — reading it is the only way to
    /// observe actual column membership from a UI test, as opposed to the column editor's own
    /// (separately verified) form state.
    private func filteredColumnLabel() -> XCUIElement {
        scrollTo(app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'Filtered column,'")).firstMatch)
    }

    /// The persistence tests above only check that the column editor's own form state round-trips.
    /// This confirms a saved filter changes which tasks the *board* actually shows in the column —
    /// the actual point of the feature, and the gap code review finding #3 identified. None of the
    /// 15 "Alpha Test Task" fixture tasks carry the "alpha-tag" hashtag, so requiring it (Include)
    /// must drop them all, and excluding it (Exclude) must bring them all back.
    func testTagFilterChangesColumnMembership() throws {
        openCustomColumnEditor()

        // No filter yet: every fixture task falls into the one "Filtered" column.
        saveBoard()
        let unfiltered = filteredColumnLabel()
        XCTAssertTrue(unfiltered.waitForExistence(timeout: 10), "Filtered column header not found")
        XCTAssertTrue(unfiltered.label.contains("15 task"), "Expected all 15 fixture tasks with no filter set. Label: \(unfiltered.label)")

        // Require "alpha-tag" (Include): none of the fixture tasks carry it, so they must all
        // drop out of the column.
        reopenColumnEditor()
        let tagRowInclude = tagRow(named: "alpha-tag")
        XCTAssertTrue(tagRowInclude.waitForExistence(timeout: 15), "Seeded tag row not found in column editor")
        tagRowInclude.tap()
        XCTAssertEqual(tagRowInclude.value as? String, "Include")
        saveBoard()

        let excluded = filteredColumnLabel()
        XCTAssertTrue(excluded.waitForExistence(timeout: 10), "Filtered column header not found after requiring alpha-tag")
        XCTAssertTrue(excluded.label.contains("0 task"), "Tag filter did not exclude the untagged fixture tasks. Label: \(excluded.label)")

        // Switch to excluding "alpha-tag" instead: since none of the tasks carry it, they must
        // all come back — confirms the column is reacting to the filter, not some unrelated
        // side effect of saving.
        reopenColumnEditor()
        let tagRowExclude = tagRow(named: "alpha-tag")
        XCTAssertTrue(tagRowExclude.waitForExistence(timeout: 15), "Seeded tag row not found after reload")
        tagRowExclude.tap()
        XCTAssertEqual(tagRowExclude.value as? String, "Exclude")
        saveBoard()

        let included = filteredColumnLabel()
        XCTAssertTrue(included.waitForExistence(timeout: 10), "Filtered column header not found after excluding alpha-tag")
        XCTAssertTrue(included.label.contains("15 task"), "Tag filter did not re-include the fixture tasks when switched to Exclude. Label: \(included.label)")
    }
}
