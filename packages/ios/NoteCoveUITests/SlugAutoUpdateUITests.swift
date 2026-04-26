import XCTest

/// Tests that the slug prefix auto-updates correctly as the project name is typed,
/// and that manually editing the slug locks it against further auto-updates.
///
/// These tests catch the SwiftUI state-batching bug where the slug gets locked
/// to the first character typed (e.g. "I" for "Inbox" instead of "INBO").
final class SlugAutoUpdateUITests: XCTestCase {

    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    // MARK: - Helpers

    private func launchAndOpenCreateProject() throws -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["--reset-state", "--test-onboarding-local-sd"]
        app.launch()

        try completeOnboarding(app: app)
        navigateToSidebar(app: app)

        let projectsButton = app.buttons["Projects_All"].isHittable
            ? app.buttons["Projects_All"]
            : app.buttons.matching(NSPredicate(format: "label CONTAINS[c] %@", "Projects")).firstMatch
        guard projectsButton.waitForExistence(timeout: 5) else {
            throw XCTSkip("Projects navigation not found")
        }
        projectsButton.tap()

        // Button label changed from "Add" to "Create Project" — try both
        let createProjectButton = app.navigationBars["Projects"].buttons["Create Project"]
        let addProjectButton = app.navigationBars["Projects"].buttons["Add"]
        if createProjectButton.waitForExistence(timeout: 5) {
            createProjectButton.tap()
        } else if addProjectButton.exists {
            addProjectButton.tap()
        } else {
            // Last-resort fallback
            let fallback = app.navigationBars.buttons.matching(
                NSPredicate(format: "label == 'Add' OR label == 'Create Project'")
            ).firstMatch
            guard fallback.waitForExistence(timeout: 3) else {
                XCTFail("Add/Create Project button not found in Projects toolbar")
                return app
            }
            fallback.tap()
        }

        return app
    }

    // MARK: - Tests

    /// Typing a multi-character name should produce a slug from all characters,
    /// not just the first character typed.
    ///
    /// Bug: SwiftUI state batching caused onChange(of: slugPrefix) to fire with
    /// isUpdatingSlugProgrammatically=false, locking the slug to the first char's slug.
    func testSlugAutoUpdatesAsNameIsTyped() throws {
        let app = try launchAndOpenCreateProject()

        let projectNameField = app.textFields["ProjectNameField"]
        guard projectNameField.waitForExistence(timeout: 5) else {
            XCTFail("ProjectNameField not found in New Project form")
            return
        }

        // Type character by character to trigger the onChange chain
        projectNameField.tap()
        projectNameField.typeText("Inbox")

        // Give SwiftUI a moment to propagate the final onChange
        Thread.sleep(forTimeInterval: 0.5)

        let slugField = app.textFields["SlugPrefixField"]
        guard slugField.waitForExistence(timeout: 3) else {
            XCTFail("SlugPrefixField not found")
            return
        }

        let slugValue = slugField.value as? String ?? ""
        XCTAssertEqual(
            slugValue, "INBO",
            "Expected slug 'INBO' from name 'Inbox', got '\(slugValue)'. " +
            "This indicates the slug locked after the first character was typed."
        )
    }

    /// Multi-word names should use first letter of each word.
    func testSlugAutoUpdatesForMultiWordName() throws {
        let app = try launchAndOpenCreateProject()

        let projectNameField = app.textFields["ProjectNameField"]
        guard projectNameField.waitForExistence(timeout: 5) else {
            XCTFail("ProjectNameField not found")
            return
        }

        projectNameField.tap()
        projectNameField.typeText("My Project")
        Thread.sleep(forTimeInterval: 0.5)

        let slugField = app.textFields["SlugPrefixField"]
        guard slugField.waitForExistence(timeout: 3) else {
            XCTFail("SlugPrefixField not found")
            return
        }

        let slugValue = slugField.value as? String ?? ""
        XCTAssertEqual(
            slugValue, "MP",
            "Expected slug 'MP' from name 'My Project', got '\(slugValue)'"
        )
    }

    /// After the user manually edits the slug field, changing the name
    /// should NOT overwrite the manually set slug.
    func testManualSlugEditPreventsAutoUpdate() throws {
        let app = try launchAndOpenCreateProject()

        let projectNameField = app.textFields["ProjectNameField"]
        guard projectNameField.waitForExistence(timeout: 5) else {
            XCTFail("ProjectNameField not found")
            return
        }

        // Type a name first
        projectNameField.tap()
        projectNameField.typeText("Alpha")
        Thread.sleep(forTimeInterval: 0.5)

        // Manually edit the slug field
        let slugField = app.textFields["SlugPrefixField"]
        guard slugField.waitForExistence(timeout: 3) else {
            XCTFail("SlugPrefixField not found")
            return
        }
        slugField.tap()
        // Select all and replace
        slugField.press(forDuration: 1.0)
        app.menuItems["Select All"].tap()
        slugField.typeText("CUSTOM")
        Thread.sleep(forTimeInterval: 0.3)

        // Now change the name — slug should NOT auto-update
        projectNameField.tap()
        projectNameField.typeText(" Renamed")
        Thread.sleep(forTimeInterval: 0.5)

        let slugValue = slugField.value as? String ?? ""
        XCTAssertEqual(
            slugValue, "CUSTOM",
            "Expected slug to stay 'CUSTOM' after manual edit, got '\(slugValue)'"
        )
    }
}
