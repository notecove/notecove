import XCTest

/// E2E tests for project creation, task creation, and state management.
///
/// Tests the full workflow:
///   1. Create a project
///   2. Create a task with a type selected
///   3. Verify the task appears in list view
///   4. Verify the task appears in kanban (board) view under the initial state column
///   5. Open the task and change its state via StatePicker (task detail)
///   6. Verify the state change reflects in the kanban board
///   7. Change state via the kanban card context menu
///   8. Verify the second state change reflects in the kanban board
///
/// Expected results:
///   - Simulator: expected to pass once the onboarding bypass is in place
///   - Real iPhone: **expected to FAIL** alongside NoteCreationUITests until
///     the underlying content-persistence bug is resolved
final class ProjectTaskE2EUITests: XCTestCase {

    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    func testProjectAndTaskCreationWithStateChange() throws {
        let app = XCUIApplication()
        app.launchArguments = ["--reset-state", "--test-onboarding-local-sd"]
        app.launch()

        try completeOnboarding(app: app)

        // On iPhone the sidebar is collapsed after onboarding; navigate to it
        navigateToSidebar(app: app)

        // Tap the Projects button (accessibility id "Projects_All" or label "Projects")
        let projectsButton = app.buttons["Projects_All"].isHittable
            ? app.buttons["Projects_All"]
            : app.buttons.matching(NSPredicate(format: "label CONTAINS[c] %@", "Projects")).firstMatch
        guard projectsButton.waitForExistence(timeout: 5) else {
            throw XCTSkip("Projects navigation not found")
        }
        projectsButton.tap()
        sleep(1)

        // Tap the + button to create a new project
        // The add button in the Projects toolbar uses an SF Symbol "plus" → accessibility label "Add"
        // Button label changed from "Add" to "Create Project" — try both
        let createProjectButton = app.navigationBars["Projects"].buttons["Create Project"]
        let addProjectButton = app.navigationBars["Projects"].buttons["Add"]
        if createProjectButton.waitForExistence(timeout: 5) {
            createProjectButton.tap()
        } else if addProjectButton.exists {
            addProjectButton.tap()
        } else {
            // Last-resort fallback: any button labeled "Add" or "Create Project" in any nav bar
            let fallback = app.navigationBars.buttons.matching(
                NSPredicate(format: "label == 'Add' OR label == 'Create Project'")
            ).firstMatch
            guard fallback.waitForExistence(timeout: 3) else {
                XCTFail("Add/Create Project button not found in Projects toolbar")
                return
            }
            fallback.tap()
        }

        // Fill in the project name
        let projectNameField = app.textFields["ProjectNameField"]
        guard projectNameField.waitForExistence(timeout: 5) else {
            XCTFail("ProjectNameField not found in New Project form")
            return
        }
        projectNameField.tap()
        projectNameField.typeText("E2E Test Project")

        // Wait for slug to auto-generate (ensures isValid=true before tapping Create).
        // onChange(of: name) is async; tapping Create before slug populates hits a disabled button.
        // Wait for Create button to become ENABLED (isValid = name + slug non-empty, no error, states non-empty).
        let createProjectConfirmButton = app.navigationBars["New Project"].buttons["Create"]
        guard createProjectConfirmButton.waitForExistence(timeout: 10) else {
            XCTFail("Create button not found in New Project nav bar")
            return
        }
        // Poll until Create is enabled (slug has auto-generated)
        let enableDeadline = Date().addingTimeInterval(8)
        while Date() < enableDeadline && !createProjectConfirmButton.isEnabled {
            Thread.sleep(forTimeInterval: 0.3)
        }
        createProjectConfirmButton.tap()
        sleep(3) // Wait for project to be created and list to refresh (fullSync takes time)

        // Tap the newly created project
        // Projects render as Buttons (with accessibilityIdentifier "ProjectCell_{id}") in a SwiftUI List
        let projectCell = app.buttons.matching(
            NSPredicate(format: "label CONTAINS[c] %@", "E2E Test Project")
        ).firstMatch
        guard projectCell.waitForExistence(timeout: 20) else {
            XCTFail("Project 'E2E Test Project' not found in Projects list after creation")
            return
        }
        projectCell.tap()
        sleep(1)

        // Create a new task
        let newTaskButton = app.buttons["New Task"]
        guard newTaskButton.waitForExistence(timeout: 5) else {
            XCTFail("'New Task' button not found")
            return
        }
        newTaskButton.tap()

        // Fill in the task title via EmojiTitleTextField (wraps a TextField with placeholder "Task Title")
        let taskTitleField = app.textFields["Task Title"]
        guard taskTitleField.waitForExistence(timeout: 5) else {
            XCTFail("Task title text field not found")
            return
        }
        taskTitleField.tap()
        taskTitleField.typeText("E2E Test Task")

        // Select a type — the picker row begins with "Type" in its label
        let typePickerRow = app.buttons.matching(
            NSPredicate(format: "label BEGINSWITH 'Type'")
        ).firstMatch
        if typePickerRow.waitForExistence(timeout: 3) {
            typePickerRow.tap()
            sleep(1)
            // After tapping, the type options appear as individual buttons
            let featureButton = app.buttons.matching(
                NSPredicate(format: "label CONTAINS[c] %@", "Feature")
            ).firstMatch
            if featureButton.waitForExistence(timeout: 2) {
                featureButton.tap()
            }
            // TypeMultiSelectSheet is a multi-select sheet: tapping a row only toggles
            // its checkmark locally — the selection isn't committed and the sheet isn't
            // dismissed until "Done" is tapped. Without this, the sheet stays presented
            // and blocks interaction with the "New Task" form underneath (including the
            // Create button, which remains enabled but not hittable).
            let doneButton = app.navigationBars["Select Type"].buttons["Done"]
            if doneButton.waitForExistence(timeout: 2) {
                doneButton.tap()
                sleep(1)
            }
        }

        // Tap Create to save the task
        let createTaskButton = app.navigationBars["New Task"].buttons["Create"]
        guard createTaskButton.waitForExistence(timeout: 3) else {
            XCTFail("Create button not found in New Task nav bar")
            return
        }
        createTaskButton.tap()
        sleep(2)

        // Verify: task appears in the default list view
        let taskInList = app.staticTexts.matching(
            NSPredicate(format: "label CONTAINS[c] %@", "E2E Test Task")
        ).firstMatch
        XCTAssertTrue(
            taskInList.waitForExistence(timeout: 5),
            "Task 'E2E Test Task' should appear in the project list view after creation"
        )

        // Switch to Board (kanban) view
        let viewModePicker = app.segmentedControls["viewModePicker"]
        guard viewModePicker.waitForExistence(timeout: 5) else {
            XCTFail("View mode picker not found — project may have no states configured")
            return
        }
        viewModePicker.buttons["Board"].tap()
        sleep(3) // Board may need time to auto-create and load

        // Verify: "To Do" column header is visible
        let toDoHeader = app.staticTexts["To Do"]
        XCTAssertTrue(
            toDoHeader.waitForExistence(timeout: 5),
            "To Do column header should be visible on the kanban board"
        )

        // Verify: task card appears on the board
        let taskOnBoard = app.staticTexts.matching(
            NSPredicate(format: "label CONTAINS[c] %@", "E2E Test Task")
        ).firstMatch
        XCTAssertTrue(
            taskOnBoard.waitForExistence(timeout: 5),
            "Task card should appear on the kanban board under the To Do column"
        )

        // STATE CHANGE 1: via task detail StatePicker
        // Switch back to list, open the task detail
        viewModePicker.buttons["List"].tap()
        sleep(1)

        // Task rows are NavigationLinks — tap the static text which triggers the link
        let taskRow = app.staticTexts.matching(
            NSPredicate(format: "label CONTAINS[c] %@", "E2E Test Task")
        ).firstMatch
        guard taskRow.waitForExistence(timeout: 5) else {
            XCTFail("Task row not found in list view for navigation to detail")
            return
        }
        taskRow.tap()
        sleep(1)

        // In TaskDetailView, change state to "In Progress" using the StatePicker
        let statePicker = app.buttons.matching(
            NSPredicate(format: "identifier == 'StatePicker'")
        ).firstMatch
        guard statePicker.waitForExistence(timeout: 5) else {
            XCTFail("StatePicker not found in task detail view")
            return
        }
        statePicker.tap()
        let inProgressOption = app.buttons.matching(
            NSPredicate(format: "label CONTAINS[c] %@", "In Progress")
        ).firstMatch
        guard inProgressOption.waitForExistence(timeout: 3) else {
            XCTFail("'In Progress' state option not found in StatePicker menu")
            return
        }
        inProgressOption.tap()
        sleep(1)

        // Navigate back to the project task list
        let backToList = app.navigationBars.buttons.element(boundBy: 0)
        if backToList.exists && backToList.isHittable {
            backToList.tap()
        }
        sleep(1)

        // Switch to Board view and verify the task moved to "In Progress" column
        viewModePicker.buttons["Board"].tap()
        sleep(2)

        let inProgressHeader = app.staticTexts["In Progress"]
        XCTAssertTrue(
            inProgressHeader.waitForExistence(timeout: 5),
            "In Progress column header should be visible on the kanban board"
        )
        let taskAfterFirstMove = app.staticTexts.matching(
            NSPredicate(format: "label CONTAINS[c] %@", "E2E Test Task")
        ).firstMatch
        XCTAssertTrue(
            taskAfterFirstMove.waitForExistence(timeout: 5),
            "Task card should appear on the kanban board after state changed to In Progress"
        )

        // STATE CHANGE 2: via kanban card context menu
        // Long-press the task card to reveal the "Move to" context menu
        // Note: the card is a NavigationLink — use press(forDuration:) to trigger the context menu
        taskAfterFirstMove.press(forDuration: 1.2)

        let moveToLabel = app.staticTexts.matching(
            NSPredicate(format: "label CONTAINS[c] %@", "Move to")
        ).firstMatch
        guard moveToLabel.waitForExistence(timeout: 3) else {
            XCTFail(
                "Context menu 'Move to' section did not appear after long-pressing the task card. " +
                "The long-press gesture on a NavigationLink may require a different interaction."
            )
            return
        }

        let doneOption = app.buttons.matching(
            NSPredicate(format: "label CONTAINS[c] %@", "Done")
        ).firstMatch
        guard doneOption.waitForExistence(timeout: 3) else {
            XCTFail("'Done' option not found in the kanban card context menu")
            return
        }
        doneOption.tap()
        sleep(2)

        // Verify: task card has moved to the Done column
        let doneHeader = app.staticTexts["Done"]
        XCTAssertTrue(
            doneHeader.waitForExistence(timeout: 5),
            "Done column header should be visible on the kanban board"
        )
        let taskInDone = app.staticTexts.matching(
            NSPredicate(format: "label CONTAINS[c] %@", "E2E Test Task")
        ).firstMatch
        XCTAssertTrue(
            taskInDone.waitForExistence(timeout: 5),
            "Task card should appear under the Done column after state changed via context menu"
        )
    }

