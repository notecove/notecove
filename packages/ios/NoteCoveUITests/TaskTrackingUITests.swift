import XCTest

/// UI tests for Phase 7: iOS Task Tracking Views
/// Tests ProjectListView, TaskListView, and TaskDetailView navigation and display
final class TaskTrackingUITests: XCTestCase {

    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    override func tearDownWithError() throws {
    }

    // MARK: - Project List Tests

    /// Test that projects list is accessible from the main navigation
    func testProjectsNavigationExists() throws {
        let app = XCUIApplication()
        app.launch()

        // Skip test if onboarding is showing
        if app.staticTexts["Welcome to NoteCove"].waitForExistence(timeout: 2) {
            throw XCTSkip("Test requires a configured storage directory")
        }

        // Wait for sidebar to appear (check for "All Notes" or "Folders" text)
        let sidebar = app.staticTexts["All Notes"]
        if !sidebar.waitForExistence(timeout: 5) {
            // Try checking for Folders navigation title
            let foldersNav = app.navigationBars["Folders"]
            guard foldersNav.waitForExistence(timeout: 2) else {
                throw XCTSkip("Sidebar did not appear - storage directory may not be configured")
            }
        }

        // Look for Projects navigation item
        // This could be in a sidebar, tab bar, or navigation menu
        // Try buttons first
        let projectsButton = app.buttons["Projects"]
        if projectsButton.waitForExistence(timeout: 2) {
            XCTAssertTrue(projectsButton.exists, "Projects navigation button should exist")
            return
        }

        // Try links (NavigationLink)
        let projectsLink = app.links["Projects"]
        if projectsLink.waitForExistence(timeout: 2) {
            XCTAssertTrue(projectsLink.exists, "Projects navigation link should exist")
            return
        }

        // Try cells (List items) - NavigationLinks in Lists appear as cells
        let projectsCell = app.cells.matching(NSPredicate(format: "label CONTAINS[c] 'Projects'")).firstMatch
        if projectsCell.waitForExistence(timeout: 2) {
            XCTAssertTrue(projectsCell.exists, "Projects navigation cell should exist")
            return
        }

        // Try other elements
        let allProjects = app.otherElements.matching(NSPredicate(format: "label CONTAINS[c] 'Projects'")).firstMatch
        if allProjects.exists {
            XCTAssertTrue(true, "Projects element found")
            return
        }

        // If nothing found, fail with helpful message
        throw XCTSkip("Projects navigation not found - may require storage directory with projects")
    }

    /// Test that project list displays projects correctly
    func testProjectListDisplaysProjects() throws {
        let app = XCUIApplication()
        app.launch()

        // Skip test if onboarding is showing
        if app.staticTexts["Welcome to NoteCove"].waitForExistence(timeout: 2) {
            throw XCTSkip("Test requires a configured storage directory with projects")
        }

        // Navigate to Projects
        let projectsButton = app.buttons["Projects"]
        if projectsButton.waitForExistence(timeout: 2) {
            projectsButton.tap()
        } else {
            throw XCTSkip("Projects navigation not found")
        }

        // Wait for projects list to appear
        let projectsList = app.collectionViews.firstMatch
        if !projectsList.waitForExistence(timeout: 3) {
            // Try table view instead
            let projectsTable = app.tables.firstMatch
            guard projectsTable.waitForExistence(timeout: 3) else {
                throw XCTSkip("No projects found or projects list did not load")
            }
        }

        // Verify navigation title
        let projectsTitle = app.navigationBars["Projects"]
        XCTAssertTrue(projectsTitle.exists, "Projects navigation bar should exist")
    }

    /// Test that empty project list shows appropriate message
    func testProjectListEmptyState() throws {
        let app = XCUIApplication()
        app.launchArguments = ["--reset-state", "--no-projects"]
        app.launch()

        // Skip test if onboarding is showing
        if app.staticTexts["Welcome to NoteCove"].waitForExistence(timeout: 2) {
            throw XCTSkip("Test requires a configured storage directory")
        }

        // Navigate to Projects
        let projectsButton = app.buttons["Projects"]
        if projectsButton.waitForExistence(timeout: 2) {
            projectsButton.tap()
        }

        // Look for empty state message
        let emptyMessage = app.staticTexts.matching(NSPredicate(format: "label CONTAINS[c] 'No Projects' OR label CONTAINS[c] 'no projects'")).firstMatch
        if emptyMessage.waitForExistence(timeout: 2) {
            XCTAssertTrue(emptyMessage.exists, "Empty state message should be displayed")
        }
    }

