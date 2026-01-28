import XCTest
import JavaScriptCore
@testable import NoteCove

/// Integration tests for Phase 7: iOS Task Tracking Support
/// Tests project and task data flow from CRDT → Database → UI Models
@MainActor
final class TaskTrackingIntegrationTests: XCTestCase {
    var testDatabaseURL: URL!
    var testStorageURL: URL!
    var dbManager: DatabaseManager!
    var crdtManager: CRDTManager!
    var storageManager: StorageDirectoryManager!

    override func setUpWithError() throws {
        // Create temporary database
        let tempDir = FileManager.default.temporaryDirectory
        testDatabaseURL = tempDir.appendingPathComponent("test-task-tracking-\(UUID().uuidString).sqlite")
        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)

        // Create temporary storage directory
        testStorageURL = tempDir.appendingPathComponent("test-storage-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: testStorageURL, withIntermediateDirectories: true)

        dbManager = DatabaseManager.shared
        crdtManager = CRDTManager.shared
        storageManager = StorageDirectoryManager.shared

        // Initialize CRDT manager if needed
        if !crdtManager.isInitialized {
            try crdtManager.initialize()
        }
    }

    override func tearDownWithError() throws {
        // Clean up
        if let url = testDatabaseURL {
            try? FileManager.default.removeItem(at: url)
        }
        if let url = testStorageURL {
            try? FileManager.default.removeItem(at: url)
        }
    }

    // MARK: - Test Helpers

    /// Creates test project, state, and type for task tests
    private func createTestProjectFixtures() throws {
        let states = [
            StateConfig(
                id: "state-1",
                name: "Todo",
                color: "#0000FF",
                isTerminal: false,
                order: 0
            ),
            StateConfig(
                id: "state-2",
                name: "In Progress",
                color: "#FFA500",
                isTerminal: false,
                order: 1
            ),
            StateConfig(
                id: "state-3",
                name: "Done",
                color: "#00FF00",
                isTerminal: true,
                order: 2
            )
        ]

        let types = [
            TypeConfig(
                id: "type-1",
                name: "Task",
                icon: "checkmark",
                order: 0
            )
        ]

        try dbManager.saveProject(Project(
            id: "test-project",
            sdId: "test-sd",
            name: "Test Project",
            slugPrefix: "TST",
            defaultFolderId: nil,
            createdAt: Date(),
            modifiedAt: Date(),
            states: states,
            types: types,
            boards: []
        ))
    }

    // MARK: - Project Tests

    func testProjectDatabaseRoundTrip() throws {
        // Create a project
        let project = Project(
            id: "test-project-1",
            sdId: "test-sd",
            name: "Test Project",
            slugPrefix: "TST",
            defaultFolderId: nil,
            createdAt: Date(),
            modifiedAt: Date(),
            states: [],
            types: [],
            boards: []
        )

        // Save to database
        try dbManager.saveProject(project)

        // Fetch from database
        let fetched = try dbManager.getProject(id: "test-project-1")
        XCTAssertNotNil(fetched, "Project should be fetched")
        XCTAssertEqual(fetched?.name, "Test Project")
        XCTAssertEqual(fetched?.slugPrefix, "TST")
    }

    func testProjectsForStorageDirectory() throws {
        let sdId = "test-sd"

        // Create multiple projects
        let projects = [
            Project(
                id: "proj-1", sdId: sdId, name: "Project A", slugPrefix: "PA",
                defaultFolderId: nil, createdAt: Date(), modifiedAt: Date(),
                states: [], types: [], boards: []
            ),
            Project(
                id: "proj-2", sdId: sdId, name: "Project B", slugPrefix: "PB",
                defaultFolderId: nil, createdAt: Date(), modifiedAt: Date(),
                states: [], types: [], boards: []
            ),
            Project(
                id: "proj-3", sdId: "other-sd", name: "Other Project", slugPrefix: "OP",
                defaultFolderId: nil, createdAt: Date(), modifiedAt: Date(),
                states: [], types: [], boards: []
            )
        ]

        for project in projects {
            try dbManager.saveProject(project)
        }

        // Fetch projects for test-sd
        let fetchedProjects = try dbManager.getProjects(sdId: sdId)
        XCTAssertEqual(fetchedProjects.count, 2, "Should fetch only projects for test-sd")
        XCTAssertTrue(fetchedProjects.contains { $0.id == "proj-1" })
        XCTAssertTrue(fetchedProjects.contains { $0.id == "proj-2" })
        XCTAssertFalse(fetchedProjects.contains { $0.id == "proj-3" })
    }

