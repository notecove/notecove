import XCTest

/// Comment panel labels. Fixture: `--create-test-data` seeds one comment thread on
/// "Alpha Test Task 1" (see `TestDataSetup`).
final class AccessibilityB4CommentsTests: AccessibilityFixtureTestCase {

    private func openSeededCommentPanel() {
        goToProjectTaskList()
        let task = app.staticTexts.matching(
            NSPredicate(format: "label MATCHES %@", "^Alpha Test Task 1([^0-9].*)?$")
        ).firstMatch
        // The task list is lazy; Task 1 may be below the fold.
        var swipes = 0
        while !(task.exists && task.isHittable) && swipes < 8 {
            app.swipeUp()
            swipes += 1
        }
        XCTAssertTrue(task.exists, "Alpha Test Task 1 not found. Texts: \(app.staticTexts.allElementsBoundByIndex.map { $0.label })")
        task.tap()
        let more = app.buttons["More"]
        XCTAssertTrue(more.waitForExistence(timeout: 20), "Task detail More menu not found")
        more.tap()
        let comments = app.buttons["Comments"]
        XCTAssertTrue(comments.waitForExistence(timeout: 10), "Comments menu item not found")
        comments.tap()
        XCTAssertTrue(
            app.staticTexts["Seeded test comment"].firstMatch.waitForExistence(timeout: 20),
            "Seeded comment not shown in the comment panel. Texts: \(app.staticTexts.allElementsBoundByIndex.map { $0.label }) Buttons: \(app.buttons.allElementsBoundByIndex.map { $0.label })")
    }

    func testCommentResolveButtonHasLabel() throws {
        openSeededCommentPanel()
        assertButton("Resolve comment", "comment panel")
    }

    func testCommentDeleteButtonHasLabel() throws {
        openSeededCommentPanel()
        // "Delete comment" lives inside the thread's overflow menu.
        let overflow = app.buttons.matching(identifier: "Comment options").allElementsBoundByIndex.last ?? app.buttons["Comment options"]
        XCTAssertTrue(overflow.waitForExistence(timeout: 10), "Comment options menu not found. Buttons: \(app.buttons.allElementsBoundByIndex.map { $0.label })")
        overflow.tap()
        let delete = app.buttons.matching(
            NSPredicate(format: "label CONTAINS[c] 'delete'")
        ).firstMatch
        XCTAssertTrue(
            delete.waitForExistence(timeout: 10),
            "Delete item not found in comment overflow menu. Buttons: \(app.buttons.allElementsBoundByIndex.map { $0.label })")
        XCTAssertEqual(delete.label, "Delete comment", "Delete menu item has the wrong accessibility label")
    }
}