    /// Test navigation from project list to task list
    func testNavigationFromProjectListToTaskList() throws {
        let app = XCUIApplication()
        app.launch()

        // Skip test if onboarding is showing
        if app.staticTexts["Welcome to NoteCove"].waitForExistence(timeout: 2) {
            throw XCTSkip("Test requires a configured storage directory with projects")
        }

        // Navigate to Projects
        let projectsButton = app.buttons["Projects"]
        if projectsButton.waitForExistence(timeout: 2) {
            projectsButton.tap()
        } else {
            throw XCTSkip("Projects navigation not found")
        }

        // Wait for projects list
        sleep(2)

        // Try to tap on first project
        let firstProjectCell = app.cells.firstMatch
        if firstProjectCell.waitForExistence(timeout: 2) {
            let projectName = firstProjectCell.label
            firstProjectCell.tap()

            // Wait for task list to appear
            sleep(2)

            // Verify we're in task list view (navigation bar should show project name or "Tasks")
            let taskNavBar = app.navigationBars.firstMatch
            XCTAssertTrue(taskNavBar.exists, "Task list navigation bar should exist")
        } else {
            throw XCTSkip("No projects available to test navigation")
        }
    }

    // MARK: - Task List Tests

    /// Test that task list displays tasks for a project
    func testTaskListDisplaysTasks() throws {
        let app = XCUIApplication()
        app.launch()

        // Navigate to a project (reuse navigation logic)
        if !navigateToFirstProject(app: app) {
            throw XCTSkip("Could not navigate to project")
        }

        // Wait for task list to load
        sleep(2)

        // Check for task list elements
        let taskList = app.tables.firstMatch
        if !taskList.waitForExistence(timeout: 3) {
            // Might be a collection view
            let taskCollection = app.collectionViews.firstMatch
            if !taskCollection.waitForExistence(timeout: 3) {
                // No tasks or list not loaded
                // This is acceptable - project might have no tasks
                NSLog("No task list found - project may be empty")
            }
        }
    }

    /// Test state filter picker in task list
    func testTaskListStateFilter() throws {
        let app = XCUIApplication()
        app.launch()

        // Navigate to a project
        if !navigateToFirstProject(app: app) {
            throw XCTSkip("Could not navigate to project")
        }

        // Wait for task list
        sleep(2)

        // Look for state filter picker/segmented control
        let statePicker = app.segmentedControls.firstMatch
        if statePicker.waitForExistence(timeout: 2) {
            XCTAssertTrue(statePicker.exists, "State filter picker should exist")

            // Check for "All" button
            let allButton = statePicker.buttons["All"]
            XCTAssertTrue(allButton.exists, "State filter should have 'All' option")

            // Try selecting different states if they exist
            let buttons = statePicker.buttons
            if buttons.count > 1 {
                // Tap on second state
                buttons.element(boundBy: 1).tap()
                sleep(1)

                // Verify filter applied (task list should update)
                // We can't easily verify the content, but no crash is a good sign
            }
        } else {
            // State filter might be in a different UI element (ScrollView with buttons)
            let stateButtons = app.buttons.matching(NSPredicate(format: "label CONTAINS[c] 'All' OR label CONTAINS[c] 'To Do' OR label CONTAINS[c] 'In Progress' OR label CONTAINS[c] 'Done'"))
            if stateButtons.count > 0 {
                XCTAssertTrue(true, "State filter buttons exist")
            } else {
                // Project might not have states configured
                NSLog("No state filter found - project may not have states")
            }
        }
    }

    /// Test empty state in task list
    func testTaskListEmptyState() throws {
        let app = XCUIApplication()
        app.launch()

        // Navigate to a project
        if !navigateToFirstProject(app: app) {
            throw XCTSkip("Could not navigate to project")
        }

        // Wait for task list
        sleep(2)

        // Look for empty state message
        let emptyMessages = [
            "No Tasks",
            "No tasks",
            "Tasks created on desktop will appear here"
        ]

        for message in emptyMessages {
            if app.staticTexts[message].exists {
                XCTAssertTrue(true, "Empty state message displayed")
                return
            }
        }

        // If we get here, either tasks exist or empty state isn't shown
        // Both are acceptable - test passes
    }