    func testProjectStatesAndTypes() throws {
        // Create a project with states and types
        let states = [
            StateConfig(id: "state-1", name: "To Do", color: "#FF0000", isTerminal: false, order: 0),
            StateConfig(id: "state-2", name: "In Progress", color: "#FFA500", isTerminal: false, order: 1),
            StateConfig(id: "state-3", name: "Done", color: "#00FF00", isTerminal: true, order: 2)
        ]

        let types = [
            TypeConfig(id: "type-1", name: "Bug", icon: "🐛", order: 0),
            TypeConfig(id: "type-2", name: "Feature", icon: "✨", order: 1)
        ]

        let project = Project(
            id: "test-project", sdId: "test-sd", name: "Test Project",
            slugPrefix: "TST", defaultFolderId: nil,
            createdAt: Date(), modifiedAt: Date(),
            states: states, types: types, boards: []
        )
        try dbManager.saveProject(project)

        // Fetch and verify states
        let fetchedStates = try dbManager.getProjectStates(projectId: "test-project")
        XCTAssertEqual(fetchedStates.count, 3)
        XCTAssertTrue(fetchedStates.contains { $0.name == "To Do" && $0.order == 0 })
        XCTAssertTrue(fetchedStates.contains { $0.isTerminal == true })

        // Fetch and verify types
        let fetchedTypes = try dbManager.getProjectTypes(projectId: "test-project")
        XCTAssertEqual(fetchedTypes.count, 2)
        XCTAssertTrue(fetchedTypes.contains { $0.name == "Bug" && $0.icon == "🐛" })
    }

    func testProjectDeletion() throws {
        // Create a project
        let project = Project(
            id: "test-project", sdId: "test-sd", name: "Test Project",
            slugPrefix: "TST", defaultFolderId: nil,
            createdAt: Date(), modifiedAt: Date(),
            states: [], types: [], boards: []
        )
        try dbManager.saveProject(project)

        // Soft delete the project
        try dbManager.deleteProject(id: "test-project")

        // Fetch projects (should exclude deleted)
        let projects = try dbManager.getProjects(sdId: "test-sd")
        XCTAssertEqual(projects.count, 0, "Deleted projects should not be returned")

        // Fetch directly by ID (should still exist in database but marked deleted)
        let fetched = try dbManager.getProject(id: "test-project")
        XCTAssertNotNil(fetched)
        XCTAssertTrue(fetched!.deleted)
    }

    // MARK: - Task Tests

    func testTaskDatabaseRoundTrip() throws {
        // Create test fixtures
        try createTestProjectFixtures()

        // Create a note (tasks are notes with task metadata)
        try dbManager.upsertNote(NoteRecord(
            id: "test-task-1",
            title: "Implement feature X",
            sdId: "test-sd",
            folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: false,
            contentPreview: "Task description",
            contentText: "Task description"
        ))

        // Create task
        let task = Task(
            id: "test-task-1",
            sdId: "test-sd",
            title: "Implement feature X",
            folderId: nil,
            projectId: "test-project",
            stateId: "state-1",
            typeId: "type-1",
            priority: .p2,
            color: nil,
            parentTaskId: nil,
            slugShort: "TST-123",
            slugFull: "task/TST/123",
            childCount: 0,
            blockerCount: 0,
            discoveredFromCount: 0,
            createdAt: Date(),
            modifiedAt: Date()
        )

        // Save to database
        try dbManager.saveTask(task)

        // Fetch from database
        let fetched = try dbManager.getTask(id: "test-task-1")
        XCTAssertNotNil(fetched, "Task should be fetched")
        XCTAssertEqual(fetched?.projectId, "test-project")
        XCTAssertEqual(fetched?.stateId, "state-1")
        XCTAssertEqual(fetched?.priority, 2)
        XCTAssertEqual(fetched?.slugShort, "TST-123")
        XCTAssertEqual(fetched?.slugFull, "task/TST/123")
    }

