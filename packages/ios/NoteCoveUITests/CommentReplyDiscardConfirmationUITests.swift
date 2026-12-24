import XCTest

/// XCUITests for the confirmation dialog shown when dismissing the comment sheet
/// (Done button) while a reply draft is unsaved (GH #79, iOS Phase 2 Step 2).
final class CommentReplyDiscardConfirmationUITests: AccessibilityFixtureTestCase {

    /// Navigates to the seeded comment thread's panel and types unsaved text into
    /// its reply composer. Leaves the comment sheet open with "Done" visible.
    private func openSeededThreadWithUnsavedReplyDraft() {
        goToProjectTaskList()
        // Only task 1 has the seeded comment (TestDataSetup.swift); BEGINSWITH would also
        // match "Alpha Test Task 10", "Alpha Test Task 11", etc., so match exactly task 1.
        let task = app.staticTexts.matching(
            NSPredicate(format: "label MATCHES %@", "^Alpha Test Task 1([^0-9].*)?$")
        ).firstMatch
        scrollUntilHittable(task, in: app)
        XCTAssertTrue(task.exists, "Alpha Test Task 1 not found")
        task.tap()

        let more = app.buttons["More"]
        XCTAssertTrue(more.waitForExistence(timeout: 20), "Task detail More menu not found")
        more.tap()
        let comments = app.buttons["Comments"]
        XCTAssertTrue(comments.waitForExistence(timeout: 10), "Comments menu item not found")
        comments.tap()

        XCTAssertTrue(
            app.navigationBars["Comments"].waitForExistence(timeout: 20),
            "Comment sheet did not open")

        // TaskDetailView also renders an inline Discussion section with the same thread
        // (same CommentThreadRow component, in a plain ScrollView), so unscoped
        // app.buttons["Reply to comment"] matches that background copy too. The modal
        // CommentPanelView's List renders as a UICollectionView, so scope to it to land
        // taps on the sheet's own instance, not the obscured background one.
        let sheetList = app.collectionViews.firstMatch
        XCTAssertTrue(sheetList.waitForExistence(timeout: 10), "Comment sheet list not found")
        XCTAssertTrue(
            sheetList.staticTexts["Seeded test comment"].firstMatch.waitForExistence(timeout: 20),
            "Seeded comment not shown in comment panel")

        let replyButton = sheetList.buttons["Reply to comment"].firstMatch
        var swipes = 0
        while !replyButton.waitForExistence(timeout: 2) && swipes < 8 {
            app.swipeUp()
            swipes += 1
        }
        XCTAssertTrue(replyButton.exists, "Reply to comment button not found")
        replyButton.tap()

        let addReply = sheetList.buttons["Add reply"].firstMatch
        swipes = 0
        while !addReply.waitForExistence(timeout: 2) && swipes < 8 {
            app.swipeUp()
            swipes += 1
        }
        if !addReply.exists {
            XCTFail("Add reply button not found. Hierarchy:\n\(app.debugDescription)")
        }
        addReply.tap()

        let webView = sheetList.webViews.firstMatch
        XCTAssertTrue(webView.waitForExistence(timeout: 10), "Reply composer webview not found")
        sleep(2) // Let TipTap initialize, per precedent in NoteCreationUITests
        webView.tap()
        sleep(1)
        webView.typeText("Unsaved reply draft text")

        let sendReply = sheetList.buttons["Send reply"].firstMatch
        XCTAssertTrue(sendReply.waitForExistence(timeout: 5), "Send reply button not found")
        XCTAssertTrue(sendReply.isEnabled, "Send reply should become enabled once the composer has text")
    }

    /// Navigates to Settings, sets the "Warn on Unsaved Reply" toggle to `enabled`,
    /// then returns to the sidebar.
    private func setWarnOnUnsavedReplyToggle(to enabled: Bool) {
        goToSidebar()
        app.buttons["Settings"].tap()
        let settingsList = settingsListElement(in: app)
        XCTAssertTrue(settingsList.waitForExistence(timeout: 5), "Settings list not found")
        let toggle = settingsList.switches["Warn on Unsaved Reply"]
        scrollUntilHittable(toggle, in: app)
        XCTAssertTrue(toggle.exists, "Warn on Unsaved Reply toggle not found")
        let isOn = (toggle.value as? String) == "1"
        if isOn != enabled {
            toggle.coordinate(withNormalizedOffset: CGVector(dx: 0.95, dy: 0.5)).tap()
            sleep(1)
        }
        app.navigationBars["Settings"].buttons["Done"].tap()
        sleep(1)
    }

