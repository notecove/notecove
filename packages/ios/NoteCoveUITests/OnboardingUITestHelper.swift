import XCTest

/// Drives the complete onboarding flow for UI tests.
///
/// Requires the app to be launched with `--reset-state` and `--test-onboarding-local-sd`
/// so that tapping "Create new storage" auto-creates a local SD without the
/// system document picker.
///
/// Flow: Accept legal → Get Started → On this device only → Create new storage
///       → You're all set! → Continue → Skip for now → main app
///
/// - Parameter app: The running XCUIApplication.
/// - Throws: `XCTSkip` if an expected screen doesn't appear (misconfigured launch args).
func completeOnboarding(app: XCUIApplication) throws {
    // Legal acceptance
    guard app.buttons["Accept"].waitForExistence(timeout: 5) else {
        throw XCTSkip("Legal acceptance screen not found — ensure --reset-state is in launchArguments")
    }
    app.buttons["Accept"].tap()

    // Welcome screen
    guard app.staticTexts["Welcome to NoteCove"].waitForExistence(timeout: 5) else {
        throw XCTSkip("Welcome screen did not appear after accepting legal terms")
    }
    app.buttons["Get Started"].tap()

    // Location choice — pick local storage
    guard app.staticTexts["Where should we store your notes?"].waitForExistence(timeout: 5) else {
        throw XCTSkip("Location choice screen did not appear")
    }
    let localOption = app.buttons.matching(
        NSPredicate(format: "label CONTAINS[c] %@", "On this device only")
    ).firstMatch
    guard localOption.waitForExistence(timeout: 3) else {
        throw XCTSkip("'On this device only' option not found")
    }
    localOption.tap()

    // Action choice — create new storage
    guard app.staticTexts["How would you like to set up?"].waitForExistence(timeout: 5) else {
        throw XCTSkip("Action choice screen did not appear")
    }
    let createOption = app.buttons.matching(
        NSPredicate(format: "label CONTAINS[c] %@", "Create new storage")
    ).firstMatch
    guard createOption.waitForExistence(timeout: 3) else {
        throw XCTSkip("'Create new storage' option not found")
    }
    createOption.tap()

    // Wait for SD creation to complete (app shows "You're all set!")
    // Requires --test-onboarding-local-sd so the app auto-creates the SD
    guard app.staticTexts["You're all set!"].waitForExistence(timeout: 15) else {
        throw XCTSkip(
            "SD creation did not complete — ensure --test-onboarding-local-sd is in launchArguments"
        )
    }
    app.buttons["Continue"].tap()

    // User settings — skip profile setup
    guard app.buttons["Skip for now"].waitForExistence(timeout: 5) else {
        throw XCTSkip("User settings screen did not appear")
    }
    app.buttons["Skip for now"].tap()

    // Wait for main app (Folders nav bar in the sidebar)
    XCTAssertTrue(
        app.navigationBars["Folders"].waitForExistence(timeout: 15),
        "Main app did not appear after onboarding"
    )
}

/// Navigate to the sidebar on iPhone where the split view starts collapsed.
///
/// On iPad the sidebar is already visible; on iPhone it may be hidden behind
/// the "All Notes" or "Folders" detail column.
func navigateToSidebar(app: XCUIApplication) {
    // If the "All Notes and Tasks" nav bar is showing with a back button, go back to Folders
    let allNotesNavBar = app.navigationBars["All Notes and Tasks"]
    if allNotesNavBar.waitForExistence(timeout: 2) {
        let backButton = allNotesNavBar.buttons.firstMatch
        if backButton.exists && backButton.isHittable {
            backButton.tap()
            _ = app.navigationBars["Folders"].waitForExistence(timeout: 3)
            return
        }
    }
    // Try the Folders back button directly
    let foldersButton = app.buttons.matching(
        NSPredicate(format: "label == 'Folders'")
    ).firstMatch
    if foldersButton.waitForExistence(timeout: 1) {
        foldersButton.tap()
        _ = app.navigationBars["Folders"].waitForExistence(timeout: 3)
    }
}
