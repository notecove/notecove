import Foundation

/// Bridge for board/kanban operations — Views call this instead of CRDTManager directly.
/// See ADR/architecture/data-flow.md: UI writes go through middle layer (bridges).
@MainActor
final class BoardDataBridge {
    static let shared = BoardDataBridge()
    private init() {}

    // MARK: - Initialization

    func initialize() throws {
        try CRDTManager.shared.initialize()
    }

    var isInitialized: Bool {
        CRDTManager.shared.isInitialized
    }

    // MARK: - Board CRUD

    func addBoard(sdId: String, projectId: String, board: KanbanBoardConfig) throws {
        try CRDTManager.shared.addBoard(sdId: sdId, projectId: projectId, board: board)
    }

    func updateBoard(sdId: String, projectId: String, boardId: String, name: String? = nil, boardType: String? = nil) throws {
        try CRDTManager.shared.updateBoard(sdId: sdId, projectId: projectId, boardId: boardId, name: name, boardType: boardType)
    }

    func removeBoard(sdId: String, projectId: String, boardId: String) throws {
        try CRDTManager.shared.removeBoard(sdId: sdId, projectId: projectId, boardId: boardId)
    }

    // MARK: - Board Columns

    func addBoardColumn(sdId: String, projectId: String, boardId: String, column: KanbanColumnConfig) throws {
        try CRDTManager.shared.addBoardColumn(sdId: sdId, projectId: projectId, boardId: boardId, column: column)
    }

    func updateBoardColumn(sdId: String, projectId: String, boardId: String, columnId: String, name: String? = nil, stateId: String? = nil, filter: String? = nil, color: String? = nil, order: Int? = nil) throws {
        try CRDTManager.shared.updateBoardColumn(sdId: sdId, projectId: projectId, boardId: boardId, columnId: columnId, name: name, stateId: stateId, filter: filter, color: color, order: order)
    }

    func removeBoardColumn(sdId: String, projectId: String, boardId: String, columnId: String) throws {
        try CRDTManager.shared.removeBoardColumn(sdId: sdId, projectId: projectId, boardId: boardId, columnId: columnId)
    }

    func reorderBoardColumns(sdId: String, projectId: String, boardId: String, columnIds: [String]) throws {
        try CRDTManager.shared.reorderBoardColumns(sdId: sdId, projectId: projectId, boardId: boardId, columnIds: columnIds)
    }
}
