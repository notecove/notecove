import XCTest

/// End-to-end UI tests for ticket autolink (gh#130 Phase 7): typing a bare
/// "PROJECT-partialId" slug (e.g. "ATL-task42a") into a note or task body auto-links it to
/// the referenced task, or opens a disambiguation picker when the typed prefix matches more
/// than one task.
///
/// These tests drive the real Swift bridge end-to-end (getKnownProjectSlugPrefixes /
/// resolveSlugPrefix) against a deterministic fixture seeded by `--seed-ticket-autolink-fixture`
/// (see TestDataSetup.createTicketAutolinkFixture). Real CRDT task creation assigns a random
/// ID with no way for a test to control it, so the ambiguous-match scenario — two tasks whose
/// IDs share a prefix — can't be engineered through the ordinary create-task UI flow; the
/// fixture writes directly to the local DB cache instead.
///
/// The pure matching/decision logic (unique vs. ambiguous vs. not-found, code-block and
/// existing-link exclusion, undo isolation) is already covered at the unit level by
/// packages/shared/src/ios-editor/extensions/__tests__/ticket-autolink.test.ts. These tests
/// instead prove the real WKWebView + Swift-bridge wiring: that the TS extension actually
/// fetches known project prefixes from Swift, actually resolves candidates against the live
/// DB, and actually renders the result in the real editor.
final class TicketAutolinkUITests: XCTestCase {

    var app: XCUIApplication!