    /// `navigateToSidebar(app:)` (used by `goToSidebar()`) only knows how to back out of
    /// the "All Notes and Tasks" screen; it has no path back from deep inside
    /// Projects > Task Detail, where `openSeededThreadWithUnsavedReplyDraft()` leaves the
    /// app once the comment sheet dismisses.
    ///
    /// Popping there manually (tapping the detail→content collapse back button of the
    /// three-column `NavigationSplitView` in `ContentView.swift`) does not work: that
    /// particular back button reports `isHittable == true` and `.tap()` succeeds, but the
    /// split view never actually collapses to the content column — confirmed via a
    /// hierarchy dump showing the identical `TaskListView` screen (same nav bar, same
    /// "Projects" back-button label) still on screen after repeated taps. Likely cause:
    /// `ProjectListView`'s `listSelection`/`selectedProject` two-way binding (see its
    /// comment on compact-mode navigation) never gets cleared by this synthesized back
    /// button, so the detail column is immediately re-shown. Rather than fight that app-level
    /// navigation quirk, relaunch the app with no reset/test-data flags: that reopens against
    /// the same on-disk data (both flags are gated by `CommandLine.arguments.contains(...)`
    /// in `NoteCoveApp.swift`, so omitting them here does not wipe or recreate anything) and
    /// lands back on the sidebar, which is the one navigation state this helper actually needs.
    private func popBackToSidebarFromTaskDetail() {
        app.terminate()
        app.launchArguments = []
        app.launch()
        XCTAssertTrue(
            app.navigationBars.firstMatch.waitForExistence(timeout: 30),
            "App did not relaunch to a navigation screen")
    }

    func testDoneWithUnsavedReplyShowsDiscardWarningAndKeepEditingPreservesDraft() throws {
        openSeededThreadWithUnsavedReplyDraft()

        // TaskDetailView's own Edit/Done toggle button can also match an unscoped
        // app.buttons["Done"] lookup, so scope to the comment sheet's own nav bar.
        app.navigationBars["Comments"].buttons["Done"].tap()

        let keepEditing = app.buttons["Keep Editing"].firstMatch
        XCTAssertTrue(keepEditing.waitForExistence(timeout: 5), "Keep Editing action not shown")
        XCTAssertTrue(app.buttons["Discard Draft"].firstMatch.exists, "Discard Draft action not shown")

        keepEditing.tap()

        // Sheet should still be open with "Done" visible and the draft preserved.
        XCTAssertTrue(app.navigationBars["Comments"].buttons["Done"].waitForExistence(timeout: 5), "Comment sheet closed after Keep Editing")
        let sendReplyAfter = app.collectionViews.firstMatch.buttons["Send reply"].firstMatch
        XCTAssertTrue(sendReplyAfter.waitForExistence(timeout: 5), "Send reply button missing after Keep Editing")
        XCTAssertTrue(sendReplyAfter.isEnabled, "Reply draft appears to have been cleared after Keep Editing")
    }

    func testDoneWithUnsavedReplyDiscardDraftDismissesSheet() throws {
        openSeededThreadWithUnsavedReplyDraft()

        app.navigationBars["Comments"].buttons["Done"].tap()

        let discardDraft = app.buttons["Discard Draft"].firstMatch
        XCTAssertTrue(discardDraft.waitForExistence(timeout: 5), "Discard Draft action not shown")
        discardDraft.tap()

        // Sheet should be dismissed; back at task detail (More menu button visible again).
        XCTAssertTrue(app.buttons["More"].firstMatch.waitForExistence(timeout: 5), "Comment sheet did not dismiss after Discard Draft")
    }