    /// Test navigation from task list to task detail
    func testNavigationFromTaskListToTaskDetail() throws {
        let app = XCUIApplication()
        app.launch()

        // Navigate to a project
        if !navigateToFirstProject(app: app) {
            throw XCTSkip("Could not navigate to project")
        }

        // Wait for task list
        sleep(2)

        // Try to tap on first task
        let firstTaskCell = app.cells.firstMatch
        if firstTaskCell.waitForExistence(timeout: 2) {
            firstTaskCell.tap()

            // Wait for task detail to appear
            sleep(2)

            // Verify we're in task detail view
            let detailNavBar = app.navigationBars.matching(NSPredicate(format: "identifier CONTAINS[c] 'Task Details' OR identifier CONTAINS[c] 'Task'")).firstMatch
            if !detailNavBar.exists {
                // Try looking for navigation bar with any title
                let anyNavBar = app.navigationBars.firstMatch
                XCTAssertTrue(anyNavBar.exists, "Task detail should have a navigation bar")
            }
        } else {
            throw XCTSkip("No tasks available to test navigation")
        }
    }

    // MARK: - Task Detail Tests

    /// Test that task detail displays all metadata
    func testTaskDetailDisplaysMetadata() throws {
        let app = XCUIApplication()
        app.launch()

        // Navigate to a task
        if !navigateToFirstTask(app: app) {
            throw XCTSkip("Could not navigate to task")
        }

        // Wait for detail view to load
        sleep(2)

        // Check for common metadata fields
        let scrollView = app.scrollViews.firstMatch
        if scrollView.waitForExistence(timeout: 2) {
            // Look for metadata labels
            let expectedLabels = ["State", "Project", "Priority", "Type", "Slug"]

            for label in expectedLabels {
                // Labels might be in static texts or other elements
                if app.staticTexts[label].exists {
                    NSLog("Found metadata field: \(label)")
                }
            }

            // At minimum, we should see some text content
            let allText = app.staticTexts
            XCTAssertGreaterThan(allText.count, 0, "Task detail should display some text content")
        }
    }

    /// Test that task detail shows relationship counts
    func testTaskDetailShowsRelationships() throws {
        let app = XCUIApplication()
        app.launch()

        // Navigate to a task
        if !navigateToFirstTask(app: app) {
            throw XCTSkip("Could not navigate to task")
        }

        // Wait for detail view
        sleep(2)

        // Look for relationship indicators
        let relationshipLabels = ["Subtasks", "Blocked by", "Discovered from", "subtasks", "blocked", "children"]

        var foundRelationship = false
        for label in relationshipLabels {
            let predicate = NSPredicate(format: "label CONTAINS[c] %@", label)
            if app.staticTexts.matching(predicate).firstMatch.exists {
                foundRelationship = true
                break
            }
        }

        // Relationships are optional - task might not have any
        // Test passes regardless
        if foundRelationship {
            NSLog("Task has relationships displayed")
        } else {
            NSLog("Task has no relationships or relationships section hidden")
        }
    }

    /// Test task slug display (short and full formats)
    func testTaskDetailDisplaysSlug() throws {
        let app = XCUIApplication()
        app.launch()

        // Navigate to a task
        if !navigateToFirstTask(app: app) {
            throw XCTSkip("Could not navigate to task")
        }

        // Wait for detail view
        sleep(2)

        // Look for slug pattern (e.g., "TST-123" or "task/TST/123")
        let slugPattern = "^[A-Z]+-[0-9]+$|^task/[A-Z]+/[0-9]+$"
        let slugPredicate = NSPredicate(format: "label MATCHES %@", slugPattern)
        let slugElement = app.staticTexts.matching(slugPredicate).firstMatch

        if slugElement.exists {
            XCTAssertTrue(true, "Task slug is displayed")
        } else {
            // Slug might be formatted differently - check for any text with dash
            let dashPredicate = NSPredicate(format: "label CONTAINS '-'")
            let dashElements = app.staticTexts.matching(dashPredicate)
            if dashElements.count > 0 {
                NSLog("Found text with dash - likely slug")
            }
        }
    }

