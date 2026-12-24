import XCTest

/// Base class for the label/trait accessibility tests (`AccessibilityB*`).
///
/// Launches the app with `--create-test-data` (folders "Work"/"Reports", projects
/// "Test Project Alpha"/"Beta" with tasks, notes) so every screen the tests check can be reached.
/// A screen that cannot be reached is a FAILURE, never an `XCTSkip`: a skipped test checks nothing.
class AccessibilityFixtureTestCase: XCTestCase {
    var app: XCUIApplication!

    /// Subclasses add launch arguments (for example a `--test-*` hook) here.
    var extraLaunchArguments: [String] { [] }

    override func setUpWithError() throws {
        continueAfterFailure = false
        app = XCUIApplication()
        app.launchArguments = ["--reset-state", "--create-test-data"] + extraLaunchArguments
        app.launch()
        // Test data is created asynchronously after launch.
        let ready = app.navigationBars.firstMatch.waitForExistence(timeout: 60)
        XCTAssertTrue(ready, "App did not reach a navigation screen with test data")
    }

    // MARK: - Navigation

    func goToSidebar() {
        navigateToSidebar(app: app)
        XCTAssertTrue(
            app.buttons["Settings"].waitForExistence(timeout: 30), "Sidebar did not appear")
    }

    /// Sidebar → Projects → Test Project Alpha (task list).
    func goToProjectTaskList() {
        goToSidebar()
        var projects = app.buttons["Projects_All"]
        if !projects.waitForExistence(timeout: 10) {
            projects = app.buttons.matching(NSPredicate(format: "label == 'Projects'")).firstMatch
        }
        XCTAssertTrue(projects.waitForExistence(timeout: 10), "Projects button not found in sidebar")
        projects.tap()
        let alpha = app.buttons.matching(
            NSPredicate(format: "label CONTAINS 'Test Project Alpha'")
        ).firstMatch
        XCTAssertTrue(alpha.waitForExistence(timeout: 30), "Test Project Alpha not found (test data missing?)")
        alpha.tap()
        XCTAssertTrue(app.buttons["New Task"].waitForExistence(timeout: 15), "Project task list did not open")
    }

    /// Project task list → Board view mode.
    func goToKanbanBoard() {
        goToProjectTaskList()
        let boardMode = app.buttons["Board"]
        XCTAssertTrue(boardMode.waitForExistence(timeout: 30), "Board view mode button not found")
        boardMode.tap()
        XCTAssertTrue(app.buttons["Board Settings"].waitForExistence(timeout: 30), "Kanban board did not load. Buttons: \(app.buttons.allElementsBoundByIndex.map { $0.label }) Texts: \(app.staticTexts.allElementsBoundByIndex.map { $0.label })")
    }

    /// Project task list → first task's detail screen.
    func goToTaskDetail() {
        goToProjectTaskList()
        let task = app.staticTexts.matching(
            NSPredicate(format: "label BEGINSWITH 'Alpha Test Task'")
        ).firstMatch
        XCTAssertTrue(task.waitForExistence(timeout: 30), "Test task not found in list")
        task.tap()
    }

    /// Sidebar → All Notes → first note in the editor.
    func goToEditor() {
        goToSidebar()
        let allNotes = app.staticTexts["All Notes and Tasks"]
        XCTAssertTrue(allNotes.waitForExistence(timeout: 10), "All Notes row not found")
        allNotes.tap()
        XCTAssertTrue(app.navigationBars.buttons["New Note"].waitForExistence(timeout: 15), "Note list did not open")
        // Open an existing fixture note (the test data creates notes in "Work").
        let row = app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Test Storage'")).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 30), "No fixture note in the list")
        row.tap()
        let edit = app.buttons["Edit"]
        XCTAssertTrue(edit.waitForExistence(timeout: 60), "Edit button not found (note did not open)")
        edit.tap()
        XCTAssertTrue(app.webViews.firstMatch.waitForExistence(timeout: 60), "Editor did not open. NavBars: \(app.navigationBars.allElementsBoundByIndex.map { $0.identifier }) Buttons: \(app.buttons.allElementsBoundByIndex.map { $0.label }) Texts: \(app.staticTexts.allElementsBoundByIndex.map { $0.label })")
    }

    // MARK: - Assertions

    func assertButton(_ label: String, _ context: String, timeout: TimeInterval = 10, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(
            app.buttons[label].firstMatch.waitForExistence(timeout: timeout),
            "Button \"\(label)\" not found in \(context). Buttons: \(app.buttons.allElementsBoundByIndex.map { $0.label })", file: file, line: line)
    }

    /// Like `assertButton`, but scrolls the screen (up to 5 swipes) to reach buttons in long forms.
    @discardableResult
    func scrollToButton(_ label: String, _ context: String, file: StaticString = #filePath, line: UInt = #line) -> XCUIElement {
        let button = app.buttons[label].firstMatch
        var swipes = 0
        while !button.waitForExistence(timeout: 2) && swipes < 5 {
            app.swipeUp()
            swipes += 1
        }
        XCTAssertTrue(button.exists, "Button \"\(label)\" not found in \(context)", file: file, line: line)
        return button
    }
}