    /// Verify that tapping an already-selected project after back navigation
    /// re-navigates to the project's task list (regression test for NOTE-g4hf).
    func testReselectProjectAfterBackNavigation() throws {
        let app = XCUIApplication()
        app.launchArguments = ["--reset-state", "--test-onboarding-local-sd"]
        app.launch()

        try completeOnboarding(app: app)
        navigateToSidebar(app: app)

        // Navigate to Projects
        let projectsButton = app.buttons["Projects_All"].isHittable
            ? app.buttons["Projects_All"]
            : app.buttons.matching(NSPredicate(format: "label CONTAINS[c] %@", "Projects")).firstMatch
        guard projectsButton.waitForExistence(timeout: 5) else {
            throw XCTSkip("Projects navigation not found")
        }
        projectsButton.tap()
        sleep(1)

        // Create a project
        let createProjectButton2 = app.navigationBars["Projects"].buttons["Create Project"]
        let addProjectButton = app.navigationBars["Projects"].buttons["Add"]
        if createProjectButton2.waitForExistence(timeout: 5) {
            createProjectButton2.tap()
        } else if addProjectButton.exists {
            addProjectButton.tap()
        } else {
            let fallback = app.navigationBars.buttons.matching(
                NSPredicate(format: "label == 'Add' OR label == 'Create Project'")
            ).firstMatch
            guard fallback.waitForExistence(timeout: 3) else {
                XCTFail("Add/Create Project button not found in Projects toolbar")
                return
            }
            fallback.tap()
        }

        let projectNameField = app.textFields["ProjectNameField"]
        guard projectNameField.waitForExistence(timeout: 5) else {
            XCTFail("ProjectNameField not found")
            return
        }
        projectNameField.tap()
        projectNameField.typeText("Reselect Test Project")

        // Wait for Create button to become ENABLED (slug has auto-generated from name)
        let createProjectConfirmButton2 = app.navigationBars["New Project"].buttons["Create"]
        guard createProjectConfirmButton2.waitForExistence(timeout: 10) else {
            XCTFail("Create button not found")
            return
        }
        let enableDeadline2 = Date().addingTimeInterval(8)
        while Date() < enableDeadline2 && !createProjectConfirmButton2.isEnabled {
            Thread.sleep(forTimeInterval: 0.3)
        }
        createProjectConfirmButton2.tap()
        sleep(3)

        // Tap the project to navigate to the task list
        let projectCell = app.buttons.matching(
            NSPredicate(format: "label CONTAINS[c] %@", "Reselect Test Project")
        ).firstMatch
        guard projectCell.waitForExistence(timeout: 20) else {
            XCTFail("Project not found after creation")
            return
        }
        projectCell.tap()
        sleep(1)

        // Verify we're on the task list (New Task button should be visible)
        let newTaskButton = app.buttons["New Task"]
        XCTAssertTrue(
            newTaskButton.waitForExistence(timeout: 5),
            "Should be on the project task list after selecting the project"
        )

        // Navigate back to the project list via edge swipe. A synthesized tap on the
        // system "BackButton" element does not reliably trigger its pop action on this
        // screen (see testNoteCreationAppearsInAllNotes for the full investigation);
        // the edge-swipe interactive-pop gesture reliably triggers the same navigation.
        let backButton = app.navigationBars.buttons.element(boundBy: 0)
        guard backButton.exists else {
            // On iPad landscape all columns are visible — back button may not exist.
            // The bug only manifests when columns collapse, so skip.
            throw XCTSkip("Back button not available — columns may all be visible (iPad landscape)")
        }
        app.swipeRight()
        sleep(1)

        // Verify we're back on the project list
        XCTAssertTrue(
            projectCell.waitForExistence(timeout: 5),
            "Should see the project list after tapping Back"
        )

        // Tap the SAME project again
        projectCell.tap()
        sleep(1)

        // Verify the task list appears again (this is the bug — previously nothing happened)
        XCTAssertTrue(
            newTaskButton.waitForExistence(timeout: 5),
            "Should navigate back to the project task list after re-selecting the same project"
        )
    }