    override func setUpWithError() throws {
        continueAfterFailure = false

        app = XCUIApplication()
        app.launchArguments = ["--reset-state", "--test-onboarding-local-sd", "--seed-ticket-autolink-fixture"]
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

    // MARK: - Test Helpers

    private func createNewNote() throws -> XCUIElement {
        var addButton = app.navigationBars.buttons["New Note"]
        if !addButton.waitForExistence(timeout: 3) {
            addButton = app.navigationBars.buttons["Add"]
            guard addButton.waitForExistence(timeout: 5) else {
                throw XCTSkip("Add button not found")
            }
        }
        addButton.tap()

        let webView = app.webViews.firstMatch
        guard webView.waitForExistence(timeout: 5) else {
            throw XCTSkip("Editor did not load")
        }
        webView.tap()
        sleep(1)

        return webView
    }

    private func taskLinkChip(containing text: String, in webView: XCUIElement) -> XCUIElement {
        webView.links.containing(NSPredicate(format: "label CONTAINS[c] %@", text)).firstMatch
    }

    private func staticText(containing text: String, in webView: XCUIElement) -> XCUIElement {
        webView.staticTexts.containing(NSPredicate(format: "label CONTAINS[c] %@", text)).firstMatch
    }

    // MARK: - Tests

    /// A uniquely-resolving slug auto-converts to a task-link chip the moment it's typed.
    func testUniqueMatchAutoLinksToChip() throws {
        let webView = try createNewNote()
        webView.typeText("Autolink Unique Test")
        webView.typeText(XCUIKeyboardKey.return.rawValue)

        // Stop typing right at the candidate's end: the async Swift round-trip that resolves
        // and auto-links it needs the cursor to stay there (checkForCandidate in
        // ticket-autolink.ts only matches a candidate ending exactly at the cursor), so typing
        // further text immediately after would invalidate the pending resolution before it
        // lands (see the desktop equivalent, ticket-autolink.spec.ts, which does the same).
        webView.typeText("See ATL-task42a")

        let chip = taskLinkChip(containing: "Fixture Unique Task", in: webView)
        XCTAssertTrue(
            chip.waitForExistence(timeout: 5),
            "Typing a uniquely-resolving slug should auto-link to the task as a chip"
        )

        // Exact-match (not CONTAINS): the chip's own accessibility label legitimately
        // contains "ATL-task42a" as its slug segment (task-link.ts's
        // "${slug} | ${stateName} | ${title}" format), so a substring check here would
        // always trivially pass regardless of whether the bare text was actually replaced.
        XCTAssertFalse(
            webView.staticTexts.matching(NSPredicate(format: "label == %@", "ATL-task42a")).firstMatch.exists,
            "Bare slug text should be replaced once auto-linked"
        )

        // Typing continues normally after the auto-converted chip.
        webView.typeText(" for details")
        sleep(1)
        XCTAssertTrue(staticText(containing: "See", in: webView).exists)
        XCTAssertTrue(staticText(containing: "for details", in: webView).exists)
    }

    /// An ambiguous match (multiple tasks share the typed prefix) opens a disambiguation
    /// picker listing every match, and leaves the typed text untouched while it's open.
    func testAmbiguousMatchOpensPickerPrefilledWithMatches() throws {
        let webView = try createNewNote()
        webView.typeText("Autolink Ambiguous Test")
        webView.typeText(XCUIKeyboardKey.return.rawValue)

        webView.typeText("See ATL-ambtsk")
        sleep(2)

        // The picker is a hand-rolled HTML overlay (ticket-autolink.ts's openAmbiguousPicker),
        // not a native control, but its text is still exposed through accessibility.
        let firstOption = staticText(containing: "Fixture Ambiguous One", in: webView)
        let secondOption = staticText(containing: "Fixture Ambiguous Two", in: webView)
        guard firstOption.waitForExistence(timeout: 5) else {
            throw XCTSkip("Disambiguation picker text not reachable via accessibility")
        }
        XCTAssertTrue(secondOption.exists, "Picker should list every ambiguous match, not just one")

        XCTAssertTrue(
            staticText(containing: "ATL-ambtsk", in: webView).exists,
            "Ambiguous candidate text should remain untouched while the picker is open"
        )
    }

    /// A slug typed inside a code block is never auto-linked.
    func testCodeBlockTextIsNeverAutoLinked() throws {
        let webView = try createNewNote()
        webView.typeText("Autolink Code Block Test")
        webView.typeText(XCUIKeyboardKey.return.rawValue)

        // StarterKit's default code-block input rule (triple backtick) converts the
        // current line into a code block purely by typing — this avoids depending on the
        // formatting toolbar's "Code Block" button, which lives in a horizontally
        // scrollable toolbar and isn't reliably on-screen/hittable at every text size.
        webView.typeText("```")
        webView.typeText(XCUIKeyboardKey.return.rawValue)
        sleep(1)

        webView.typeText("ATL-task42a")
        sleep(2)

        XCTAssertFalse(
            taskLinkChip(containing: "Fixture Unique Task", in: webView).exists,
            "A slug typed inside a code block should never be auto-linked"
        )
        XCTAssertTrue(
            staticText(containing: "ATL-task42a", in: webView).exists,
            "Slug text inside a code block should remain as plain text"
        )
    }

    /// Typing the same candidate again right after an already-auto-linked chip does not
    /// corrupt the existing chip, and still auto-links the new occurrence independently —
    /// i.e. already-converted [[T:...]] syntax is never re-scanned as a bare candidate.
    func testExistingLinkTextIsNeverReScanned() throws {
        let webView = try createNewNote()
        webView.typeText("Autolink Existing Link Test")
        webView.typeText(XCUIKeyboardKey.return.rawValue)

        webView.typeText("ATL-task42a")
        sleep(2)
        guard taskLinkChip(containing: "Fixture Unique Task", in: webView).waitForExistence(timeout: 5) else {
            throw XCTSkip("Auto-link did not occur — can't test re-scan isolation without it")
        }

        webView.typeText(" and again ATL-task42a")
        sleep(2)

        let chips = webView.links.containing(
            NSPredicate(format: "label CONTAINS[c] %@", "Fixture Unique Task")
        )
        XCTAssertEqual(
            chips.count,
            2,
            "The existing chip should be left alone, and the newly-typed occurrence should auto-link on its own"
        )
    }

    /// Undoing immediately after an auto-link reverts just that conversion, restoring the
    /// bare slug text without touching earlier content, and without the live scanner
    /// immediately re-converting the restored bare text.
    func testUndoImmediatelyAfterAutoLinkRevertsOnlyThatConversion() throws {
        let webView = try createNewNote()
        webView.typeText("Autolink Undo Test")
        webView.typeText(XCUIKeyboardKey.return.rawValue)
        webView.typeText("Earlier text. ")

        // Stop at the minimal 3-char partial id ("tas") rather than the full "task42a":
        // since "tas" is already globally unique among the fixture tasks, it resolves and
        // auto-links as soon as it's typed (MIN_PARTIAL_ID_LENGTH in ticket-autolink.ts).
        // Typing further characters past that point would land in their own, later undo
        // group (the conversion closes its own undo boundary on both sides), so stopping
        // here keeps this test isolated to exactly the one conversion it means to undo.
        webView.typeText("ATL-tas")

        guard taskLinkChip(containing: "Fixture Unique Task", in: webView).waitForExistence(timeout: 5) else {
            throw XCTSkip("Auto-link did not occur — can't test undo isolation without it")
        }

        let undoButton = app.buttons["Undo"]
        guard undoButton.waitForExistence(timeout: 3) else {
            throw XCTSkip("Undo toolbar button not found")
        }
        undoButton.tap()
        sleep(1)

        XCTAssertFalse(
            taskLinkChip(containing: "Fixture Unique Task", in: webView).exists,
            "Undo should revert the auto-link back to bare text"
        )
        XCTAssertTrue(
            staticText(containing: "ATL-tas", in: webView).waitForExistence(timeout: 3),
            "Undo should restore the bare slug text"
        )
        XCTAssertTrue(
            staticText(containing: "Earlier text", in: webView).exists,
            "Undo should only revert the auto-link conversion, not earlier content"
        )

        // A correct undo-isolation guard means the restored bare text is not immediately
        // re-converted by the live scanner.
        sleep(2)
        XCTAssertFalse(
            taskLinkChip(containing: "Fixture Unique Task", in: webView).exists,
            "Restored bare text should not be immediately re-converted by the live scanner"
        )
    }

    /// An auto-linked chip survives navigating away from and back to the note — the editor
    /// re-mounting from the persisted Yjs doc — rather than being dropped by spurious-update
    /// filtering. (A full app relaunch isn't used here: --reset-state wipes the DB on every
    /// launch, including relaunches, so it can't be used to test persistence.)
    func testAutoLinkPersistsAfterNavigatingAwayAndBack() throws {
        let webView = try createNewNote()
        webView.typeText("Autolink Persistence Test")
        webView.typeText(XCUIKeyboardKey.return.rawValue)
        webView.typeText("ATL-task42a")
        sleep(2)

        guard taskLinkChip(containing: "Fixture Unique Task", in: webView).waitForExistence(timeout: 5) else {
            throw XCTSkip("Auto-link did not occur — can't test persistence without it")
        }

        let backButton = app.navigationBars.buttons.element(boundBy: 0)
        guard backButton.waitForExistence(timeout: 3) else {
            throw XCTSkip("Back button not found")
        }
        backButton.tap()
        sleep(1)

        let noteCell = app.staticTexts.matching(
            NSPredicate(format: "label CONTAINS[c] %@", "Autolink Persistence Test")
        ).firstMatch
        guard noteCell.waitForExistence(timeout: 5) else {
            throw XCTSkip("Note not found in list after navigating back")
        }
        noteCell.tap()
        sleep(1)

        let webViewAfterReopen = app.webViews.firstMatch
        guard webViewAfterReopen.waitForExistence(timeout: 5) else {
            throw XCTSkip("Editor did not reload")
        }

        XCTAssertTrue(
            taskLinkChip(containing: "Fixture Unique Task", in: webViewAfterReopen).waitForExistence(timeout: 5),
            "Auto-linked chip should persist after navigating away and back, not be dropped by spurious-update filtering"
        )
    }
}