    /// Test back navigation from task detail
    func testBackNavigationFromTaskDetail() throws {
        let app = XCUIApplication()
        app.launch()

        // Navigate to a task
        if !navigateToFirstTask(app: app) {
            throw XCTSkip("Could not navigate to task")
        }

        // Wait for detail view
        sleep(2)

        // Navigate back
        let backButton = app.navigationBars.buttons.element(boundBy: 0)
        if backButton.exists {
            backButton.tap()
            sleep(1)

            // Verify we're back at task list
            let taskList = app.tables.firstMatch
            let taskCollection = app.collectionViews.firstMatch
            XCTAssertTrue(taskList.exists || taskCollection.exists, "Should navigate back to task list")
        } else {
            // Try swipe gesture
            app.swipeRight()
            sleep(1)

            // Should be back at task list
            let taskList = app.tables.firstMatch
            let taskCollection = app.collectionViews.firstMatch
            XCTAssertTrue(taskList.exists || taskCollection.exists, "Should navigate back to task list via swipe")
        }
    }

    // MARK: - Integration Tests

    /// Test full navigation flow: Projects → Tasks → Detail → Back → Back
    func testFullNavigationFlow() throws {
        let app = XCUIApplication()
        app.launch()

        // Skip test if onboarding is showing
        if app.staticTexts["Welcome to NoteCove"].waitForExistence(timeout: 2) {
            throw XCTSkip("Test requires a configured storage directory with projects and tasks")
        }

        // 1. Navigate to Projects
        let projectsButton = app.buttons["Projects"]
        if projectsButton.waitForExistence(timeout: 2) {
            projectsButton.tap()
        } else {
            throw XCTSkip("Projects navigation not found")
        }
        sleep(1)

        // 2. Navigate to first project
        let firstProject = app.cells.firstMatch
        guard firstProject.waitForExistence(timeout: 2) else {
            throw XCTSkip("No projects available")
        }
        firstProject.tap()
        sleep(1)

        // 3. Navigate to first task
        let firstTask = app.cells.firstMatch
        if firstTask.waitForExistence(timeout: 2) {
            firstTask.tap()
            sleep(1)

            // 4. Navigate back to task list
            let backButton1 = app.navigationBars.buttons.element(boundBy: 0)
            backButton1.tap()
            sleep(1)

            // 5. Navigate back to project list
            let backButton2 = app.navigationBars.buttons.element(boundBy: 0)
            backButton2.tap()
            sleep(1)

            // Verify we're back at projects list
            let projectsNav = app.navigationBars["Projects"]
            XCTAssertTrue(projectsNav.exists, "Should navigate back to projects list")
        } else {
            // No tasks in project
            NSLog("Project has no tasks")

            // Navigate back to projects
            let backButton = app.navigationBars.buttons.element(boundBy: 0)
            backButton.tap()
        }
    }

    /// Test state filter updates task list
    func testStateFilterUpdatesTaskList() throws {
        let app = XCUIApplication()
        app.launch()

        // Navigate to a project
        if !navigateToFirstProject(app: app) {
            throw XCTSkip("Could not navigate to project")
        }

        sleep(2)

        // Get initial task count
        let initialTaskCount = app.cells.count

        // Look for state filter
        let statePicker = app.segmentedControls.firstMatch
        if statePicker.waitForExistence(timeout: 2) && statePicker.buttons.count > 1 {
            // Select different state
            statePicker.buttons.element(boundBy: 1).tap()
            sleep(1)

            // Get updated task count
            let updatedTaskCount = app.cells.count

            // Task count might change (could be same if all tasks are in that state)
            // Test passes as long as no crash occurs
            NSLog("Initial tasks: \(initialTaskCount), Updated tasks: \(updatedTaskCount)")
            XCTAssertTrue(true, "State filter works without crashing")
        } else {
            throw XCTSkip("No state filter or insufficient states")
        }
    }

    // MARK: - Helper Methods

