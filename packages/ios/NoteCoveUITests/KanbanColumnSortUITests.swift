import XCTest

/// Column sort editing on a board (GH #54). Fixture: `--create-test-data` ("Test Project Alpha"
/// with the state-based "Alpha Board" and its "To Do" column).
final class KanbanColumnSortUITests: AccessibilityFixtureTestCase {

    private func pick(_ picker: XCUIElement, option: String) {
        XCTAssertTrue(picker.waitForExistence(timeout: 15), "Picker not found. Buttons: \(app.buttons.allElementsBoundByIndex.map { $0.label })")
        picker.tap()
        let item = app.buttons[option].firstMatch
        XCTAssertTrue(item.waitForExistence(timeout: 10), "Option \"\(option)\" not found. Buttons: \(app.buttons.allElementsBoundByIndex.map { $0.label })")
        item.tap()
    }

    private func openColumnEditor() {
        goToKanbanBoard()
        app.buttons["Board Settings"].tap()
        let column = app.buttons["Column: To Do"].firstMatch
        XCTAssertTrue(column.waitForExistence(timeout: 15), "Column row not found. Buttons: \(app.buttons.allElementsBoundByIndex.map { $0.label })")
        column.tap()
        XCTAssertTrue(app.navigationBars["Edit Column"].waitForExistence(timeout: 15), "Column editor did not open. NavBars: \(app.navigationBars.allElementsBoundByIndex.map { $0.identifier }) Buttons: \(app.buttons.allElementsBoundByIndex.map { $0.label })")
    }

    private func headerWithSummary() -> XCUIElement {
        app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Sorted by'")).firstMatch
    }

    func testSortingAColumnShowsSummaryAndCanBeCleared() throws {
        openColumnEditor()

        // Sort by priority; the direction is worded for the key
        pick(app.buttons["column-sort-key-0"].firstMatch, option: "Priority")
        XCTAssertTrue(app.buttons["column-sort-direction-0"].firstMatch.waitForExistence(timeout: 10))
        // Second key appears and excludes the first
        XCTAssertTrue(app.buttons["column-sort-key-1"].firstMatch.waitForExistence(timeout: 10))

        // Save from the board editor
        app.navigationBars.buttons.element(boundBy: 0).tap()
        app.buttons["Save board"].tap()

        // The header is one combined accessibility element, so the summary lives in its label
        let summary = headerWithSummary()
        XCTAssertTrue(summary.waitForExistence(timeout: 30), "Sort summary not shown in the column header. NavBars: \(app.navigationBars.allElementsBoundByIndex.map { $0.identifier }) Labels: \(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'column'")).allElementsBoundByIndex.prefix(5).map { $0.label }) Alerts: \(app.alerts.allElementsBoundByIndex.map { $0.label })")
        XCTAssertTrue(summary.label.contains("Sorted by Priority"), "Unexpected summary: \(summary.label)")

        // Clear it again
        app.buttons["Board Settings"].tap()
        app.buttons["Column: To Do"].firstMatch.tap()
        pick(app.buttons["column-sort-key-0"].firstMatch, option: "No sort")
        app.navigationBars.buttons.element(boundBy: 0).tap()
        app.buttons["Save board"].tap()

        XCTAssertTrue(headerWithSummary().waitForNonExistence(timeout: 30), "Sort summary still shown after clearing")
    }

    /// Two keys, a tag key with a prefix, then removing the second key. Covers the paths where the
    /// rows shrink and the "needs a prefix" hint.
    func testTwoKeysTagPrefixAndRemovingTheSecondKey() throws {
        openColumnEditor()

        pick(app.buttons["column-sort-key-0"].firstMatch, option: "Created")
        pick(app.buttons["column-sort-key-1"].firstMatch, option: "Tag")

        // A tag key without a prefix is flagged and not stored
        let prefix = app.textFields["column-sort-tag-prefix-1"].firstMatch
        XCTAssertTrue(prefix.waitForExistence(timeout: 10), "Tag prefix field not shown")
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'needs a prefix'")).firstMatch.waitForExistence(timeout: 10), "Missing-prefix hint not shown")

        prefix.tap()
        prefix.typeText("#pr-")
        XCTAssertFalse(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'needs a prefix'")).firstMatch.exists, "Hint still shown after typing a prefix")

        // Remove the second key; the rows after it go away without a crash
        pick(app.buttons["column-sort-key-1"].firstMatch, option: "None")
        XCTAssertFalse(app.textFields["column-sort-tag-prefix-1"].exists, "Tag rows still shown after removing the key")
        XCTAssertTrue(app.buttons["column-sort-direction-0"].firstMatch.exists)

        // Save and check the header shows only the first key
        app.navigationBars.buttons.element(boundBy: 0).tap()
        app.buttons["Save board"].tap()
        let summary = headerWithSummary()
        XCTAssertTrue(summary.waitForExistence(timeout: 30), "Sort summary not shown")
        XCTAssertTrue(summary.label.contains("Sorted by Created"), "Unexpected summary: \(summary.label)")
        XCTAssertFalse(summary.label.contains("Tag"), "Removed key still in summary: \(summary.label)")
    }

    func testTwoKeysShowBothInSummary() throws {
        openColumnEditor()

        pick(app.buttons["column-sort-key-0"].firstMatch, option: "Priority")
        pick(app.buttons["column-sort-key-1"].firstMatch, option: "Created")

        app.navigationBars.buttons.element(boundBy: 0).tap()
        app.buttons["Save board"].tap()
        let summary = headerWithSummary()
        XCTAssertTrue(summary.waitForExistence(timeout: 30), "Sort summary not shown")
        XCTAssertTrue(summary.label.contains("Priority") && summary.label.contains("then") && summary.label.contains("Created"), "Unexpected summary: \(summary.label)")
    }

    /// GH #74: state is a sortable key alongside priority/created/modified/type/tag.
    func testStateSortOptionIsSelectableAndShowsInSummary() throws {
        openColumnEditor()

        pick(app.buttons["column-sort-key-0"].firstMatch, option: "State")
        XCTAssertTrue(app.buttons["column-sort-direction-0"].firstMatch.waitForExistence(timeout: 10))

        app.navigationBars.buttons.element(boundBy: 0).tap()
        app.buttons["Save board"].tap()
        let summary = headerWithSummary()
        XCTAssertTrue(summary.waitForExistence(timeout: 30), "Sort summary not shown")
        XCTAssertTrue(summary.label.contains("Sorted by State"), "Unexpected summary: \(summary.label)")
    }
}