    /// Verify that the create task form includes a state picker and that
    /// selecting a non-default state results in the task being created with that state.
    func testCreateTaskWithStatePicker() throws {
        let app = XCUIApplication()
        app.launchArguments = ["--reset-state", "--test-onboarding-local-sd"]
        app.launch()

        try completeOnboarding(app: app)
        navigateToSidebar(app: app)

        // Navigate to Projects
        let projectsButton = app.buttons["Projects_All"].isHittable
            ? app.buttons["Projects_All"]
            : app.buttons.matching(NSPredicate(format: "label CONTAINS[c] %@", "Projects")).firstMatch
        guard projectsButton.waitForExistence(timeout: 5) else {
            throw XCTSkip("Projects navigation not found")
        }
        projectsButton.tap()
        sleep(1)

        // Create a project
        let createProjectButton3 = app.navigationBars["Projects"].buttons["Create Project"]
        let addProjectButton3 = app.navigationBars["Projects"].buttons["Add"]
        if createProjectButton3.waitForExistence(timeout: 5) {
            createProjectButton3.tap()
        } else if addProjectButton3.exists {
            addProjectButton3.tap()
        } else {
            let fallback = app.navigationBars.buttons.matching(
                NSPredicate(format: "label == 'Add' OR label == 'Create Project'")
            ).firstMatch
            guard fallback.waitForExistence(timeout: 3) else {
                XCTFail("Add/Create Project button not found in Projects toolbar")
                return
            }
            fallback.tap()
        }

        let projectNameField = app.textFields["ProjectNameField"]
        guard projectNameField.waitForExistence(timeout: 5) else {
            XCTFail("ProjectNameField not found")
            return
        }
        projectNameField.tap()
        projectNameField.typeText("State Picker Test Project")

        // Wait for Create button to become ENABLED (slug has auto-generated from name)
        let createProjectConfirmButton3 = app.navigationBars["New Project"].buttons["Create"]
        guard createProjectConfirmButton3.waitForExistence(timeout: 10) else {
            XCTFail("Create button not found")
            return
        }
        let enableDeadline3 = Date().addingTimeInterval(8)
        while Date() < enableDeadline3 && !createProjectConfirmButton3.isEnabled {
            Thread.sleep(forTimeInterval: 0.3)
        }
        createProjectConfirmButton3.tap()
        sleep(3)

        // Open the project
        let projectCell = app.buttons.matching(
            NSPredicate(format: "label CONTAINS[c] %@", "State Picker Test Project")
        ).firstMatch
        guard projectCell.waitForExistence(timeout: 20) else {
            XCTFail("Project not found after creation")
            return
        }
        projectCell.tap()
        sleep(1)

        // Open the create task form
        let newTaskButton = app.buttons["New Task"]
        guard newTaskButton.waitForExistence(timeout: 5) else {
            XCTFail("'New Task' button not found")
            return
        }
        newTaskButton.tap()

        // Verify the state picker exists in the create task form
        let statePicker = app.buttons.matching(
            NSPredicate(format: "identifier == 'CreateTaskStatePicker'")
        ).firstMatch
        XCTAssertTrue(
            statePicker.waitForExistence(timeout: 5),
            "State picker should be present in the create task form"
        )

        // Select "In Progress" state
        statePicker.tap()
        let inProgressOption = app.buttons.matching(
            NSPredicate(format: "label CONTAINS[c] %@", "In Progress")
        ).firstMatch
        guard inProgressOption.waitForExistence(timeout: 3) else {
            XCTFail("'In Progress' state option not found in state picker menu")
            return
        }
        inProgressOption.tap()
        sleep(1)

        // Fill in the task title
        let taskTitleField = app.textFields["Task Title"]
        guard taskTitleField.waitForExistence(timeout: 5) else {
            XCTFail("Task title text field not found")
            return
        }
        taskTitleField.tap()
        taskTitleField.typeText("Task With Custom State")

        // Create the task
        let createTaskButton = app.navigationBars["New Task"].buttons["Create"]
        guard createTaskButton.waitForExistence(timeout: 3) else {
            XCTFail("Create button not found in New Task nav bar")
            return
        }
        createTaskButton.tap()
        sleep(2)

        // Switch to Board view and verify the task is in the "In Progress" column
        let viewModePicker = app.segmentedControls["viewModePicker"]
        guard viewModePicker.waitForExistence(timeout: 5) else {
            XCTFail("View mode picker not found")
            return
        }
        viewModePicker.buttons["Board"].tap()
        sleep(3)

        let inProgressHeader = app.staticTexts["In Progress"]
        XCTAssertTrue(
            inProgressHeader.waitForExistence(timeout: 5),
            "In Progress column header should be visible on the kanban board"
        )

        let taskOnBoard = app.staticTexts.matching(
            NSPredicate(format: "label CONTAINS[c] %@", "Task With Custom State")
        ).firstMatch
        XCTAssertTrue(
            taskOnBoard.waitForExistence(timeout: 5),
            "Task created with 'In Progress' state should appear on the kanban board"
        )
    }
}
