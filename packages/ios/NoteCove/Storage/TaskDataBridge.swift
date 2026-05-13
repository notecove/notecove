import Foundation

/// Bridge for task operations — Views call this instead of CRDTManager directly.
/// See ADR/architecture/data-flow.md: UI writes go through middle layer (bridges).
@MainActor
final class TaskDataBridge {
    static let shared = TaskDataBridge()
    private init() {}

    // MARK: - Initialization

    func initialize() async throws {
        try await CRDTManager.shared.initialize()
    }

    func loadTaskState(taskId: String, sdId: String) async throws -> String {
        try await CRDTManager.shared.loadTaskState(taskId: taskId, sdId: sdId)
    }

    // MARK: - Lifecycle

    func saveTaskSnapshotAndUpdateMetadata(taskId: String, sdId: String) async {
        await CRDTManager.shared.saveTaskSnapshotAndUpdateMetadata(taskId: taskId, sdId: sdId)
    }

    func closeTask(taskId: String) async {
        await CRDTManager.shared.closeNote(noteId: taskId)
    }

    func saveTaskUpdate(taskId: String, updateBase64: String, sdId: String) async throws {
        try await CRDTManager.shared.saveTaskUpdate(taskId: taskId, updateBase64: updateBase64, sdId: sdId)
    }

    func loadTaskStateForEditor(taskId: String, sdId: String) async throws -> String {
        try await CRDTManager.shared.loadTaskStateForEditor(taskId: taskId, sdId: sdId)
    }

    // MARK: - Task Properties

    func updateTaskTitle(taskId: String, sdId: String, title: String) async throws {
        try await CRDTManager.shared.updateTaskTitle(taskId: taskId, sdId: sdId, title: title)
    }

    func updateTaskDescription(taskId: String, sdId: String, description: String) async throws {
        try await CRDTManager.shared.updateTaskDescription(taskId: taskId, sdId: sdId, description: description)
    }

    func updateTaskState(taskId: String, sdId: String, stateId: String) async throws {
        try await CRDTManager.shared.updateTaskState(taskId: taskId, sdId: sdId, stateId: stateId)
    }

    func updateTaskPriority(taskId: String, sdId: String, priority: Int) async throws {
        try await CRDTManager.shared.updateTaskPriority(taskId: taskId, sdId: sdId, priority: priority)
    }

    func updateTaskType(taskId: String, sdId: String, typeId: String?) async throws {
        try await CRDTManager.shared.updateTaskType(taskId: taskId, sdId: sdId, typeId: typeId)
    }

    func updateTaskTypes(taskId: String, sdId: String, typeIds: [String]) async throws {
        try await CRDTManager.shared.updateTaskTypes(taskId: taskId, sdId: sdId, typeIds: typeIds)
    }

    // MARK: - Task Relationships

    func setTaskParent(taskId: String, sdId: String, parentTaskId: String?) async throws {
        try await CRDTManager.shared.setTaskParent(taskId: taskId, sdId: sdId, parentTaskId: parentTaskId)
    }

    func addBlockingTask(taskId: String, sdId: String, blockerTaskId: String) async throws {
        try await CRDTManager.shared.addBlockingTask(taskId: taskId, sdId: sdId, blockerTaskId: blockerTaskId)
    }

    func removeBlockingTask(taskId: String, sdId: String, blockerTaskId: String) async throws {
        try await CRDTManager.shared.removeBlockingTask(taskId: taskId, sdId: sdId, blockerTaskId: blockerTaskId)
    }

    func addDiscoveredFromTask(taskId: String, sdId: String, sourceTaskId: String) async throws {
        try await CRDTManager.shared.addDiscoveredFromTask(taskId: taskId, sdId: sdId, sourceTaskId: sourceTaskId)
    }

    func removeDiscoveredFromTask(taskId: String, sdId: String, sourceTaskId: String) async throws {
        try await CRDTManager.shared.removeDiscoveredFromTask(taskId: taskId, sdId: sdId, sourceTaskId: sourceTaskId)
    }

    // MARK: - Task Movement

    func moveTaskToProject(taskId: String, sdId: String, projectId: String, stateId: String, typeId: String?, folderId: String?) async throws {
        try await CRDTManager.shared.moveTaskToProject(taskId: taskId, sdId: sdId, projectId: projectId, stateId: stateId, typeId: typeId, folderId: folderId)
    }

    func updateTaskBoardPosition(taskId: String, sdId: String, boardId: String, columnId: String, position: Double) async throws {
        try await CRDTManager.shared.updateTaskBoardPosition(taskId: taskId, sdId: sdId, boardId: boardId, columnId: columnId, position: position)
    }

    func removeTaskBoardPosition(taskId: String, sdId: String, boardId: String) async throws {
        try await CRDTManager.shared.removeTaskBoardPosition(taskId: taskId, sdId: sdId, boardId: boardId)
    }

    // MARK: - Task CRUD

    @discardableResult
    func createNewTask(folderId: String? = nil, projectId: String? = nil) async throws -> String {
        try await CRDTManager.shared.createNewTask(folderId: folderId, projectId: projectId)
    }

    func deleteTask(taskId: String, sdId: String) async throws {
        try await CRDTManager.shared.deleteTask(taskId: taskId, sdId: sdId)
    }

    func restoreTask(taskId: String, sdId: String) async throws {
        try await CRDTManager.shared.restoreTask(taskId: taskId, sdId: sdId)
    }

    func permanentlyDeleteTask(taskId: String, sdId: String) async throws {
        try await CRDTManager.shared.permanentlyDeleteTask(taskId: taskId, sdId: sdId)
    }

    // MARK: - Comments

    @discardableResult
    func addCommentThread(noteId: String, thread: CommentThreadInput, sdId: String, itemType: String = "task") async throws -> String {
        try await CRDTManager.shared.addCommentThread(noteId: noteId, thread: thread, itemType: itemType, sdId: sdId)
    }

    func updateCommentThread(noteId: String, threadId: String, updates: CommentThreadUpdate, sdId: String, itemType: String = "task") async throws {
        try await CRDTManager.shared.updateCommentThread(noteId: noteId, threadId: threadId, updates: updates, itemType: itemType, sdId: sdId)
    }

    func deleteCommentThread(noteId: String, threadId: String, sdId: String, itemType: String = "task") async throws {
        try await CRDTManager.shared.deleteCommentThread(noteId: noteId, threadId: threadId, itemType: itemType, sdId: sdId)
    }

    @discardableResult
    func addCommentReply(noteId: String, threadId: String, reply: CommentReplyInput, sdId: String, itemType: String = "task") async throws -> String {
        try await CRDTManager.shared.addCommentReply(noteId: noteId, threadId: threadId, reply: reply, itemType: itemType, sdId: sdId)
    }

    // MARK: - Comment Conversion Helpers

    static func recordToThread(_ record: CommentThreadRecord) -> CommentThread {
        CRDTManager.recordToThread(record)
    }

    static func threadToRecord(_ thread: CommentThread) -> CommentThreadRecord {
        CRDTManager.threadToRecord(thread)
    }

    static func recordToReply(_ record: CommentReplyRecord) -> CommentReply {
        CRDTManager.recordToReply(record)
    }

    // MARK: - Initialization Check

    var isInitialized: Bool {
        CRDTManager.shared.isInitialized
    }
}