    func testTasksForProject() throws {
        // Create test fixtures
        try createTestProjectFixtures()

        // Create notes for tasks
        for i in 1...5 {
            let note = NoteRecord(
                id: "task-\(i)",
                title: "Task \(i)",
                sdId: "test-sd",
                folderId: nil,
                created: Int64(Date().timeIntervalSince1970 * 1000),
                modified: Int64(Date().timeIntervalSince1970 * 1000),
                deleted: false,
                pinned: false,
                contentPreview: "",
                contentText: ""
            )
            try dbManager.upsertNote(note)
        }

        // Create tasks (all for test-project)
        let tasks = [
            Task(id: "task-1", sdId: "test-sd", title: "Task 1", folderId: nil,
                 projectId: "test-project", stateId: "state-1", typeId: nil, priority: nil,
                 color: nil, parentTaskId: nil, slugShort: "TST-1", slugFull: "task/TST/1",
                 childCount: 0, blockerCount: 0, discoveredFromCount: 0,
                 createdAt: Date(), modifiedAt: Date()),
            Task(id: "task-2", sdId: "test-sd", title: "Task 2", folderId: nil,
                 projectId: "test-project", stateId: "state-1", typeId: nil, priority: nil,
                 color: nil, parentTaskId: nil, slugShort: "TST-2", slugFull: "task/TST/2",
                 childCount: 0, blockerCount: 0, discoveredFromCount: 0,
                 createdAt: Date(), modifiedAt: Date()),
            Task(id: "task-3", sdId: "test-sd", title: "Task 3", folderId: nil,
                 projectId: "test-project", stateId: "state-2", typeId: nil, priority: nil,
                 color: nil, parentTaskId: nil, slugShort: "TST-3", slugFull: "task/TST/3",
                 childCount: 0, blockerCount: 0, discoveredFromCount: 0,
                 createdAt: Date(), modifiedAt: Date()),
            Task(id: "task-4", sdId: "test-sd", title: "Task 4", folderId: nil,
                 projectId: "test-project", stateId: "state-1", typeId: nil, priority: nil,
                 color: nil, parentTaskId: nil, slugShort: "TST-4", slugFull: "task/TST/4",
                 childCount: 0, blockerCount: 0, discoveredFromCount: 0,
                 createdAt: Date(), modifiedAt: Date()),
            Task(id: "task-5", sdId: "test-sd", title: "Task 5", folderId: nil,
                 projectId: "test-project", stateId: "state-2", typeId: nil, priority: nil,
                 color: nil, parentTaskId: nil, slugShort: "TST-5", slugFull: "task/TST/5",
                 childCount: 0, blockerCount: 0, discoveredFromCount: 0,
                 createdAt: Date(), modifiedAt: Date())
        ]

        for task in tasks {
            try dbManager.saveTask(task)
        }

        // Fetch tasks for test-project
        let fetchedTasks = try dbManager.getTasks(projectId: "test-project")
        XCTAssertEqual(fetchedTasks.count, 5, "Should fetch all tasks for test-project")
        XCTAssertTrue(fetchedTasks.contains { $0.id == "task-1" })
        XCTAssertTrue(fetchedTasks.contains { $0.id == "task-2" })
        XCTAssertTrue(fetchedTasks.contains { $0.id == "task-3" })
    }

