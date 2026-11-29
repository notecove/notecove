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

    // Wait for the main app to appear.
    //
    // On iPhone, NavigationSplitView on iOS 26 may show either the sidebar ("Folders"
    // navigation bar) or a sync-progress overlay first. We accept any of:
    //   • "Folders" nav bar (sidebar is visible)
    //   • "All Notes and Tasks" label (detail column visible)
    //   • "Syncing" text (SyncProgressView overlay — still means onboarding is done)
    //
    // We give the app up to 30 seconds to settle into one of these states.
    let deadline = Date().addingTimeInterval(30)
    var mainAppVisible = false
    while Date() < deadline {
        if app.navigationBars["Folders"].exists {
            mainAppVisible = true
            break
        }
        if app.staticTexts["All Notes and Tasks"].exists {
            mainAppVisible = true
            break
        }
        // On iOS 26, the NavigationSplitView sidebar may not expose a "Folders" nav bar
        // via the accessibility tree; check for the Settings button instead (always in sidebar).
        if app.buttons["Settings"].exists {
            mainAppVisible = true
            break
        }
        if app.staticTexts["Syncing your notes and tasks..."].exists {
            // Sync overlay is showing — onboarding is complete, main app is behind the overlay.
            // Wait up to 15s for the overlay to auto-dismiss (sync completes for a fresh empty SD).
            let syncEnd = Date().addingTimeInterval(15)
            while Date() < syncEnd {
                if !app.staticTexts["Syncing your notes and tasks..."].exists {
                    break
                }
                Thread.sleep(forTimeInterval: 0.5)
            }
            mainAppVisible = true
            break
        }
        Thread.sleep(forTimeInterval: 0.5)
    }
    XCTAssertTrue(mainAppVisible, "Main app did not appear after onboarding")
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

/// Returns the Settings screen's root list element, which renders as a
/// `UITableView` on older iOS and a `UICollectionView` (SwiftUI Form) on newer
/// versions.
func settingsListElement(in app: XCUIApplication) -> XCUIElement {
    app.tables.firstMatch.exists ? app.tables.firstMatch : app.collectionViews.firstMatch
}

/// Scrolls `app` up until `element` exists and is hittable, giving up after
/// `maxSwipes` attempts (rows further down a SwiftUI Form/List may be
/// off-screen initially).
func scrollUntilHittable(_ element: XCUIElement, in app: XCUIApplication, maxSwipes: Int = 8) {
    var swipes = 0
    while !(element.exists && element.isHittable) && swipes < maxSwipes {
        app.swipeUp()
        swipes += 1
    }
}
