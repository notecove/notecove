import XCTest

/// Captures screenshots for the website by navigating through the app.
/// Run with: xcodebuild test -project NoteCove.xcodeproj -scheme NoteCove
///   -destination 'platform=iOS Simulator,name=iPhone 17,OS=27.0'
///   -only-testing:NoteCoveUITests/ScreenshotCapture
final class ScreenshotCapture: XCTestCase {

    private var app: XCUIApplication!
    private let outputDir = "/tmp/ios-screenshots"

    override func setUp() {
        super.setUp()
        continueAfterFailure = true

        // Create output directory
        try? FileManager.default.createDirectory(
            atPath: outputDir,
            withIntermediateDirectories: true
        )

        app = XCUIApplication()
        app.launchArguments = ["--create-test-data"]
        app.launch()

        // Wait for content to load
        sleep(5)
    }

    func testCaptureNoteList() {
        // The app should show the note list with real content
        let screenshot = app.screenshot()
        save(screenshot, name: "ios-note-list")
    }

    func testCaptureNoteEditor() {
        // Tap on a note to open it — try the first cell
        let cells = app.cells
        guard cells.count > 0 else {
            XCTFail("No note cells found")
            return
        }

        // Tap the first cell
        cells.element(boundBy: 0).tap()
        sleep(3)

        // Check if editor loaded or shows error
        let screenshot = app.screenshot()
        save(screenshot, name: "ios-note-editor")
    }

    func testCaptureSearch() {
        // Try to find and tap the search bar
        let searchField = app.searchFields.firstMatch
        if searchField.waitForExistence(timeout: 5) {
            searchField.tap()
            sleep(1)
            searchField.typeText("packing")
            sleep(2)

            // Dismiss keyboard by tapping search button
            app.keyboards.buttons["Search"].tap()
            sleep(1)

            let screenshot = app.screenshot()
            save(screenshot, name: "ios-search")
        }
    }

    // MARK: - Helpers

    private func save(_ screenshot: XCUIScreenshot, name: String) {
        let path = "\(outputDir)/\(name).png"
        let data = screenshot.pngRepresentation
        FileManager.default.createFile(atPath: path, contents: data)
        NSLog("[ScreenshotCapture] Saved: \(path) (\(data.count) bytes)")
    }
}
