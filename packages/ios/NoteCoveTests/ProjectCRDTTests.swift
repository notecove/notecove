import XCTest
import JavaScriptCore
@testable import NoteCove

/// Unit tests for project CRDT operations
/// Tests verify that project create/update/archive and state/type configuration
/// operations correctly write CRDT updates and reflect in loaded state.
@MainActor
final class ProjectCRDTTests: XCTestCase {
    var crdtManager: CRDTManager!
    var tempDir: URL!
    var sdId: String!

    override func setUp() async throws {
        // Create a temporary directory for testing
        tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("ProjectCRDTTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)

        // Create the projects logs directory
        let projectsLogsDir = tempDir.appendingPathComponent("projects").appendingPathComponent("logs")
        try FileManager.default.createDirectory(at: projectsLogsDir, withIntermediateDirectories: true)

        // Create activity directory
        let activityDir = tempDir.appendingPathComponent("activity")
        try FileManager.default.createDirectory(at: activityDir, withIntermediateDirectories: true)

        // Write SD_ID file
        sdId = "test-sd-\(UUID().uuidString.prefix(8))"
        try sdId.write(to: tempDir.appendingPathComponent("SD_ID"), atomically: true, encoding: .utf8)

        // Set up StorageDirectoryManager with our temp directory
        let storageManager = StorageDirectoryManager.shared
        storageManager.setTestDirectory(url: tempDir, id: sdId)

        // Initialize CRDT manager
        crdtManager = CRDTManager.shared
        if !crdtManager.isInitialized {
            try await crdtManager.initialize()
        }
    }

    override func tearDown() async throws {
        // Clear cache
        await crdtManager?.clearCache()

        // Clean up temp directory
        if let tempDir = tempDir {
            try? FileManager.default.removeItem(at: tempDir)
        }

        // Clear test directory from storage manager
        StorageDirectoryManager.shared.clearTestDirectory()
    }

    // MARK: - Helper Methods

    /// Initialize the ProjectsDoc in the JS bridge (required before any project operations)
    private func initializeProjectsDoc() async throws {
        _ = try await crdtManager.loadProjectsInfo(sdId: sdId)
    }

    private func getProjectLogFiles() throws -> [URL] {
        let logsDir = tempDir.appendingPathComponent("projects").appendingPathComponent("logs")
        return try FileManager.default.contentsOfDirectory(at: logsDir, includingPropertiesForKeys: [.fileSizeKey])
            .filter { $0.pathExtension == "crdtlog" }
            .sorted { $0.lastPathComponent < $1.lastPathComponent }
    }

    // MARK: - Create Project Tests

    func testCreateProject_ReturnsProjectId() async throws {
        try await initializeProjectsDoc()
        let projectId = try await crdtManager.createProject(
            sdId: sdId,
            name: "Test Project",
            slugPrefix: "TST"
        )

        XCTAssertFalse(projectId.isEmpty, "Should return a non-empty project ID")
    }

    func testCreateProject_WritesLogFile() async throws {
        try await initializeProjectsDoc()
        let initialLogCount = try getProjectLogFiles().count

        _ = try await crdtManager.createProject(
            sdId: sdId,
            name: "Test Project",
            slugPrefix: "TST"
        )

        let logFiles = try getProjectLogFiles()
        XCTAssertGreaterThan(logFiles.count, initialLogCount, "Should write at least one log file")
    }

    func testCreateProject_AppearsInLoadedProjects() async throws {
        try await initializeProjectsDoc()
        let projectId = try await crdtManager.createProject(
            sdId: sdId,
            name: "My Project",
            slugPrefix: "MYP"
        )

        let projectsInfo = try await crdtManager.loadProjectsInfo(sdId: sdId)
        let projects = projectsInfo.projects

        XCTAssertFalse(projects.isEmpty, "Should have at least one project")

        let project = projects.first { $0.id == projectId }
        XCTAssertNotNil(project, "Created project should be in the project list")
        XCTAssertEqual(project?.name, "My Project")
        XCTAssertEqual(project?.slugPrefix, "MYP")
    }

    func testCreateProject_WithDefaultStates() async throws {
        try await initializeProjectsDoc()
        let projectId = try await crdtManager.createProject(
            sdId: sdId,
            name: "Default States Project",
            slugPrefix: "DSP"
        )

        let projectsInfo = try await crdtManager.loadProjectsInfo(sdId: sdId)
        let project = projectsInfo.projects.first { $0.id == projectId }
        XCTAssertNotNil(project, "Project should exist")

        // Default states should include at least todo, doing/in-progress, done
        XCTAssertGreaterThanOrEqual(project?.states.count ?? 0, 3, "Should have at least 3 default states")
    }

    func testCreateMultipleProjects() async throws {
        try await initializeProjectsDoc()
        let id1 = try await crdtManager.createProject(sdId: sdId, name: "Project A", slugPrefix: "PA")
        let id2 = try await crdtManager.createProject(sdId: sdId, name: "Project B", slugPrefix: "PB")
        let id3 = try await crdtManager.createProject(sdId: sdId, name: "Project C", slugPrefix: "PC")

        XCTAssertNotEqual(id1, id2, "Project IDs should be unique")
        XCTAssertNotEqual(id2, id3, "Project IDs should be unique")

        let projectsInfo = try await crdtManager.loadProjectsInfo(sdId: sdId)
        XCTAssertEqual(projectsInfo.projects.count, 3, "Should have 3 projects")
    }

    // MARK: - Update Project Tests

    func testUpdateProject_ChangesName() async throws {
        try await initializeProjectsDoc()
        let projectId = try await crdtManager.createProject(
            sdId: sdId,
            name: "Original Name",
            slugPrefix: "ORG"
        )

        try await crdtManager.updateProject(
            sdId: sdId,
            projectId: projectId,
            name: "Updated Name"
        )

        let projectsInfo = try await crdtManager.loadProjectsInfo(sdId: sdId)
        let project = projectsInfo.projects.first { $0.id == projectId }
        XCTAssertEqual(project?.name, "Updated Name")
    }

    // MARK: - State Configuration Tests

    func testAddProjectState() async throws {
        try await initializeProjectsDoc()
        let projectId = try await crdtManager.createProject(
            sdId: sdId,
            name: "State Test",
            slugPrefix: "STA"
        )

        let projectsInfo = try await crdtManager.loadProjectsInfo(sdId: sdId)
        let initialStateCount = projectsInfo.projects.first { $0.id == projectId }?.states.count ?? 0

        try await crdtManager.addProjectState(
            sdId: sdId,
            projectId: projectId,
            stateId: "custom-state-1",
            name: "In Review",
            color: "#FF9800",
            isTerminal: false,
            order: initialStateCount
        )

        let updatedInfo = try await crdtManager.loadProjectsInfo(sdId: sdId)
        let project = updatedInfo.projects.first { $0.id == projectId }
        let newState = project?.states.first { $0.id == "custom-state-1" }

        XCTAssertNotNil(newState, "New state should be added")
        XCTAssertEqual(newState?.name, "In Review")
    }

    func testUpdateProjectState() async throws {
        try await initializeProjectsDoc()
        let projectId = try await crdtManager.createProject(
            sdId: sdId,
            name: "State Update Test",
            slugPrefix: "SUP"
        )

        // Get a default state to update
        let projectsInfo = try await crdtManager.loadProjectsInfo(sdId: sdId)
        let project = projectsInfo.projects.first { $0.id == projectId }
        guard let firstState = project?.states.first else {
            throw XCTSkip("No default states to update")
        }

        try await crdtManager.updateProjectState(
            sdId: sdId,
            projectId: projectId,
            stateId: firstState.id,
            name: "Renamed State",
            color: "#FF0000"
        )

        let updatedInfo = try await crdtManager.loadProjectsInfo(sdId: sdId)
        let updatedProject = updatedInfo.projects.first { $0.id == projectId }
        let updatedState = updatedProject?.states.first { $0.id == firstState.id }

        XCTAssertEqual(updatedState?.name, "Renamed State")
    }

    func testRemoveProjectState() async throws {
        try await initializeProjectsDoc()
        let projectId = try await crdtManager.createProject(
            sdId: sdId,
            name: "State Remove Test",
            slugPrefix: "SRM"
        )

        // Add a custom state first
        try await crdtManager.addProjectState(
            sdId: sdId,
            projectId: projectId,
            stateId: "removable-state",
            name: "To Remove",
            color: "#999999",
            isTerminal: false,
            order: 99
        )

        let beforeInfo = try await crdtManager.loadProjectsInfo(sdId: sdId)
        let beforeCount = beforeInfo.projects.first { $0.id == projectId }?.states.count ?? 0

        try await crdtManager.removeProjectState(
            sdId: sdId,
            projectId: projectId,
            stateId: "removable-state"
        )

        let afterInfo = try await crdtManager.loadProjectsInfo(sdId: sdId)
        let afterCount = afterInfo.projects.first { $0.id == projectId }?.states.count ?? 0

        XCTAssertEqual(afterCount, beforeCount - 1, "State count should decrease by 1")
    }

    // MARK: - Type Configuration Tests

    func testAddProjectType() async throws {
        try await initializeProjectsDoc()
        let projectId = try await crdtManager.createProject(
            sdId: sdId,
            name: "Type Test",
            slugPrefix: "TYP"
        )

        let projectsInfo = try await crdtManager.loadProjectsInfo(sdId: sdId)
        let initialTypeCount = projectsInfo.projects.first { $0.id == projectId }?.types.count ?? 0

        try await crdtManager.addProjectType(
            sdId: sdId,
            projectId: projectId,
            typeId: "custom-type-1",
            name: "Epic",
            icon: "star",
            order: initialTypeCount
        )

        let updatedInfo = try await crdtManager.loadProjectsInfo(sdId: sdId)
        let project = updatedInfo.projects.first { $0.id == projectId }
        let newType = project?.types.first { $0.id == "custom-type-1" }

        XCTAssertNotNil(newType, "New type should be added")
        XCTAssertEqual(newType?.name, "Epic")
    }

    func testUpdateProjectType() async throws {
        try await initializeProjectsDoc()
        let projectId = try await crdtManager.createProject(
            sdId: sdId,
            name: "Type Update Test",
            slugPrefix: "TUP"
        )

        // Get a default type to update
        let projectsInfo = try await crdtManager.loadProjectsInfo(sdId: sdId)
        let project = projectsInfo.projects.first { $0.id == projectId }
        guard let firstType = project?.types.first else {
            throw XCTSkip("No default types to update")
        }

        try await crdtManager.updateProjectType(
            sdId: sdId,
            projectId: projectId,
            typeId: firstType.id,
            name: "Renamed Type",
            icon: "bolt"
        )

        let updatedInfo = try await crdtManager.loadProjectsInfo(sdId: sdId)
        let updatedProject = updatedInfo.projects.first { $0.id == projectId }
        let updatedType = updatedProject?.types.first { $0.id == firstType.id }

        XCTAssertEqual(updatedType?.name, "Renamed Type")
    }

    func testRemoveProjectType() async throws {
        try await initializeProjectsDoc()
        let projectId = try await crdtManager.createProject(
            sdId: sdId,
            name: "Type Remove Test",
            slugPrefix: "TRM"
        )

        // Add a custom type first
        try await crdtManager.addProjectType(
            sdId: sdId,
            projectId: projectId,
            typeId: "removable-type",
            name: "To Remove",
            icon: "trash",
            order: 99
        )

        let beforeInfo = try await crdtManager.loadProjectsInfo(sdId: sdId)
        let beforeCount = beforeInfo.projects.first { $0.id == projectId }?.types.count ?? 0

        try await crdtManager.removeProjectType(
            sdId: sdId,
            projectId: projectId,
            typeId: "removable-type"
        )

        let afterInfo = try await crdtManager.loadProjectsInfo(sdId: sdId)
        let afterCount = afterInfo.projects.first { $0.id == projectId }?.types.count ?? 0

        XCTAssertEqual(afterCount, beforeCount - 1, "Type count should decrease by 1")
    }

    // MARK: - Board Parsing Tests

    func testCreateProjectWithBoard_ParsesBoardType() async throws {
        try await initializeProjectsDoc()
        // Create project with a state-based board by calling the bridge directly
        let projectId = try await crdtManager.createProjectWithBoard(
            sdId: sdId,
            name: "Board Test",
            slugPrefix: "BRD",
            boardName: "Main Board",
            boardType: "state-based"
        )

        let projectsInfo = try await crdtManager.loadProjectsInfo(sdId: sdId)
        let project = projectsInfo.projects.first { $0.id == projectId }
        XCTAssertNotNil(project, "Project should exist")

        XCTAssertFalse(project!.boards.isEmpty, "Project should have boards")
        let board = project!.boards.first!
        XCTAssertEqual(board.name, "Main Board")
        XCTAssertEqual(board.boardType, "state-based")
    }

    func testCreateProjectWithBoard_ParsesColumns() async throws {
        try await initializeProjectsDoc()
        let projectId = try await crdtManager.createProjectWithBoard(
            sdId: sdId,
            name: "Column Test",
            slugPrefix: "COL",
            boardName: "Test Board",
            boardType: "state-based"
        )

        let projectsInfo = try await crdtManager.loadProjectsInfo(sdId: sdId)
        let project = projectsInfo.projects.first { $0.id == projectId }
        XCTAssertNotNil(project, "Project should exist")

        let board = project!.boards.first!
        // Board should have columns matching the default states (todo, in-progress, done)
        XCTAssertGreaterThanOrEqual(board.columns.count, 3, "Board should have at least 3 columns")

        // Verify columns have proper fields
        let firstCol = board.columns.first!
        XCTAssertFalse(firstCol.id.isEmpty, "Column should have an ID")
        XCTAssertFalse(firstCol.name.isEmpty, "Column should have a name")
        XCTAssertNotNil(firstCol.stateId, "State-based column should have a stateId")
    }

    func testCreateProjectWithCustomBoard_ParsesBoardType() async throws {
        try await initializeProjectsDoc()
        let projectId = try await crdtManager.createProjectWithBoard(
            sdId: sdId,
            name: "Custom Board Test",
            slugPrefix: "CBT",
            boardName: "Custom Board",
            boardType: "custom"
        )

        let projectsInfo = try await crdtManager.loadProjectsInfo(sdId: sdId)
        let project = projectsInfo.projects.first { $0.id == projectId }
        let board = project!.boards.first!
        XCTAssertEqual(board.boardType, "custom")
    }

    // MARK: - Board CRUD Tests

    func testAddBoard_AppearsInProject() async throws {
        try await initializeProjectsDoc()
        let projectId = try await crdtManager.createProject(
            sdId: sdId,
            name: "Board CRUD Test",
            slugPrefix: "BCR"
        )

        // Get existing states for column creation
        let projectsInfo = try await crdtManager.loadProjectsInfo(sdId: sdId)
        let project = projectsInfo.projects.first { $0.id == projectId }!
        let states = project.states

        let board = KanbanBoardConfig(
            id: "test-board-1",
            name: "Sprint Board",
            boardType: "state-based",
            columns: states.map { state in
                KanbanColumnConfig(
                    id: "col-\(state.id)",
                    name: state.name,
                    stateId: state.id,
                    filter: nil,
                    color: state.color,
                    sortOrder: state.sortOrder
                )
            }
        )

        try await crdtManager.addBoard(sdId: sdId, projectId: projectId, board: board)

        let updatedInfo = try await crdtManager.loadProjectsInfo(sdId: sdId)
        let updatedProject = updatedInfo.projects.first { $0.id == projectId }!
        XCTAssertEqual(updatedProject.boards.count, 1)
        XCTAssertEqual(updatedProject.boards.first?.name, "Sprint Board")
        XCTAssertEqual(updatedProject.boards.first?.boardType, "state-based")
        XCTAssertEqual(updatedProject.boards.first?.columns.count, states.count)
    }

    // MARK: - Column Sort (GH #54)

    private static let prioritySort = #"{"criteria":[{"key":"priority","direction":"asc"}]}"#

    private func makeSortBoardProject() async throws -> (projectId: String, boardId: String) {
        try await initializeProjectsDoc()
        let projectId = try await crdtManager.createProject(
            sdId: sdId, name: "Sort Test", slugPrefix: "SRT")
        let board = KanbanBoardConfig(
            id: "sort-board",
            name: "Sort Board",
            boardType: "custom",
            columns: [
                KanbanColumnConfig(id: "sorted", name: "Sorted", stateId: nil, filter: nil,
                                   color: nil, sortOrder: 0, sort: Self.prioritySort),
                KanbanColumnConfig(id: "manual", name: "Manual", stateId: nil, filter: nil,
                                   color: nil, sortOrder: 1)
            ]
        )
        try await crdtManager.addBoard(sdId: sdId, projectId: projectId, board: board)
        return (projectId, "sort-board")
    }

    private func loadColumns(projectId: String, boardId: String) async throws -> [KanbanColumnConfig] {
        let info = try await crdtManager.loadProjectsInfo(sdId: sdId)
        let board = info.projects.first { $0.id == projectId }!.boards.first { $0.id == boardId }!
        return board.columns.sorted { $0.sortOrder < $1.sortOrder }
    }

    func testColumnSort_RoundTripsThroughCRDT_andMissingMeansNoSort() async throws {
        let (projectId, boardId) = try await makeSortBoardProject()
        let columns = try await loadColumns(projectId: projectId, boardId: boardId)
        XCTAssertEqual(columns[0].sort, Self.prioritySort)
        XCTAssertNil(columns[1].sort, "a column written without a sort (or by a desktop that predates it) reads as no sort")
    }

    func testColumnSort_UpdateSetsAndEmptyStringClears() async throws {
        let (projectId, boardId) = try await makeSortBoardProject()
        let tagSort = ##"{"criteria":[{"key":"tag","direction":"desc","tagPrefix":"#pr-","tagMode":"natural"}]}"##

        try await crdtManager.updateBoardColumn(
            sdId: sdId, projectId: projectId, boardId: boardId, columnId: "manual", sort: tagSort)
        var columns = try await loadColumns(projectId: projectId, boardId: boardId)
        XCTAssertEqual(columns[1].sort, tagSort)

        // Renaming must not touch the sort
        try await crdtManager.updateBoardColumn(
            sdId: sdId, projectId: projectId, boardId: boardId, columnId: "manual", name: "Renamed")
        columns = try await loadColumns(projectId: projectId, boardId: boardId)
        XCTAssertEqual(columns[1].sort, tagSort)

        try await crdtManager.updateBoardColumn(
            sdId: sdId, projectId: projectId, boardId: boardId, columnId: "manual", sort: "")
        columns = try await loadColumns(projectId: projectId, boardId: boardId)
        XCTAssertNil(columns[1].sort)
        XCTAssertEqual(columns[0].sort, Self.prioritySort, "other columns keep their sort")
    }

    func testColumnSort_SavedToAndReadFromDatabase() throws {
        // Own database: this class's setUp doesn't create one, and the shared one may belong to
        // (or have been removed by) another test class.
        try DatabaseManager.shared.setupDatabase(at: tempDir.appendingPathComponent("sort-test.sqlite"))
        let projectId = "sort-db-\(UUID().uuidString.prefix(8))"
        let project = Project(
            id: projectId, sdId: sdId, name: "Sort DB", slugPrefix: "SDB",
            defaultFolderId: nil, createdAt: Date(), modifiedAt: Date(),
            states: [], types: [],
            boards: [KanbanBoardConfig(
                id: "b", name: "B", boardType: "custom",
                columns: [
                    KanbanColumnConfig(id: "c1", name: "One", stateId: nil, filter: nil,
                                       color: nil, sortOrder: 0, sort: Self.prioritySort),
                    KanbanColumnConfig(id: "c2", name: "Two", stateId: nil, filter: nil,
                                       color: nil, sortOrder: 1)
                ])]
        )
        try DatabaseManager.shared.saveProject(project)

        let columns = try DatabaseManager.shared.getProjectBoards(projectId: projectId)[0].columns
            .sorted { $0.sortOrder < $1.sortOrder }
        XCTAssertEqual(columns[0].sort, Self.prioritySort)
        XCTAssertNil(columns[1].sort)
    }

    func testUpdateBoard_ChangesName() async throws {
        try await initializeProjectsDoc()
        let projectId = try await crdtManager.createProjectWithBoard(
            sdId: sdId,
            name: "Update Board Test",
            slugPrefix: "UBT",
            boardName: "Original",
            boardType: "state-based"
        )

        let projectsInfo = try await crdtManager.loadProjectsInfo(sdId: sdId)
        let boardId = projectsInfo.projects.first { $0.id == projectId }!.boards.first!.id

        try await crdtManager.updateBoard(sdId: sdId, projectId: projectId, boardId: boardId, name: "Renamed Board")

        let updatedInfo = try await crdtManager.loadProjectsInfo(sdId: sdId)
        let updatedBoard = updatedInfo.projects.first { $0.id == projectId }!.boards.first!
        XCTAssertEqual(updatedBoard.name, "Renamed Board")
    }

    func testRemoveBoard_RemovesFromProject() async throws {
        try await initializeProjectsDoc()
        let projectId = try await crdtManager.createProjectWithBoard(
            sdId: sdId,
            name: "Remove Board Test",
            slugPrefix: "RBT",
            boardName: "To Remove",
            boardType: "state-based"
        )

        let projectsInfo = try await crdtManager.loadProjectsInfo(sdId: sdId)
        let boardId = projectsInfo.projects.first { $0.id == projectId }!.boards.first!.id

        try await crdtManager.removeBoard(sdId: sdId, projectId: projectId, boardId: boardId)

        let updatedInfo = try await crdtManager.loadProjectsInfo(sdId: sdId)
        let updatedProject = updatedInfo.projects.first { $0.id == projectId }!
        XCTAssertTrue(updatedProject.boards.isEmpty, "Board should be removed")
    }

    // MARK: - Column CRUD Tests

    func testAddBoardColumn_AppearsInBoard() async throws {
        try await initializeProjectsDoc()
        let projectId = try await crdtManager.createProjectWithBoard(
            sdId: sdId,
            name: "Column CRUD Test",
            slugPrefix: "CCR",
            boardName: "Test Board",
            boardType: "state-based"
        )

        let projectsInfo = try await crdtManager.loadProjectsInfo(sdId: sdId)
        let board = projectsInfo.projects.first { $0.id == projectId }!.boards.first!
        let initialColCount = board.columns.count

        let newColumn = KanbanColumnConfig(
            id: "new-col-1",
            name: "Review",
            stateId: nil,
            filter: nil,
            color: "#FF9800",
            sortOrder: initialColCount
        )

        try await crdtManager.addBoardColumn(sdId: sdId, projectId: projectId, boardId: board.id, column: newColumn)

        let updatedInfo = try await crdtManager.loadProjectsInfo(sdId: sdId)
        let updatedBoard = updatedInfo.projects.first { $0.id == projectId }!.boards.first!
        XCTAssertEqual(updatedBoard.columns.count, initialColCount + 1)

        let addedCol = updatedBoard.columns.first { $0.id == "new-col-1" }
        XCTAssertNotNil(addedCol)
        XCTAssertEqual(addedCol?.name, "Review")
    }

    func testRemoveBoardColumn_RemovesFromBoard() async throws {
        try await initializeProjectsDoc()
        let projectId = try await crdtManager.createProjectWithBoard(
            sdId: sdId,
            name: "Col Remove Test",
            slugPrefix: "CRM",
            boardName: "Test Board",
            boardType: "state-based"
        )

        let projectsInfo = try await crdtManager.loadProjectsInfo(sdId: sdId)
        let board = projectsInfo.projects.first { $0.id == projectId }!.boards.first!
        let initialColCount = board.columns.count
        let colToRemove = board.columns.first!

        try await crdtManager.removeBoardColumn(sdId: sdId, projectId: projectId, boardId: board.id, columnId: colToRemove.id)

        let updatedInfo = try await crdtManager.loadProjectsInfo(sdId: sdId)
        let updatedBoard = updatedInfo.projects.first { $0.id == projectId }!.boards.first!
        XCTAssertEqual(updatedBoard.columns.count, initialColCount - 1)
        XCTAssertNil(updatedBoard.columns.first { $0.id == colToRemove.id })
    }

    // MARK: - Archive/Restore Tests

    func testArchiveProject() async throws {
        try await initializeProjectsDoc()
        let projectId = try await crdtManager.createProject(
            sdId: sdId,
            name: "Archive Test",
            slugPrefix: "ARC"
        )

        try await crdtManager.archiveProject(sdId: sdId, projectId: projectId)

        let projectsInfo = try await crdtManager.loadProjectsInfo(sdId: sdId)
        let project = projectsInfo.projects.first { $0.id == projectId }

        XCTAssertNotNil(project, "Archived project should still be loadable")
        XCTAssertTrue(project?.deleted == true, "Archived project should be marked as deleted")
    }

    func testRestoreProject() async throws {
        try await initializeProjectsDoc()
        let projectId = try await crdtManager.createProject(
            sdId: sdId,
            name: "Restore Test",
            slugPrefix: "RST"
        )

        // Archive first
        try await crdtManager.archiveProject(sdId: sdId, projectId: projectId)

        // Then restore
        try await crdtManager.restoreProject(sdId: sdId, projectId: projectId)

        let projectsInfo = try await crdtManager.loadProjectsInfo(sdId: sdId)
        let project = projectsInfo.projects.first { $0.id == projectId }

        XCTAssertNotNil(project, "Restored project should exist")
        XCTAssertTrue(project?.deleted == false || project?.deleted == nil, "Restored project should not be marked as deleted")
    }
}
