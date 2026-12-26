import XCTest

/// Automated accessibility audit (WCAG 2.2 AA, GitHub issue #29 / NOTE-3x5).
///
/// Each test drives the app to one screen and runs `performAccessibilityAudit` over it
/// (contrast, hit regions, Dynamic Type clipping, element descriptions, traits).
/// See `AccessibilityAuditSupport` for the variants (dark, Dynamic Type) and strict mode.
///
/// Unlike the older `AccessibilityB*` tests, these never `XCTSkip` when a screen cannot be
/// reached: an unreachable screen is a failure, because a skipped audit audits nothing.
final class AccessibilityAuditTests: XCTestCase {

    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    // MARK: - Launch helpers

    private func launchFresh(local: Bool) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["--reset-state"]
            + (local ? ["--test-onboarding-local-sd"] : [])
            + AccessibilityAuditSupport.variantLaunchArguments()
        app.launch()
        return app
    }

    /// Launch, finish onboarding with a local storage directory, and land in the main app.
    private func launchMainApp() throws -> XCUIApplication {
        let app = launchFresh(local: true)
        try completeOnboarding(app: app)
        return app
    }

    private func require(_ element: XCUIElement, _ what: String, timeout: TimeInterval = 25) {
        XCTAssertTrue(element.waitForExistence(timeout: timeout), "\(what) did not appear")
    }

    // MARK: - Onboarding

    func testAudit_Onboarding_Legal() throws {
        let app = launchFresh(local: false)
        require(app.buttons["Accept"], "Legal acceptance screen")
        try AccessibilityAuditSupport.audit(app, screen: "Onboarding: legal")
    }

    func testAudit_Onboarding_Welcome() throws {
        let app = launchFresh(local: false)
        require(app.buttons["Accept"], "Legal acceptance screen")
        app.buttons["Accept"].tap()
        require(app.staticTexts["Welcome to NoteCove"], "Welcome screen")
        try AccessibilityAuditSupport.audit(app, screen: "Onboarding: welcome")
    }

    func testAudit_Onboarding_LocationChoice() throws {
        let app = launchFresh(local: false)
        require(app.buttons["Accept"], "Legal acceptance screen")
        app.buttons["Accept"].tap()
        require(app.buttons["Get Started"], "Get Started button")
        app.buttons["Get Started"].tap()
        require(app.staticTexts["Where should we store your notes?"], "Location choice screen")
        try AccessibilityAuditSupport.audit(app, screen: "Onboarding: location choice")
    }

    // MARK: - Main app

    func testAudit_Main_Sidebar() throws {
        let app = try launchMainApp()
        navigateToSidebar(app: app)
        require(app.buttons["Settings"], "Sidebar Settings button")
        try AccessibilityAuditSupport.audit(app, screen: "Main: folder sidebar")
    }

    func testAudit_Main_NoteList() throws {
        let app = try launchMainApp()
        navigateToSidebar(app: app)
        let allNotes = app.staticTexts["All Notes and Tasks"]
        require(allNotes, "All Notes and Tasks row")
        allNotes.tap()
        require(app.navigationBars.buttons["New Note"], "New Note button")
        try AccessibilityAuditSupport.audit(app, screen: "Main: note list")
    }

    func testAudit_Main_Settings() throws {
        let app = try launchMainApp()
        navigateToSidebar(app: app)
        require(app.buttons["Settings"], "Sidebar Settings button")
        app.buttons["Settings"].tap()
        require(app.navigationBars["Settings"], "Settings screen")
        try AccessibilityAuditSupport.audit(app, screen: "Main: settings")
    }

    func testAudit_Main_Editor() throws {
        let app = try launchMainApp()
        navigateToSidebar(app: app)
        let allNotes = app.staticTexts["All Notes and Tasks"]
        require(allNotes, "All Notes and Tasks row")
        allNotes.tap()
        let newNote = app.navigationBars.buttons["New Note"]
        require(newNote, "New Note button")
        newNote.tap()
        require(app.webViews.firstMatch, "Note editor web view", timeout: 60)
        sleep(2) // let TipTap initialise
        try AccessibilityAuditSupport.audit(app, screen: "Main: note editor", suppressions: [
            ("sufficientElementDescription", "",
             "system keyboard QuickType predictive-text bar cell (TUIPredictionViewCell); not app-controlled UI"),
        ])
    }
}
