import XCTest

/// GH #52: an open task detail screen follows a state change made outside it (an agent, the CLI,
/// or sync from another device), so the state stripe and picker stay current.
///
/// The app is launched with `--test-simulate-remote-state-change`, which updates the task's state in
/// the database a few seconds after the screen appears and posts `.tasksDidChange`.
final class TaskStateLiveUpdateUITests: AccessibilityFixtureTestCase {

    override var extraLaunchArguments: [String] { ["--test-simulate-remote-state-change"] }

    func testOpenTaskDetailFollowsStateChangedElsewhere() throws {
        goToTaskDetail()

        let indicator = app.staticTexts.matching(identifier: "StateIndicator").firstMatch
        XCTAssertTrue(indicator.waitForExistence(timeout: 10), "StateIndicator not found on task detail")
        let initialState = indicator.label

        // No interaction: the only state change is the simulated outside one.
        let changed = NSPredicate(format: "label != %@", initialState)
        let result = XCTWaiter().wait(
            for: [XCTNSPredicateExpectation(predicate: changed, object: indicator)], timeout: 30)
        XCTAssertEqual(
            result, .completed,
            "State indicator still shows '\(initialState)' after the state changed in storage")
    }
}