    func testDoneWithUnsavedReplyAndWarningDisabledDismissesImmediately() throws {
        setWarnOnUnsavedReplyToggle(to: false)
        openSeededThreadWithUnsavedReplyDraft()

        app.navigationBars["Comments"].buttons["Done"].tap()

        XCTAssertTrue(app.buttons["More"].firstMatch.waitForExistence(timeout: 5), "Comment sheet did not dismiss when warning is disabled")
        XCTAssertFalse(app.buttons["Keep Editing"].exists, "Discard warning dialog should not appear when the preference is disabled")

        popBackToSidebarFromTaskDetail()
        setWarnOnUnsavedReplyToggle(to: true)
    }

    func testDoneWithNoReplyDraftDismissesImmediately() throws {
        goToProjectTaskList()
        let task = app.staticTexts.matching(
            NSPredicate(format: "label MATCHES %@", "^Alpha Test Task 1([^0-9].*)?$")
        ).firstMatch
        scrollUntilHittable(task, in: app)
        XCTAssertTrue(task.exists, "Alpha Test Task 1 not found")
        task.tap()

        let more = app.buttons["More"]
        XCTAssertTrue(more.waitForExistence(timeout: 20), "Task detail More menu not found")
        more.tap()
        let comments = app.buttons["Comments"]
        XCTAssertTrue(comments.waitForExistence(timeout: 10), "Comments menu item not found")
        comments.tap()

        XCTAssertTrue(
            app.navigationBars["Comments"].waitForExistence(timeout: 20),
            "Comment sheet did not open")
        // Never opens a reply composer, so there is no draft to warn about.

        app.navigationBars["Comments"].buttons["Done"].tap()

        XCTAssertTrue(app.buttons["More"].firstMatch.waitForExistence(timeout: 5), "Comment sheet did not dismiss when there is no unsaved draft")
        XCTAssertFalse(app.buttons["Keep Editing"].exists, "Discard warning dialog should not appear when there is no draft")
    }

    func testDoneAfterSendingReplyDismissesWithoutWarning() throws {
        openSeededThreadWithUnsavedReplyDraft()

        let sendReply = app.collectionViews.firstMatch.buttons["Send reply"].firstMatch
        XCTAssertTrue(sendReply.waitForExistence(timeout: 5), "Send reply button not found")

        // XCUITest cannot deliver a working tap to this button in this scenario (GH #79):
        // tapping it is reported as succeeding (element exists, is hittable, `.tap()` logs
        // success) but `submitReply()`'s action closure never actually runs. Verified
        // conclusively with a disk-write placed as the first line of `submitReply()`: across
        // four different tap techniques (plain tap, element-coordinate tap, keyboard-dismiss-
        // then-tap, raw absolute-window-coordinate tap) the probe file was never written,
        // proving the function body truly never executes — not a SwiftUI state/rendering
        // artifact. Also ruled out: `SwipeDismissInterceptor`'s background view intercepting
        // the touch (removing it entirely made no difference) and a duplicate/stale element
        // match (confirmed exactly one "Send reply" match). This is the same class of problem
        // already documented below for swipe-to-dismiss: synthetic touches not driving some
        // UIKit/SwiftUI interaction machinery that a real finger-tap would. Covered manually
        // instead.
        throw XCTSkip("Send Reply button tap is not deliverable via XCUITest synthetic touch in this scenario — see comment above. Covered by manual verification (GH #79).")
    }

    // Swipe-to-dismiss itself (SwipeDismissInterceptor, Utilities/SwipeDismissInterceptor.swift)
    // is intentionally not covered by an automated UI test here. Extensive investigation
    // (multiple gesture techniques, plus a full diagnostic timeline proving isModalInPresentation
    // is correctly set and the UIAdaptivePresentationControllerDelegate is correctly attached and
    // never reset) showed that XCUITest's synthetic touch sequences don't drive UIKit's
    // interactive-dismiss pan-gesture-recognizer state machine the way a real finger-drag does —
    // the delegate's callbacks never fire, yet the sheet is still dismissed by some other path.
    // This is covered manually instead.
}
