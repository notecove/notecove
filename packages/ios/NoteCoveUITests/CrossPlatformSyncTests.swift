import XCTest

/**
 * Cross-Platform Sync E2E Tests
 *
 * These tests exercise the real iOS code path (CRDTManager, ActivityLogger,
 * BackgroundSyncService) and write a coordination file to the app's storage
 * directory so the macOS desktop test runner can verify replication.
 *
 * After running, check for the marker at:
 *   <appContainer>/Documents/shared-storage/.e2e/test-data-complete.json
 *
 * The macOS host can find <appContainer> via:
 *   xcrun simctl get_app_container <udid> com.notecove.NoteCove data
 */
final class CrossPlatformSyncTests: XCTestCase {

    /// Launch the app, trigger test data creation (projects + tasks via CRDTManager),
    /// and wait for the .e2e/test-data-complete.json marker to be written to the SD.
    ///
    /// The marker is written by TestDataSetup after fullSync() completes, confirming
    /// that tasks were created by CRDTManager and are visible in the DB on iOS.
    func testCreateTestDataForDesktopSync() throws {
        let app = XCUIApplication()
        app.launchArguments = ["--create-test-data"]
        app.launch()

        // TestDataSetup runs asynchronously after the app finishes setting up its UI.
        // Wait long enough for: CRDT init → project creation → task creation → fullSync().
        // The marker file is written when all of that completes.
        sleep(60)

        // Verify the app is still alive (didn't crash during test data creation).
        XCTAssertEqual(app.state, .runningForeground, "App should still be running after test data creation")
    }

    /// UI-driven task creation test for cross-platform sync verification.
    ///
    /// Unlike testCreateTestDataForDesktopSync which creates tasks programmatically,
    /// this test exercises the real user flow through CreateTaskView:
    ///   CreateTaskView → TaskDataBridge.moveTaskToProject() → CRDT metadata set →
    ///   BackgroundSyncService.fullSync() → CRDT files on disk
    ///
    /// After running, the SD contains a "UI Created Task" in "Test Project Alpha"
    /// with isTask=true and projectId set in CRDT metadata, making it importable
    /// by the desktop's note-discovery.
    ///
    /// The macOS host Playwright test (ios-ui-task-creation-sync.spec.ts) reads the
    /// test-data-complete.json marker (written by TestDataSetup) to find the SD path,
    /// then verifies "UI Created Task" appears on the desktop Electron app.
    func testCreateTaskViaUIForDesktopSync() throws {
        let app = XCUIApplication()
        // --create-test-data: triggers TestDataSetup to create "Test Project Alpha" + fullSync()
        // --navigate-to-projects: ContentView polls DB for first project, then sets
        //   testDirectNavProject which bypasses NavigationSplitView entirely, showing
        //   TaskListView directly in a standalone NavigationStack.
        app.launchArguments = ["--create-test-data", "--navigate-to-projects"]
        app.launch()

        // Wait for TestDataSetup to create "Test Project Alpha" + fullSync().
        sleep(20)

        XCTAssertEqual(app.state, .runningForeground, "App should still be running after test data setup")

        // --navigate-to-projects bypasses NavigationSplitView entirely and shows
        // TaskListView in a standalone NavigationStack (NavigationSplitView on iPhone
        // can't reliably push to detail programmatically or via XCUITest taps).
        // Wait for TaskListView's "New Task" button.
        let newTaskButton = app.buttons["New Task"].firstMatch
        let foundNewTask = newTaskButton.waitForExistence(timeout: 25)

        // Debug: dump accessibility tree if New Task not found
        if !foundNewTask {
            let navBars = app.navigationBars.allElementsBoundByIndex.map { "\($0.identifier):\($0.label)" }
            let buttons = app.buttons.allElementsBoundByIndex.map { "\($0.identifier):\($0.label)" }
            NSLog("[CrossPlatformSyncTests] Nav bars: %@", navBars)
            NSLog("[CrossPlatformSyncTests] Buttons: %@", buttons)
            XCTFail("New Task button should exist. Nav bars: \(navBars), Buttons: \(buttons)")
        }
        newTaskButton.tap()
        sleep(1)

        // Verify CreateTaskView opened.
        let newTaskNav = app.navigationBars["New Task"]
        XCTAssertTrue(newTaskNav.waitForExistence(timeout: 3), "New Task view should open")

        // Enter task title.
        let titleField = app.textFields["Task Title"]
        XCTAssertTrue(titleField.waitForExistence(timeout: 2), "Title field should exist")
        titleField.tap()
        titleField.typeText("UI Created Task")

        // Tap Create.
        let createButton = app.buttons["Create"]
        XCTAssertTrue(createButton.waitForExistence(timeout: 2), "Create button should exist")
        XCTAssertTrue(createButton.isEnabled, "Create button should be enabled after entering title")
        createButton.tap()

        // Wait for task creation and BackgroundSyncService.fullSync() to write CRDT files.
        sleep(15)

        XCTAssertEqual(app.state, .runningForeground, "App should still be running after task creation")
    }

    // MARK: - Encrypted storage

    /// Passphrase shared with `packages/desktop/e2e/ios-encrypted-sd-sync.spec.ts`
    private static let encryptedPassphrase = "e2e-passphrase-ios"

    /// Launch with `--encrypted-test-data`: TestDataSetup creates an encrypted SD (or attaches and unlocks the one the
    /// host placed at E2E_SD_PATH), creates projects, folders and notes in it and
    /// writes `<E2E_SD_PATH>.e2e.json` beside it.
    private func runEncryptedTestDataSetup(passphrase: String = encryptedPassphrase) {
        let app = XCUIApplication()
        app.launchArguments = ["--create-test-data", "--encrypted-test-data", "--e2e-passphrase=\(passphrase)"]
        // `xcodebuild` passes TEST_RUNNER_E2E_SD_PATH to this process as E2E_SD_PATH
        if let path = ProcessInfo.processInfo.environment["E2E_SD_PATH"], !path.isEmpty {
            app.launchArguments.append("--encrypted-sd-path=\(path)")
        }
        app.launch()
        // Argon2id key derivation, CRDT creation and fullSync(), as in testCreateTestDataForDesktopSync
        sleep(60)
        XCTAssertEqual(app.state, .runningForeground, "App should still be running after encrypted test data creation")
    }

    /// iOS creates an encrypted SD. The host scans it for plaintext and opens it on desktop.
    func testCreateEncryptedTestDataForDesktopSync() throws {
        runEncryptedTestDataSetup()
    }

    /// The host copied a desktop- or admin-CLI-made encrypted SD into the app container. iOS unlocks it with the shared
    /// passphrase, reads it, adds its own items and syncs them back into it.
    func testAttachEncryptedTestDataForDesktopSync() throws {
        runEncryptedTestDataSetup()
    }

    /// The SD was made by `notecove-admin sd-encrypt` (the `admin-made` fixture, whose passphrase is in its manifest)
    func testAttachAdminMadeEncryptedTestDataForDesktopSync() throws {
        runEncryptedTestDataSetup(passphrase: "ios sd fixture passphrase")
    }
}
