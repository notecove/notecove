import XCTest

/// GH #55: an open task detail screen follows title/priority/type changes made outside it (an
/// agent, the CLI, or sync from another device), the same way GH #52 already did for state.
///
/// Each test launches the app with a `--test-simulate-remote-*-change` flag, which updates the
/// task directly in the database a few seconds after the screen appears and posts `.tasksDidChange`.

final class TaskTitleLiveUpdateUITests: AccessibilityFixtureTestCase {

    override var extraLaunchArguments: [String] { ["--test-simulate-remote-title-change"] }

    func testOpenTaskDetailFollowsTitleChangedElsewhere() throws {
        goToTaskDetail()

        let display = app.staticTexts.matching(identifier: "TaskTitleDisplay").firstMatch
        XCTAssertTrue(display.waitForExistence(timeout: 10), "TaskTitleDisplay not found on task detail")
        let initialTitle = display.label

        let changed = NSPredicate(format: "label != %@", initialTitle)
        let result = XCTWaiter().wait(
            for: [XCTNSPredicateExpectation(predicate: changed, object: display)], timeout: 30)
        XCTAssertEqual(
            result, .completed,
            "Title still shows '\(initialTitle)' after the title changed in storage")
    }
}

final class TaskPriorityLiveUpdateUITests: AccessibilityFixtureTestCase {

    override var extraLaunchArguments: [String] { ["--test-simulate-remote-priority-change"] }

    func testOpenTaskDetailFollowsPriorityChangedElsewhere() throws {
        goToTaskDetail()

        let picker = app.buttons.matching(identifier: "PriorityPicker").firstMatch
        XCTAssertTrue(picker.waitForExistence(timeout: 10), "PriorityPicker not found on task detail")
        let initialPriority = picker.label

        let changed = NSPredicate(format: "label != %@", initialPriority)
        let result = XCTWaiter().wait(
            for: [XCTNSPredicateExpectation(predicate: changed, object: picker)], timeout: 30)
        XCTAssertEqual(
            result, .completed,
            "Priority picker still shows '\(initialPriority)' after the priority changed in storage")
    }
}

final class TaskTypeIdsLiveUpdateUITests: AccessibilityFixtureTestCase {

    override var extraLaunchArguments: [String] { ["--test-simulate-remote-typeids-change"] }

    func testOpenTaskDetailFollowsTypeIdsChangedElsewhere() throws {
        goToTaskDetail()

        let picker = app.buttons.matching(identifier: "TypePicker").firstMatch
        guard picker.waitForExistence(timeout: 10) else {
            throw XCTSkip("No TypePicker — project has no types configured")
        }
        let initialTypes = picker.label

        let changed = NSPredicate(format: "label != %@", initialTypes)
        let result = XCTWaiter().wait(
            for: [XCTNSPredicateExpectation(predicate: changed, object: picker)], timeout: 30)
        XCTAssertEqual(
            result, .completed,
            "Type picker still shows '\(initialTypes)' after the types changed in storage")
    }
}

/// Anti-clobber: a remote title change landing while the user is mid-edit must not overwrite
/// what they're typing.
final class TaskTitleEditingAntiClobberUITests: AccessibilityFixtureTestCase {

    override var extraLaunchArguments: [String] { ["--test-simulate-remote-title-change"] }

    func testEditingTitleIsNotClobberedByRemoteChange() throws {
        goToTaskDetail()

        let editButton = app.buttons["Edit"]
        XCTAssertTrue(editButton.waitForExistence(timeout: 10), "Edit button not found")
        editButton.tap()

        let field = app.textFields.matching(identifier: "TaskTitleField").firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 10), "TaskTitleField not found after entering edit mode")
        field.tap()
        field.typeText(" (user is typing)")

        // The simulated remote change lands ~4s after the screen appeared; wait past that and
        // confirm the in-progress edit is still what's shown, not the remote value.
        let stillEditing = NSPredicate { _, _ in
            guard let value = field.value as? String else { return false }
            return value.contains("(user is typing)")
        }
        let result = XCTWaiter().wait(
            for: [XCTNSPredicateExpectation(predicate: stillEditing, object: nil)], timeout: 2)
        XCTAssertEqual(result, .completed, "Title field lost the in-progress edit immediately after typing")

        sleep(6)
        let valueAfterWait = field.value as? String ?? ""
        XCTAssertTrue(
            valueAfterWait.contains("(user is typing)"),
            "Title field was clobbered by the remote change while editing; now shows '\(valueAfterWait)'")
        XCTAssertFalse(
            valueAfterWait.contains("Remotely changed title"),
            "Title field picked up the remote value while still being edited")
    }
}
