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
}
