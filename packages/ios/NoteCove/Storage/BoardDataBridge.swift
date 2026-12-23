import Foundation

/// Bridge for board/kanban operations — Views call this instead of CRDTManager directly.
/// See ADR/architecture/data-flow.md: UI writes go through middle layer (bridges).
@MainActor
final class BoardDataBridge {
    static let shared = BoardDataBridge()
    private init() {}

    // MARK: - Initialization

    func initialize() async throws {
        try await CRDTManager.shared.initialize()
    }

    var isInitialized: Bool {
        CRDTManager.shared.isInitialized
    }

    // MARK: - Board CRUD

    func addBoard(sdId: String, projectId: String, board: KanbanBoardConfig) async throws {
        try await CRDTManager.shared.addBoard(sdId: sdId, projectId: projectId, board: board)
    }

    func updateBoard(sdId: String, projectId: String, boardId: String, name: String? = nil, boardType: String? = nil) async throws {
        try await CRDTManager.shared.updateBoard(sdId: sdId, projectId: projectId, boardId: boardId, name: name, boardType: boardType)
    }

    func removeBoard(sdId: String, projectId: String, boardId: String) async throws {
        try await CRDTManager.shared.removeBoard(sdId: sdId, projectId: projectId, boardId: boardId)
    }

    // MARK: - Board Columns

    func addBoardColumn(sdId: String, projectId: String, boardId: String, column: KanbanColumnConfig) async throws {
        try await CRDTManager.shared.addBoardColumn(sdId: sdId, projectId: projectId, boardId: boardId, column: column)
    }

    /// - Parameters:
    ///   - filter: `nil` leaves the column's filter unchanged (omitted from the bridge call) —
    ///     it does NOT clear it. To clear the filter, pass `"{}"` (matches every task), the same
    ///     "no filter" sentinel the desktop/CLI layer uses.
    ///   - sort: `nil` leaves the sort unchanged; `""` clears it (see `ProjectsDoc.updateColumn`).
    func updateBoardColumn(sdId: String, projectId: String, boardId: String, columnId: String, name: String? = nil, stateId: String? = nil, filter: String? = nil, color: String? = nil, order: Int? = nil, sort: String? = nil) async throws {
        try await CRDTManager.shared.updateBoardColumn(sdId: sdId, projectId: projectId, boardId: boardId, columnId: columnId, name: name, stateId: stateId, filter: filter, color: color, order: order, sort: sort)
    }

    func removeBoardColumn(sdId: String, projectId: String, boardId: String, columnId: String) async throws {
        try await CRDTManager.shared.removeBoardColumn(sdId: sdId, projectId: projectId, boardId: boardId, columnId: columnId)
    }

    func reorderBoardColumns(sdId: String, projectId: String, boardId: String, columnIds: [String]) async throws {
        try await CRDTManager.shared.reorderBoardColumns(sdId: sdId, projectId: projectId, boardId: boardId, columnIds: columnIds)
    }
}