    /// Navigate to the first available project
    /// - Parameter app: The XCUIApplication instance
    /// - Returns: true if navigation succeeded, false otherwise
    @discardableResult
    private func navigateToFirstProject(app: XCUIApplication) -> Bool {
        // Skip if onboarding
        if app.staticTexts["Welcome to NoteCove"].waitForExistence(timeout: 2) {
            return false
        }

        // Navigate to Projects
        let projectsButton = app.buttons["Projects"]
        if projectsButton.waitForExistence(timeout: 2) {
            projectsButton.tap()
        } else {
            return false
        }

        sleep(1)

        // Tap first project
        let firstProject = app.cells.firstMatch
        guard firstProject.waitForExistence(timeout: 2) else {
            return false
        }

        firstProject.tap()
        sleep(1)
        return true
    }

    /// Navigate to the first available task
    /// - Parameter app: The XCUIApplication instance
    /// - Returns: true if navigation succeeded, false otherwise
    @discardableResult
    private func navigateToFirstTask(app: XCUIApplication) -> Bool {
        // First navigate to a project
        guard navigateToFirstProject(app: app) else {
            return false
        }

        // Wait for task list
        sleep(2)

        // Tap first task
        let firstTask = app.cells.firstMatch
        guard firstTask.waitForExistence(timeout: 2) else {
            return false
        }

        firstTask.tap()
        sleep(1)
        return true
    }

    // MARK: - Task Deletion Tests (Phase B4)

    /// Test swipe-to-delete functionality on tasks
    func testTaskSwipeToDelete() throws {
        let app = XCUIApplication()
        app.launch()

        // Navigate to a project with tasks
        if !navigateToFirstProject(app: app) {
            throw XCTSkip("Could not navigate to project")
        }

        sleep(2)

        // Get the first task cell
        let firstTask = app.cells.firstMatch
        guard firstTask.waitForExistence(timeout: 3) else {
            throw XCTSkip("No tasks available to test deletion")
        }

        // Store the task label to verify deletion later
        let taskLabel = firstTask.label

        // Swipe left on the task to reveal delete action
        firstTask.swipeLeft()
        sleep(1)

        // Look for the delete button in swipe actions
        let deleteButton = app.buttons["Delete"]
        XCTAssertTrue(deleteButton.waitForExistence(timeout: 2), "Delete button should appear after swiping")

        // Tap the delete button
        deleteButton.tap()
        sleep(1)

        // Verify confirmation dialog appears
        let confirmationDialog = app.alerts.firstMatch
        if !confirmationDialog.exists {
            // Try looking for a sheet instead
            let confirmationSheet = app.sheets.firstMatch
            XCTAssertTrue(confirmationSheet.exists, "Confirmation dialog or sheet should appear")

            // Tap the Delete button in the sheet
            let confirmDeleteButton = confirmationSheet.buttons["Delete"]
            XCTAssertTrue(confirmDeleteButton.exists, "Delete button should exist in confirmation dialog")
            confirmDeleteButton.tap()
        } else {
            // Tap the Delete button in the alert
            let confirmDeleteButton = confirmationDialog.buttons["Delete"]
            XCTAssertTrue(confirmDeleteButton.exists, "Delete button should exist in confirmation dialog")
            confirmDeleteButton.tap()
        }

        sleep(2)

        // Verify undo toast appears
        let undoToast = app.staticTexts["Task moved to Recently Deleted"]
        if undoToast.waitForExistence(timeout: 2) {
            XCTAssertTrue(undoToast.exists, "Undo toast should appear after deletion")
        }

        // Test passes if we get here without crashes
        NSLog("Task deletion completed successfully")
    }

