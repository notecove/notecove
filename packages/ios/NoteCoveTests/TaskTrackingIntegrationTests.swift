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
            StateConfig(id: "state-1", name: "To Do", color: "#FF0000", isTerminal: false, sortOrder: 0),
            StateConfig(id: "state-2", name: "In Progress", color: "#FFA500", isTerminal: false, sortOrder: 1),
            StateConfig(id: "state-3", name: "Done", color: "#00FF00", isTerminal: true, sortOrder: 2)
        ]

        let types = [
            TypeConfig(id: "type-1", name: "Bug", icon: "🐛", sortOrder: 0),
            TypeConfig(id: "type-2", name: "Feature", icon: "✨", sortOrder: 1)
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
        XCTAssertTrue(fetchedStates.contains { $0.name == "To Do" && $0.sortOrder == 0 })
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

    // MARK: - Helpers

    /// Create a project in the database so that tasks referencing it satisfy the FK constraint.
    private func createProject(id: String, sdId: String = "test-sd") throws {
        let slugPrefix = id.replacingOccurrences(of: "-", with: "").prefix(6).uppercased()
        let project = Project(
            id: id, sdId: sdId, name: "Project \(id)", slugPrefix: String(slugPrefix),
            defaultFolderId: nil, createdAt: Date(), modifiedAt: Date(),
            states: [], types: [], boards: []
        )
        try dbManager.saveProject(project)
    }

    // MARK: - Task Tests

    func testTaskDatabaseRoundTrip() throws {
        // Create required project for FK constraint
        try createProject(id: "test-project")

        // First create a note (tasks are notes with task metadata)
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
        let task = NCTask(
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
        // Create required projects for FK constraint
        try createProject(id: "proj-a")
        try createProject(id: "proj-b")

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

        // Create tasks
        let tasks = [
            NCTask(id: "task-1", sdId: "test-sd", title: "Task 1", folderId: nil,
                 projectId: "proj-a", stateId: "state-1", typeId: nil, priority: nil,
                 color: nil, parentTaskId: nil, slugShort: "PA-1", slugFull: "task/PA/1",
                 childCount: 0, blockerCount: 0, discoveredFromCount: 0,
                 createdAt: Date(), modifiedAt: Date()),
            NCTask(id: "task-2", sdId: "test-sd", title: "Task 2", folderId: nil,
                 projectId: "proj-a", stateId: "state-1", typeId: nil, priority: nil,
                 color: nil, parentTaskId: nil, slugShort: "PA-2", slugFull: "task/PA/2",
                 childCount: 0, blockerCount: 0, discoveredFromCount: 0,
                 createdAt: Date(), modifiedAt: Date()),
            NCTask(id: "task-3", sdId: "test-sd", title: "Task 3", folderId: nil,
                 projectId: "proj-a", stateId: "state-2", typeId: nil, priority: nil,
                 color: nil, parentTaskId: nil, slugShort: "PA-3", slugFull: "task/PA/3",
                 childCount: 0, blockerCount: 0, discoveredFromCount: 0,
                 createdAt: Date(), modifiedAt: Date()),
            NCTask(id: "task-4", sdId: "test-sd", title: "Task 4", folderId: nil,
                 projectId: "proj-b", stateId: "state-1", typeId: nil, priority: nil,
                 color: nil, parentTaskId: nil, slugShort: "PB-1", slugFull: "task/PB/1",
                 childCount: 0, blockerCount: 0, discoveredFromCount: 0,
                 createdAt: Date(), modifiedAt: Date())
        ]

        for task in tasks {
            try dbManager.saveTask(task)
        }

        // Fetch tasks for proj-a
        let fetchedTasks = try dbManager.getTasks(projectId: "proj-a")
        XCTAssertEqual(fetchedTasks.count, 3, "Should fetch only tasks for proj-a")
        XCTAssertTrue(fetchedTasks.contains { $0.id == "task-1" })
        XCTAssertTrue(fetchedTasks.contains { $0.id == "task-2" })
        XCTAssertTrue(fetchedTasks.contains { $0.id == "task-3" })
    }

    func testTasksByState() throws {
        // Create required project for FK constraint
        try createProject(id: "proj-a")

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
            NCTask(id: "task-1", sdId: "test-sd", title: "Task 1", folderId: nil,
                 projectId: "proj-a", stateId: "state-todo", typeId: nil, priority: nil,
                 color: nil, parentTaskId: nil, slugShort: "PA-1", slugFull: "task/PA/1",
                 childCount: 0, blockerCount: 0, discoveredFromCount: 0,
                 createdAt: Date(), modifiedAt: Date()),
            NCTask(id: "task-2", sdId: "test-sd", title: "Task 2", folderId: nil,
                 projectId: "proj-a", stateId: "state-todo", typeId: nil, priority: nil,
                 color: nil, parentTaskId: nil, slugShort: "PA-2", slugFull: "task/PA/2",
                 childCount: 0, blockerCount: 0, discoveredFromCount: 0,
                 createdAt: Date(), modifiedAt: Date()),
            NCTask(id: "task-3", sdId: "test-sd", title: "Task 3", folderId: nil,
                 projectId: "proj-a", stateId: "state-done", typeId: nil, priority: nil,
                 color: nil, parentTaskId: nil, slugShort: "PA-3", slugFull: "task/PA/3",
                 childCount: 0, blockerCount: 0, discoveredFromCount: 0,
                 createdAt: Date(), modifiedAt: Date()),
            NCTask(id: "task-4", sdId: "test-sd", title: "Task 4", folderId: nil,
                 projectId: "proj-a", stateId: "state-progress", typeId: nil, priority: nil,
                 color: nil, parentTaskId: nil, slugShort: "PA-4", slugFull: "task/PA/4",
                 childCount: 0, blockerCount: 0, discoveredFromCount: 0,
                 createdAt: Date(), modifiedAt: Date())
        ]

        for task in tasks {
            try dbManager.saveTask(task)
        }

        // Fetch tasks by state
        let todoTasks = try dbManager.getTasks(projectId: "proj-a", stateId: "state-todo")
        XCTAssertEqual(todoTasks.count, 2, "Should fetch only tasks in state-todo")
        XCTAssertTrue(todoTasks.allSatisfy { $0.stateId == "state-todo" })

        let doneTasks = try dbManager.getTasks(projectId: "proj-a", stateId: "state-done")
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

    func testTaskSlugGeneration() throws {
        // Create required project for FK constraint
        try createProject(id: "test-project")

        // Create a note
        let note = NoteRecord(
            id: "test-task", title: "Test Task", sdId: "test-sd",
            folderId: nil, created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false, pinned: false, contentPreview: "", contentText: ""
        )
        try dbManager.upsertNote(note)

        // Create task with slug
        let task = NCTask(
            id: "test-task", sdId: "test-sd", title: "Test Task", folderId: nil,
            projectId: "test-project", stateId: "state-1",
            typeId: nil, priority: nil, color: nil, parentTaskId: nil,
            slugShort: "TST-42", slugFull: "task/TST/42",
            childCount: 0, blockerCount: 0, discoveredFromCount: 0,
            createdAt: Date(), modifiedAt: Date()
        )
        try dbManager.saveTask(task)

        // Verify slug computations
        XCTAssertEqual(task.slugShort, "TST-42")
        XCTAssertEqual(task.slugFull, "task/TST/42")
    }

    func testTaskRelationshipCounts() throws {
        // Create required project for FK constraint
        try createProject(id: "test-project")

        // Create a note
        let note = NoteRecord(
            id: "test-task", title: "Test Task", sdId: "test-sd",
            folderId: nil, created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false, pinned: false, contentPreview: "", contentText: ""
        )
        try dbManager.upsertNote(note)

        // Create task with relationship counts
        let task = NCTask(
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
        // Create required project for FK constraint
        try createProject(id: "test-project")

        // Create a note
        let note = NoteRecord(
            id: "test-task", title: "Test Task", sdId: "test-sd",
            folderId: nil, created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false, pinned: false, contentPreview: "", contentText: ""
        )
        try dbManager.upsertNote(note)

        // Create task
        let task = NCTask(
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

    // MARK: - Full Project Fetch Tests

    func testGetFullProjectIncludesStatesTypesBoards() throws {
        // Create a project with states, types, and boards
        let states = [
            StateConfig(id: "s1", name: "Open", color: "#FF0000", isTerminal: false, sortOrder: 0),
            StateConfig(id: "s2", name: "Done", color: "#00FF00", isTerminal: true, sortOrder: 1)
        ]
        let types = [
            TypeConfig(id: "t1", name: "Bug", icon: "bug", sortOrder: 0),
            TypeConfig(id: "t2", name: "Feature", icon: "feature", sortOrder: 1)
        ]
        let boards = [
            KanbanBoardConfig(
                id: "b1",
                name: "Main Board",
                boardType: "state-based",
                columns: [
                    KanbanColumnConfig(id: "c1", name: "Open", stateId: "s1", filter: nil, color: "#FF0000", sortOrder: 0),
                    KanbanColumnConfig(id: "c2", name: "Done", stateId: "s2", filter: nil, color: "#00FF00", sortOrder: 1)
                ]
            )
        ]
        let project = Project(
            id: "full-proj", sdId: "test-sd", name: "Full Project",
            slugPrefix: "FP", defaultFolderId: nil,
            createdAt: Date(), modifiedAt: Date(),
            states: states, types: types, boards: boards
        )
        try dbManager.saveProject(project)

        // Fetch via getFullProject
        let fetched = try dbManager.getFullProject(id: "full-proj")
        XCTAssertNotNil(fetched, "getFullProject should return the project")
        XCTAssertEqual(fetched?.name, "Full Project")
        XCTAssertEqual(fetched?.states.count, 2, "Should include states")
        XCTAssertEqual(fetched?.types.count, 2, "Should include types")
        XCTAssertEqual(fetched?.boards.count, 1, "Should include boards")
        XCTAssertEqual(fetched?.boards.first?.columns.count, 2, "Board should include columns")
    }

    func testGetFullProjectReturnsNilForMissing() throws {
        let fetched = try dbManager.getFullProject(id: "nonexistent")
        XCTAssertNil(fetched, "Should return nil for non-existent project")
    }

    // MARK: - Sync State Tests

    func testProjectsSyncState() throws {
        let sdId = "test-sd"
        let now = Int64(Date().timeIntervalSince1970 * 1000)

        // Initial sync state should be nil (no record)
        let initialState = try dbManager.fetchProjectsSyncState(sdId: sdId)
        XCTAssertNil(initialState)

        // Insert sync state with vector clock
        let record1 = ProjectsSyncStateRecord(
            sdId: sdId,
            vectorClock: "{\"inst-1\":{\"sequence\":5}}",
            documentState: Data([0x01]),
            updatedAt: now
        )
        try dbManager.upsertProjectsSyncState(record1)

        // Verify insert
        let inserted = try dbManager.fetchProjectsSyncState(sdId: sdId)
        XCTAssertNotNil(inserted)
        XCTAssertEqual(inserted?.vectorClock, "{\"inst-1\":{\"sequence\":5}}")

        // Update sync state
        let record2 = ProjectsSyncStateRecord(
            sdId: sdId,
            vectorClock: "{\"inst-1\":{\"sequence\":10},\"inst-2\":{\"sequence\":3}}",
            documentState: Data([0x01, 0x02]),
            updatedAt: now + 1000
        )
        try dbManager.upsertProjectsSyncState(record2)

        let updated = try dbManager.fetchProjectsSyncState(sdId: sdId)
        XCTAssertEqual(updated?.vectorClock, "{\"inst-1\":{\"sequence\":10},\"inst-2\":{\"sequence\":3}}")
        XCTAssertEqual(updated?.updatedAt, now + 1000)
    }

    // MARK: - Project Purge Tests

    func testGetTaskIdsForProject() throws {
        let sdId = "test-sd"
        let projectId = "purge-project-1"
        let project = Project(
            id: projectId, sdId: sdId, name: "Purge Test", slugPrefix: "PT",
            createdAt: Date(), modifiedAt: Date()
        )
        try dbManager.saveProject(project)

        for i in 1...3 {
            let task = NCTask(
                id: "task-\(i)", sdId: sdId, title: "Task \(i)", folderId: nil,
                projectId: projectId, stateId: "state-1",
                typeId: nil, priority: nil, color: nil, parentTaskId: nil,
                slugShort: "PT-\(i)", slugFull: "PT-\(i)",
                createdAt: Date(), modifiedAt: Date()
            )
            try dbManager.saveTask(task)
        }

        let taskIds = try dbManager.getTaskIdsForProject(projectId: projectId)
        XCTAssertEqual(taskIds.count, 3)
        XCTAssertTrue(taskIds.contains("task-1"))
        XCTAssertTrue(taskIds.contains("task-2"))
        XCTAssertTrue(taskIds.contains("task-3"))
    }

    func testGetTaskIdsForProjectIncludesSoftDeleted() throws {
        let sdId = "test-sd"
        let projectId = "purge-project-2"
        let project = Project(
            id: projectId, sdId: sdId, name: "Purge Test 2", slugPrefix: "PT2",
            createdAt: Date(), modifiedAt: Date()
        )
        try dbManager.saveProject(project)

        let task1 = NCTask(
            id: "task-active", sdId: sdId, title: "Active Task", folderId: nil,
            projectId: projectId, stateId: "state-1",
            typeId: nil, priority: nil, color: nil, parentTaskId: nil,
            slugShort: "PT2-1", slugFull: "PT2-1",
            createdAt: Date(), modifiedAt: Date()
        )
        try dbManager.saveTask(task1)

        let task2 = NCTask(
            id: "task-deleted", sdId: sdId, title: "Deleted Task", folderId: nil,
            projectId: projectId, stateId: "state-1",
            typeId: nil, priority: nil, color: nil, parentTaskId: nil,
            slugShort: "PT2-2", slugFull: "PT2-2",
            createdAt: Date(), modifiedAt: Date(), deleted: true
        )
        try dbManager.saveTask(task2)

        let taskIds = try dbManager.getTaskIdsForProject(projectId: projectId)
        XCTAssertEqual(taskIds.count, 2)
        XCTAssertTrue(taskIds.contains("task-active"))
        XCTAssertTrue(taskIds.contains("task-deleted"))
    }

    func testHardDeleteProject() throws {
        let sdId = "test-sd"
        let projectId = "hard-delete-project"
        let project = Project(
            id: projectId, sdId: sdId, name: "Hard Delete Test", slugPrefix: "HD",
            createdAt: Date(), modifiedAt: Date(),
            states: [
                StateConfig(id: "s1", name: "Open", color: "#00ff00", isTerminal: false, sortOrder: 0),
                StateConfig(id: "s2", name: "Done", color: "#ff0000", isTerminal: true, sortOrder: 1)
            ],
            types: [
                TypeConfig(id: "t1", name: "Bug", icon: "bug", sortOrder: 0)
            ]
        )
        try dbManager.saveProject(project)

        let before = try dbManager.getProject(id: projectId)
        XCTAssertNotNil(before)

        try dbManager.hardDeleteProject(id: projectId)

        let after = try dbManager.getProject(id: projectId)
        XCTAssertNil(after)
    }

    func testHardDeleteProjectRemovesTasks() throws {
        let sdId = "test-sd"
        let projectId = "hard-delete-tasks-project"
        let project = Project(
            id: projectId, sdId: sdId, name: "HD Tasks Test", slugPrefix: "HDT",
            createdAt: Date(), modifiedAt: Date()
        )
        try dbManager.saveProject(project)

        let task = NCTask(
            id: "hd-task-1", sdId: sdId, title: "A Task", folderId: nil,
            projectId: projectId, stateId: "state-1",
            typeId: nil, priority: nil, color: nil, parentTaskId: nil,
            slugShort: "HDT-1", slugFull: "HDT-1",
            createdAt: Date(), modifiedAt: Date()
        )
        try dbManager.saveTask(task)

        let tasksBefore = try dbManager.getTaskIdsForProject(projectId: projectId)
        XCTAssertEqual(tasksBefore.count, 1)

        try dbManager.hardDeleteProject(id: projectId)

        let tasksAfter = try dbManager.getTaskIdsForProject(projectId: projectId)
        XCTAssertEqual(tasksAfter.count, 0)
    }

    func testPurgedProjectExcludedFromGetProjects() throws {
        let sdId = "test-sd"
        let normalProject = Project(
            id: "normal-proj", sdId: sdId, name: "Normal", slugPrefix: "NOR",
            createdAt: Date(), modifiedAt: Date()
        )
        try dbManager.saveProject(normalProject)

        let purgedProject = Project(
            id: "purged-proj", sdId: sdId, name: "Purged", slugPrefix: "PUR",
            purged: true,
            createdAt: Date(), modifiedAt: Date()
        )
        try dbManager.saveProject(purgedProject)

        let projects = try dbManager.getProjects(sdId: sdId)
        XCTAssertEqual(projects.count, 1)
        XCTAssertEqual(projects.first?.name, "Normal")
    }

    func testProjectRecordPurgedField() throws {
        let sdId = "test-sd"
        let project = Project(
            id: "purged-record-test", sdId: sdId, name: "Record Test", slugPrefix: "RT",
            purged: true,
            createdAt: Date(), modifiedAt: Date()
        )
        try dbManager.saveProject(project)

        let fetched = try dbManager.getProject(id: "purged-record-test")
        XCTAssertNotNil(fetched)
        XCTAssertTrue(fetched?.purged == true)
    }
}
