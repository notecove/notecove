import XCTest

/// E2E tests for note creation and All Notes list display.
///
/// These tests drive the full onboarding flow from a clean state, create a note
/// by typing in the TipTap WKWebView editor, and verify:
///   1. The note appears in All Notes with the correct title
///   2. The first body line appears as the preview snippet
///   3. The note content is still present when reopened
///
/// Regression guard for three compounding bugs that caused newly-created iOS notes
/// to vanish and fail to replicate:
///   1. createNote() without initializeNote() → extractNoteMetadata returns deleted:true
///   2. Hardcoded sequenceNumber:1 → activity log duplicate → cross-device sync drops content
///   3. flushPendingChanges() only flushed when autoSaveTimer was set → content lost on navigate-away
final class NoteCreationUITests: XCTestCase {

    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    func testNoteCreationAppearsInAllNotes() throws {
        let app = XCUIApplication()
        app.launchArguments = ["--reset-state", "--test-onboarding-local-sd"]
        app.launch()

        try completeOnboarding(app: app)

        // On iPhone the split view may open in the detail column; navigate to sidebar first
        navigateToSidebar(app: app)

        // Ensure "All Notes" is selected (tap it if visible)
        let allNotesItem = app.staticTexts["All Notes and Tasks"]
        if allNotesItem.waitForExistence(timeout: 3) {
            allNotesItem.tap()
        }

        // Create a new note via the New Note button (Label("New Note", systemImage: "square.and.pencil"))
        let addButton = app.navigationBars.buttons["New Note"]
        guard addButton.waitForExistence(timeout: 5) else {
            throw XCTSkip("New Note button not found — check sidebar navigation on this device")
        }
        addButton.tap()

        // Wait for the WKWebView (TipTap editor) to load — up to 30s for KaTeX
        let webView = app.webViews.firstMatch
        guard webView.waitForExistence(timeout: 60) else {
            XCTFail("Note editor (WebView) did not appear after tapping Add")
            return
        }
        sleep(2) // Let TipTap initialise

        // Type the note title — the first line of content becomes the note title
        webView.tap()
        sleep(1)
        webView.typeText("E2E Note Title Test")

        // Start a new paragraph — the first body line becomes the preview snippet
        webView.typeText("\n")
        sleep(1)
        webView.typeText("E2E note body preview line")
        sleep(2) // Let the auto-save trigger

        // Navigate back to the notes list via an edge swipe (interactive pop gesture),
        // not a tap on the system "BackButton". Live accessibility-tree dumps confirmed
        // the back button is present, correctly positioned, and reports isHittable == true,
        // yet a synthesized tap on it (by element, and by coordinate) produces zero effect —
        // no view lifecycle event fires anywhere in the app, and the screen never changes.
        // app.swipeRight() drives the same underlying pop via the interactive-pop gesture
        // recognizer instead and reliably succeeds, so this is an XCUITest synthetic-tap
        // delivery limitation on this system-provided control, not an app navigation bug
        // (same class of issue as the GH #79 Send Reply button finding elsewhere in this app).
        app.swipeRight()

        // Wait for the notes list to reappear
        let notesList = app.collectionViews.firstMatch
        guard notesList.waitForExistence(timeout: 5) else {
            XCTFail("Notes list did not appear after navigating back from editor")
            return
        }
        sleep(1)

        // Assert: note title appears in the list
        let titlePredicate = NSPredicate(format: "label CONTAINS[c] %@", "E2E Note Title Test")
        let titleElement = app.staticTexts.matching(titlePredicate).firstMatch
        XCTAssertTrue(
            titleElement.waitForExistence(timeout: 5),
            "Note title 'E2E Note Title Test' should appear in All Notes list after creation."
        )

        // Assert: preview snippet (first body line) appears in the list
        let previewPredicate = NSPredicate(format: "label CONTAINS[c] %@", "E2E note body preview line")
        let previewElement = app.staticTexts.matching(previewPredicate).firstMatch
        XCTAssertTrue(
            previewElement.waitForExistence(timeout: 5),
            "Note preview 'E2E note body preview line' should appear in All Notes list after creation."
        )

        // Open the note and verify the content is still there
        titleElement.tap()

        let editorAgain = app.webViews.firstMatch
        guard editorAgain.waitForExistence(timeout: 5) else {
            XCTFail("Note editor did not appear when reopening the note")
            return
        }
        sleep(2) // Let TipTap load the saved content

        // Content verification: check descendants of the webview and static texts
        let contentPredicate = NSPredicate(format: "label CONTAINS[c] %@", "E2E Note Title Test")
        let contentInEditor = editorAgain.descendants(matching: .any).matching(contentPredicate).firstMatch
        let contentAsStatic = app.staticTexts.matching(contentPredicate).firstMatch
        XCTAssertTrue(
            contentInEditor.exists || contentAsStatic.exists,
            "Note content should be present when the note is reopened."
        )
    }