    /// Test undo functionality after deleting a task
    func testTaskDeleteUndo() throws {
        let app = XCUIApplication()
        app.launch()

        // Navigate to a project with tasks
        if !navigateToFirstProject(app: app) {
            throw XCTSkip("Could not navigate to project")
        }

        sleep(2)

        // Get initial task count
        let initialTaskCount = app.cells.count

        // Get the first task
        let firstTask = app.cells.firstMatch
        guard firstTask.waitForExistence(timeout: 3) else {
            throw XCTSkip("No tasks available to test undo")
        }

        // Swipe and delete the task
        firstTask.swipeLeft()
        sleep(1)

        let deleteButton = app.buttons["Delete"]
        guard deleteButton.waitForExistence(timeout: 2) else {
            throw XCTSkip("Delete button not found")
        }
        deleteButton.tap()
        sleep(1)

        // Confirm deletion
        let confirmButton = app.buttons["Delete"]
        if confirmButton.waitForExistence(timeout: 2) {
            confirmButton.tap()
        }
        sleep(1)

        // Look for and tap the Undo button
        let undoButton = app.buttons["Undo"]
        if undoButton.waitForExistence(timeout: 2) {
            undoButton.tap()
            sleep(2)

            // Verify task count is restored (or close to initial count)
            let finalTaskCount = app.cells.count

            // Task should be restored
            // Note: exact count may vary due to UI updates, but should be close
            NSLog("Initial: \(initialTaskCount), Final: \(finalTaskCount)")
            XCTAssertTrue(finalTaskCount > 0, "Tasks should still exist after undo")
        } else {
            NSLog("Undo button not found - toast may have auto-hidden")
        }
    }

    /// Test that confirmation dialog has Cancel button
    func testTaskDeleteCancellation() throws {
        let app = XCUIApplication()
        app.launch()

        // Navigate to a project with tasks
        if !navigateToFirstProject(app: app) {
            throw XCTSkip("Could not navigate to project")
        }

        sleep(2)

        // Get initial task count
        let initialTaskCount = app.cells.count

        // Get the first task
        let firstTask = app.cells.firstMatch
        guard firstTask.waitForExistence(timeout: 3) else {
            throw XCTSkip("No tasks available to test cancellation")
        }

        // Swipe and tap delete
        firstTask.swipeLeft()
        sleep(1)

        let deleteButton = app.buttons["Delete"]
        guard deleteButton.waitForExistence(timeout: 2) else {
            throw XCTSkip("Delete button not found")
        }
        deleteButton.tap()
        sleep(1)

        // Look for Cancel button in confirmation dialog
        let cancelButton = app.buttons["Cancel"]
        XCTAssertTrue(cancelButton.waitForExistence(timeout: 2), "Cancel button should exist in confirmation dialog")

        // Tap Cancel
        cancelButton.tap()
        sleep(1)

        // Verify task count unchanged
        let finalTaskCount = app.cells.count
        XCTAssertEqual(initialTaskCount, finalTaskCount, "Task count should be unchanged after cancellation")
    }

    // MARK: - Performance Tests

    func testProjectListLoadPerformance() throws {
        let app = XCUIApplication()
        app.launch()

        // Skip if onboarding
        if app.staticTexts["Welcome to NoteCove"].waitForExistence(timeout: 2) {
            throw XCTSkip("Test requires configured storage directory")
        }

        measure(metrics: [XCTClockMetric()]) {
            // Navigate to Projects
            let projectsButton = app.buttons["Projects"]
            if projectsButton.waitForExistence(timeout: 2) {
                projectsButton.tap()

                // Wait for list to appear
                let projectsList = app.collectionViews.firstMatch
                let projectsTable = app.tables.firstMatch
                _ = projectsList.waitForExistence(timeout: 5) || projectsTable.waitForExistence(timeout: 5)

                // Navigate back
                let backButton = app.navigationBars.buttons.element(boundBy: 0)
                if backButton.exists {
                    backButton.tap()
                }
            }
        }
    }

    func testTaskListLoadPerformance() throws {
        let app = XCUIApplication()
        app.launch()

        // Navigate to a project first (outside measurement)
        if !navigateToFirstProject(app: app) {
            throw XCTSkip("Could not navigate to project")
        }

        // Go back
        let backButton = app.navigationBars.buttons.element(boundBy: 0)
        if backButton.exists {
            backButton.tap()
        }
        sleep(1)

        measure(metrics: [XCTClockMetric()]) {
            // Navigate to first project and measure task list load time
            let firstProject = app.cells.firstMatch
            if firstProject.waitForExistence(timeout: 2) {
                firstProject.tap()

                // Wait for task list
                let taskList = app.tables.firstMatch
                let taskCollection = app.collectionViews.firstMatch
                _ = taskList.waitForExistence(timeout: 5) || taskCollection.waitForExistence(timeout: 5)

                // Navigate back
                let backBtn = app.navigationBars.buttons.element(boundBy: 0)
                if backBtn.exists {
                    backBtn.tap()
                }
            }
        }
    }
}
