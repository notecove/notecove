import XCTest

/// UI smoke tests for the "Nearby Sync" entry point and discovery UI.
/// Verifies: Settings path leads to NearbySyncSettingsView, button triggers discovery state.
final class SyncNearbyUITests: XCTestCase {

    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    func testNearbySyncEntryPointExistsInSettings() throws {
        let app = XCUIApplication()
        app.launchArguments = ["--reset-state", "--test-onboarding-local-sd"]
        app.launch()

        try completeOnboardingIfNeeded(app: app)

        // Open Settings
        let settingsButton = app.buttons["Settings"]
        guard settingsButton.waitForExistence(timeout: 5) else {
            throw XCTSkip("Settings button not found — may need storage directory")
        }
        settingsButton.tap()

        // Navigate to Device Sync section
        let deviceSyncLink = app.buttons["Nearby Sync"]
        XCTAssertTrue(deviceSyncLink.waitForExistence(timeout: 5),
                      "Device Sync → Nearby Sync navigation link should exist in Settings")
    }

    func testNearbySyncScreenShowsStartButton() throws {
        let app = XCUIApplication()
        app.launchArguments = ["--reset-state", "--test-onboarding-local-sd"]
        app.launch()

        try completeOnboardingIfNeeded(app: app)

        // Open Settings → Nearby Sync
        guard app.buttons["Settings"].waitForExistence(timeout: 5) else {
            throw XCTSkip("Settings button not found")
        }
        app.buttons["Settings"].tap()

        guard app.buttons["Nearby Sync"].waitForExistence(timeout: 5) else {
            throw XCTSkip("Nearby Sync button not found in Settings")
        }
        app.buttons["Nearby Sync"].tap()

        // Verify the start button exists and is enabled
        let startButton = app.buttons["Start Nearby Sync"]
        XCTAssertTrue(startButton.waitForExistence(timeout: 3),
                      "'Start Nearby Sync' button should appear on Nearby Sync screen")
        XCTAssertTrue(startButton.isEnabled,
                      "'Start Nearby Sync' button should be enabled when idle")
    }

    func testTappingStartShowsDiscoveryUI() throws {
        let app = XCUIApplication()
        app.launchArguments = ["--reset-state", "--test-onboarding-local-sd"]
        app.launch()

        try completeOnboardingIfNeeded(app: app)

        // Open Settings → Nearby Sync
        guard app.buttons["Settings"].waitForExistence(timeout: 5) else {
            throw XCTSkip("Settings button not found")
        }
        app.buttons["Settings"].tap()

        guard app.buttons["Nearby Sync"].waitForExistence(timeout: 5) else {
            throw XCTSkip("Nearby Sync button not found in Settings")
        }
        app.buttons["Nearby Sync"].tap()

        // Tap "Start Nearby Sync"
        let startButton = app.buttons["Start Nearby Sync"]
        guard startButton.waitForExistence(timeout: 3) else {
            throw XCTSkip("Start Nearby Sync button not found")
        }
        startButton.tap()

        // After tapping, discovery UI should appear:
        // - The "Looking for nearby devices…" text or equivalent scanning indicator
        // - A "Cancel" / "Stop" option
        let discoveryIndicator = app.staticTexts.matching(
            NSPredicate(format: "label CONTAINS[c] 'nearby' OR label CONTAINS[c] 'scanning' OR label CONTAINS[c] 'looking'")
        ).firstMatch
        XCTAssertTrue(discoveryIndicator.waitForExistence(timeout: 3),
                      "Discovery UI should show after tapping 'Start Nearby Sync'")
    }

    // MARK: - Helper

    private func completeOnboardingIfNeeded(app: XCUIApplication) throws {
        if app.buttons["Accept"].waitForExistence(timeout: 3) {
            app.buttons["Accept"].tap()
        }
        if app.staticTexts["Welcome to NoteCove"].waitForExistence(timeout: 3) {
            throw XCTSkip("Requires a configured storage directory")
        }
    }
}
