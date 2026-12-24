import XCTest

/// Regression test for the widget cold-launch note-open race condition.
///
/// Bug: when the app launched cold from a widget tap, NoteEditorView.loadNote()
/// ran before StorageDirectoryManager.restoreAccess() completed, so activeDirectory
/// was nil. loadNote() returned early and the note never loaded.
///
/// Fix: NoteEditorView observes storageManager.activeDirectory?.id and retries
/// loadNote() when it becomes non-nil and no load has succeeded yet.
///
/// Test strategy (two-phase):
/// - Phase 1: Launch with --create-test-data to produce a known note ID.
/// - Phase 2: Relaunch with --deep-link-url= which sets pendingDeepLink BEFORE
///   restoreAccess() runs, reproducing the exact cold-launch race. Assert the
///   TipTap WebView (note editor) appears, proving the retry fired.
final class WidgetDeepLinkUITests: XCTestCase {

    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    func testWidgetDeepLinkOpenNoteOnColdLaunch() throws {
        // PHASE 1: create test data and capture the note ID
        let setupApp = XCUIApplication()
        setupApp.launchArguments = [
            "--reset-state",
            "--test-onboarding-local-sd",
            "--create-test-data"
        ]
        setupApp.launch()

        try completeOnboarding(app: setupApp)

        // Wait for test data creation to finish (marker file appears)
        let idsFile = URL(fileURLWithPath: "/tmp/notecove-deep-link-test-ids.json")
        var noteId: String?
        let deadline = Date().addingTimeInterval(30)
        while Date() < deadline {
            if let data = try? Data(contentsOf: idsFile),
               let json = try? JSONSerialization.jsonObject(with: data) as? [String: String],
               let id = json["deepLinkTestNoteId"], !id.isEmpty {
                noteId = id
                break
            }
            Thread.sleep(forTimeInterval: 0.5)
        }
        guard let resolvedNoteId = noteId else {
            XCTFail("Test data note ID not found in /tmp/notecove-deep-link-test-ids.json within 30s")
            return
        }

        setupApp.terminate()

        // PHASE 2: cold-launch with the deep link, reproducing the race condition
        let app = XCUIApplication()
        app.launchArguments = ["--deep-link-url=notecove://note/\(resolvedNoteId)"]
        app.launch()

        // The note editor (TipTap WKWebView) must appear.
        // Before the fix: loadNote() bails early (activeDirectory nil), WebView never appears.
        // After the fix: retry fires once activeDirectory is set, WebView appears.
        let webView = app.webViews.firstMatch
        XCTAssertTrue(
            webView.waitForExistence(timeout: 30),
            "Note editor (TipTap WebView) should appear after widget cold-launch deep link"
        )

        // Confirm the placeholder text is NOT showing (which would mean content never loaded)
        XCTAssertFalse(
            app.staticTexts["Note content will be rendered here using TipTap WebView"].exists,
            "PlaceholderEditorView should not be visible after note loads"
        )

        // Confirm no error is showing
        XCTAssertFalse(
            app.staticTexts["Could not load note"].exists,
            "Error message should not be visible after note loads"
        )
    }
}
