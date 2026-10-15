import XCTest

/// Sidebar navigation labels. Fixture: `--create-test-data` (see `AccessibilityFixtureTestCase`).
final class AccessibilityB1NavigationTests: AccessibilityFixtureTestCase {

    func testFolderExpandButtonHasAccessibilityLabel() throws {
        goToSidebar()
        // The test data has a "Work" folder containing "Reports", so an expandable row exists.
        let expand = app.buttons.matching(
            NSPredicate(format: "label == 'Expand folder' OR label == 'Collapse folder'")
        ).firstMatch
        XCTAssertTrue(expand.waitForExistence(timeout: 15), "Folder expand/collapse button has no label")
    }

    func testCreateFolderButtonHasAccessibilityLabel() throws {
        goToSidebar()
        // Label is "New folder or storage" (button creates both folders and SDs)
        assertButton("New folder or storage", "sidebar toolbar")
    }

    func testSidebarCollapseButtonsHaveLabels() throws {
        goToSidebar()
        let collapse = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Collapse '")).firstMatch
        XCTAssertTrue(collapse.waitForExistence(timeout: 10), "Sidebar section collapse button has no label")
    }
}
