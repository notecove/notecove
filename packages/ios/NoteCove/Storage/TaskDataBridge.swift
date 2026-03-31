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

    func saveTaskUpdate(taskId: String, updateBase64: String) async throws {
        try await CRDTManager.shared.saveTaskUpdate(taskId: taskId, updateBase64: updateBase64)
    }

    func loadTaskStateForEditor(taskId: String, sdId: String) async throws -> String {
        try await CRDTManager.shared.loadTaskStateForEditor(taskId: taskId, sdId: sdId)
    }

    // MARK: - Task Properties

    func updateTaskTitle(taskId: String, title: String) async throws {
        try await CRDTManager.shared.updateTaskTitle(taskId: taskId, title: title)
    }

    func updateTaskState(taskId: String, stateId: String) async throws {
        try await CRDTManager.shared.updateTaskState(taskId: taskId, stateId: stateId)
    }

    func updateTaskPriority(taskId: String, priority: Int) async throws {
        try await CRDTManager.shared.updateTaskPriority(taskId: taskId, priority: priority)
    }

    func updateTaskType(taskId: String, typeId: String?) async throws {
        try await CRDTManager.shared.updateTaskType(taskId: taskId, typeId: typeId)
    }

    // MARK: - Task Relationships

    func setTaskParent(taskId: String, parentTaskId: String?) async throws {
        try await CRDTManager.shared.setTaskParent(taskId: taskId, parentTaskId: parentTaskId)
    }

    func addBlockingTask(taskId: String, blockerTaskId: String) async throws {
        try await CRDTManager.shared.addBlockingTask(taskId: taskId, blockerTaskId: blockerTaskId)
    }

    func removeBlockingTask(taskId: String, blockerTaskId: String) async throws {
        try await CRDTManager.shared.removeBlockingTask(taskId: taskId, blockerTaskId: blockerTaskId)
    }

    func addDiscoveredFromTask(taskId: String, sourceTaskId: String) async throws {
        try await CRDTManager.shared.addDiscoveredFromTask(taskId: taskId, sourceTaskId: sourceTaskId)
    }

    func removeDiscoveredFromTask(taskId: String, sourceTaskId: String) async throws {
        try await CRDTManager.shared.removeDiscoveredFromTask(taskId: taskId, sourceTaskId: sourceTaskId)
    }

    // MARK: - Task Movement

    func moveTaskToProject(taskId: String, projectId: String, stateId: String, typeId: String?, folderId: String?) async throws {
        try await CRDTManager.shared.moveTaskToProject(taskId: taskId, projectId: projectId, stateId: stateId, typeId: typeId, folderId: folderId)
    }

    func updateTaskBoardPosition(taskId: String, boardId: String, columnId: String, position: Double) async throws {
        try await CRDTManager.shared.updateTaskBoardPosition(taskId: taskId, boardId: boardId, columnId: columnId, position: position)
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
    func addCommentThread(noteId: String, thread: CommentThreadInput, itemType: String = "task") async throws -> String {
        try await CRDTManager.shared.addCommentThread(noteId: noteId, thread: thread, itemType: itemType)
    }

    func updateCommentThread(noteId: String, threadId: String, updates: CommentThreadUpdate, itemType: String = "task") async throws {
        try await CRDTManager.shared.updateCommentThread(noteId: noteId, threadId: threadId, updates: updates, itemType: itemType)
    }

    func deleteCommentThread(noteId: String, threadId: String, itemType: String = "task") async throws {
        try await CRDTManager.shared.deleteCommentThread(noteId: noteId, threadId: threadId, itemType: itemType)
    }

    @discardableResult
    func addCommentReply(noteId: String, threadId: String, reply: CommentReplyInput, itemType: String = "task") async throws -> String {
        try await CRDTManager.shared.addCommentReply(noteId: noteId, threadId: threadId, reply: reply, itemType: itemType)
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