    func testTasksByState() throws {
        // Create test fixtures
        try createTestProjectFixtures()

        // Create notes
        for i in 1...4 {
            let note = NoteRecord(
                id: "task-\(i)", title: "Task \(i)", sdId: "test-sd",
                folderId: nil, created: Int64(Date().timeIntervalSince1970 * 1000),
                modified: Int64(Date().timeIntervalSince1970 * 1000),
                deleted: false, pinned: false, contentPreview: "", contentText: ""
            )
            try dbManager.upsertNote(note)
        }

        // Create tasks with different states
        let tasks = [
            Task(id: "task-1", sdId: "test-sd", title: "Task 1", folderId: nil,
                 projectId: "test-project", stateId: "state-1", typeId: nil, priority: nil,
                 color: nil, parentTaskId: nil, slugShort: "TST-1", slugFull: "task/TST/1",
                 childCount: 0, blockerCount: 0, discoveredFromCount: 0,
                 createdAt: Date(), modifiedAt: Date()),
            Task(id: "task-2", sdId: "test-sd", title: "Task 2", folderId: nil,
                 projectId: "test-project", stateId: "state-1", typeId: nil, priority: nil,
                 color: nil, parentTaskId: nil, slugShort: "TST-2", slugFull: "task/TST/2",
                 childCount: 0, blockerCount: 0, discoveredFromCount: 0,
                 createdAt: Date(), modifiedAt: Date()),
            Task(id: "task-3", sdId: "test-sd", title: "Task 3", folderId: nil,
                 projectId: "test-project", stateId: "state-3", typeId: nil, priority: nil,
                 color: nil, parentTaskId: nil, slugShort: "TST-3", slugFull: "task/TST/3",
                 childCount: 0, blockerCount: 0, discoveredFromCount: 0,
                 createdAt: Date(), modifiedAt: Date()),
            Task(id: "task-4", sdId: "test-sd", title: "Task 4", folderId: nil,
                 projectId: "test-project", stateId: "state-2", typeId: nil, priority: nil,
                 color: nil, parentTaskId: nil, slugShort: "TST-4", slugFull: "task/TST/4",
                 childCount: 0, blockerCount: 0, discoveredFromCount: 0,
                 createdAt: Date(), modifiedAt: Date())
        ]

        for task in tasks {
            try dbManager.saveTask(task)
        }

        // Fetch tasks by state (state-1 = Todo)
        let todoTasks = try dbManager.getTasks(projectId: "test-project", stateId: "state-1")
        XCTAssertEqual(todoTasks.count, 2, "Should fetch only tasks in state-1 (Todo)")
        XCTAssertTrue(todoTasks.allSatisfy { $0.stateId == "state-1" })

        // Fetch tasks by state (state-3 = Done)
        let doneTasks = try dbManager.getTasks(projectId: "test-project", stateId: "state-3")
        XCTAssertEqual(doneTasks.count, 1)
        XCTAssertEqual(doneTasks.first?.id, "task-3")
    }

    func testTaskPriority() throws {
        // Test TaskPriority enum
        XCTAssertEqual(TaskPriority.p1.rawValue, 1)
        XCTAssertEqual(TaskPriority.p1.displayName, "P1")

        XCTAssertEqual(TaskPriority.p5.rawValue, 5)
        XCTAssertEqual(TaskPriority.p5.displayName, "P5")

        // Test all cases
        let allCases = TaskPriority.allCases
        XCTAssertEqual(allCases.count, 5)
        XCTAssertEqual(allCases, [.p1, .p2, .p3, .p4, .p5])
    }