    /// Regression test for: create note, type content, navigate to another note, navigate back →
    /// note is empty and titled "Untitled".
    ///
    /// Reproduction:
    ///   1. Create note A, type content
    ///   2. Navigate away to note B (simulated by going back to list, creating note B,
    ///      then opening note A again — mirrors the cross-note navigation on device)
    ///   3. Open note A
    ///   Expected: note A shows typed title and content
    func testNoteContentPersistedAfterNavigatingToAnotherNote() throws {
        let app = XCUIApplication()
        app.launchArguments = ["--reset-state", "--test-onboarding-local-sd"]
        app.launch()

        try completeOnboarding(app: app)
        navigateToSidebar(app: app)

        let allNotesItem = app.staticTexts["All Notes and Tasks"]
        if allNotesItem.waitForExistence(timeout: 3) {
            allNotesItem.tap()
        }

        // STEP 1: Create note A and type content
        let addButton = app.navigationBars.buttons["New Note"]
        guard addButton.waitForExistence(timeout: 5) else {
            throw XCTSkip("New Note button not found")
        }
        addButton.tap()

        let webViewA = app.webViews.firstMatch
        guard webViewA.waitForExistence(timeout: 60) else {
            XCTFail("Note editor did not appear")
            return
        }
        sleep(2) // Let TipTap initialise

        webViewA.tap()
        sleep(1)
        webViewA.typeText("Note A Title")
        webViewA.typeText("\n")
        webViewA.typeText("Note A body content")
        sleep(3) // Allow auto-save debounce to fire

        // Navigate back to list via edge swipe — see testNoteCreationAppearsInAllNotes
        // for why a tap on the system "BackButton" element doesn't work here.
        app.swipeRight()

        // Wait for the note list to show; note A should appear with its title
        let notesList = app.collectionViews.firstMatch
        guard notesList.waitForExistence(timeout: 5) else {
            XCTFail("Note list did not reappear after navigating back from note A")
            return
        }
        sleep(1)

        // Assert: note A title is visible in the list (fails on device = content not saved)
        let noteTitleInList = app.staticTexts.matching(
            NSPredicate(format: "label CONTAINS[c] %@", "Note A Title")
        ).firstMatch
        XCTAssertTrue(
            noteTitleInList.waitForExistence(timeout: 5),
            "Note A should appear in the list with title 'Note A Title' after navigating back."
        )

        // STEP 2: Create note B — this is the "navigate to another note" step
        guard addButton.waitForExistence(timeout: 5) else {
            XCTFail("New Note button not available for note B")
            return
        }
        addButton.tap()

        let webViewB = app.webViews.firstMatch
        guard webViewB.waitForExistence(timeout: 60) else {
            XCTFail("Note B editor did not appear")
            return
        }
        sleep(2)
        webViewB.tap()
        sleep(1)
        webViewB.typeText("Note B Title")
        sleep(2) // brief save wait for note B

        // Navigate back to list via edge swipe — see testNoteCreationAppearsInAllNotes
        // for why a tap on the system "BackButton" element doesn't work here.
        app.swipeRight()

        guard notesList.waitForExistence(timeout: 5) else {
            XCTFail("Note list did not reappear after navigating back from note B")
            return
        }
        sleep(1)

        // STEP 3: Open note A again (simulates navigating back to the first note)
        let noteATitleForNav = app.staticTexts.matching(
            NSPredicate(format: "label CONTAINS[c] %@", "Note A Title")
        ).firstMatch
        guard noteATitleForNav.waitForExistence(timeout: 5) else {
            XCTFail(
                "Note A ('Note A Title') not found in list before reopening — " +
                "content was not saved (this is the bug under test)"
            )
            return
        }
        noteATitleForNav.tap()

        let editorA = app.webViews.firstMatch
        guard editorA.waitForExistence(timeout: 5) else {
            XCTFail("Note A editor did not reappear")
            return
        }
        sleep(2) // Let TipTap load saved content

        // Assert: note A still contains its content after cross-note navigation
        let contentAfterReturn = editorA.descendants(matching: .any).matching(
            NSPredicate(format: "label CONTAINS[c] %@", "Note A Title")
        ).firstMatch
        let contentAsStatic = app.staticTexts.matching(
            NSPredicate(format: "label CONTAINS[c] %@", "Note A Title")
        ).firstMatch
        XCTAssertTrue(
            contentAfterReturn.exists || contentAsStatic.exists,
            "Note A content should be present after navigating to note B and back."
        )
    }
}
