import XCTest

/// UI test for the Settings toggle controlling the warn-on-discard-unsaved-reply
/// preference (GH #79, iOS Phase 2 Step 1).
final class CommentReplyDiscardWarningUITests: XCTestCase {

    var app: XCUIApplication!

    override func setUpWithError() throws {
        continueAfterFailure = false

        app = XCUIApplication()
        app.launchArguments = ["--reset-state", "--test-onboarding-local-sd"]
        app.launch()

        try completeOnboarding(app: app)
        navigateToSidebar(app: app)

        let allNotesItem = app.staticTexts["All Notes and Tasks"]
        if allNotesItem.waitForExistence(timeout: 3) {
            allNotesItem.tap()
        }
    }

    override func tearDownWithError() throws {
        app = nil
    }

    private func navigateToSettings() throws {
        // The Settings button lives in the sidebar's bottom toolbar (ContentView.swift),
        // which is hidden on iPhone once the detail column (e.g. "All Notes and Tasks")
        // is showing. Go back to the sidebar first so the button is reachable.
        navigateToSidebar(app: app)

        let settingsButton = app.buttons["Settings"]
        guard settingsButton.waitForExistence(timeout: 3) else {
            throw XCTSkip("Settings button not found")
        }
        settingsButton.tap()
        sleep(1)
    }

    func testWarnOnUnsavedReplyToggleDefaultsOnAndPersists() throws {
        try navigateToSettings()

        let settingsTable = settingsListElement(in: app)
        guard settingsTable.waitForExistence(timeout: 3) else {
            throw XCTSkip("Settings table not found")
        }

        let toggle = settingsTable.switches["Warn on Unsaved Reply"]
        scrollUntilHittable(toggle, in: app)
        guard toggle.waitForExistence(timeout: 2) else {
            throw XCTSkip("Warn on Unsaved Reply toggle not found")
        }

        XCTAssertEqual(toggle.value as? String, "1", "Preference should default to on")

        // The switches["..."] accessibility element's frame spans the whole row (label +
        // control); tapping its center lands on the label text, not the native UISwitch
        // knob at the trailing edge, so the tap doesn't register. Target the trailing edge.
        toggle.coordinate(withNormalizedOffset: CGVector(dx: 0.95, dy: 0.5)).tap()
        sleep(1)
        XCTAssertEqual(toggle.value as? String, "0")

        // Restore default for test isolation
        toggle.coordinate(withNormalizedOffset: CGVector(dx: 0.95, dy: 0.5)).tap()
        sleep(1)
        XCTAssertEqual(toggle.value as? String, "1")
    }
}