    func testTaskSlugStorage() throws {
        // Create test fixtures
        try createTestProjectFixtures()

        // Create a note
        let note = NoteRecord(
            id: "test-task", title: "Test Task", sdId: "test-sd",
            folderId: nil, created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false, pinned: false, contentPreview: "", contentText: ""
        )
        try dbManager.upsertNote(note)

        // Create task with slug
        let task = Task(
            id: "test-task", sdId: "test-sd", title: "Test Task", folderId: nil,
            projectId: "test-project", stateId: "state-1",
            typeId: nil, priority: nil, color: nil, parentTaskId: nil,
            slugShort: "TST-42", slugFull: "task/TST/42",
            childCount: 0, blockerCount: 0, discoveredFromCount: 0,
            createdAt: Date(), modifiedAt: Date()
        )
        try dbManager.saveTask(task)

        // Verify slug is stored and retrieved correctly
        let fetched = try dbManager.getTask(id: "test-task")
        XCTAssertEqual(fetched?.slugShort, "TST-42")
        XCTAssertEqual(fetched?.slugFull, "task/TST/42")
    }

    func testTaskRelationshipCounts() throws {
        // Create test fixtures
        try createTestProjectFixtures()

        // Create a note
        let note = NoteRecord(
            id: "test-task", title: "Test Task", sdId: "test-sd",
            folderId: nil, created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false, pinned: false, contentPreview: "", contentText: ""
        )
        try dbManager.upsertNote(note)

        // Create task with relationship counts
        let task = Task(
            id: "test-task", sdId: "test-sd", title: "Test Task", folderId: nil,
            projectId: "test-project", stateId: "state-1",
            typeId: nil, priority: .p1, color: nil, parentTaskId: nil,
            slugShort: "TST-1", slugFull: "task/TST/1",
            childCount: 3, blockerCount: 2, discoveredFromCount: 1,
            createdAt: Date(), modifiedAt: Date()
        )
        try dbManager.saveTask(task)

        // Fetch and verify
        let fetched = try dbManager.getTask(id: "test-task")
        XCTAssertEqual(fetched?.childCount, 3)
        XCTAssertEqual(fetched?.blockerCount, 2)
        XCTAssertEqual(fetched?.discoveredFromCount, 1)
    }

    func testTaskDeletion() throws {
        // Create test fixtures
        try createTestProjectFixtures()

        // Create a note
        let note = NoteRecord(
            id: "test-task", title: "Test Task", sdId: "test-sd",
            folderId: nil, created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false, pinned: false, contentPreview: "", contentText: ""
        )
        try dbManager.upsertNote(note)

        // Create task
        let task = Task(
            id: "test-task", sdId: "test-sd", title: "Test Task", folderId: nil,
            projectId: "test-project", stateId: "state-1",
            typeId: nil, priority: nil, color: nil, parentTaskId: nil,
            slugShort: "TST-1", slugFull: "task/TST/1",
            childCount: 0, blockerCount: 0, discoveredFromCount: 0,
            createdAt: Date(), modifiedAt: Date()
        )
        try dbManager.saveTask(task)

        // Delete task (soft delete in notes table)
        try dbManager.deleteTask(id: "test-task")

        // Fetch tasks (should exclude deleted)
        let tasks = try dbManager.getTasks(projectId: "test-project")
        XCTAssertEqual(tasks.count, 0, "Deleted tasks should not be returned")
    }

    // MARK: - Sync State Tests

    func testProjectsSyncState() throws {
        let sdId = "test-sd"

        // Initial sync state should be 0
        let initialState = try dbManager.getProjectsSyncState(sdId: sdId)
        XCTAssertEqual(initialState, 0)

        // Update sync state
        try dbManager.updateProjectsSyncState(sdId: sdId, sequence: 5)

        // Verify update
        let updatedState = try dbManager.getProjectsSyncState(sdId: sdId)
        XCTAssertEqual(updatedState, 5)

        // Update again
        try dbManager.updateProjectsSyncState(sdId: sdId, sequence: 10)
        let finalState = try dbManager.getProjectsSyncState(sdId: sdId)
        XCTAssertEqual(finalState, 10)
    }
}
