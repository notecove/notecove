import Foundation

/// Bridge for note operations — Views call this instead of CRDTManager directly.
/// See ADR/architecture/data-flow.md: UI writes go through middle layer (bridges).
@MainActor
final class NoteDataBridge {
    static let shared = NoteDataBridge()
    private init() {}

    // MARK: - Initialization

    func initialize() async throws {
        try await CRDTManager.shared.initialize()
    }

    func loadNoteStateForEditor(noteId: String, sdId: String) async throws -> String {
        try await CRDTManager.shared.loadNoteStateForEditor(noteId: noteId, sdId: sdId)
    }

    @discardableResult
    func createNewNote(folderId: String? = nil) async throws -> String {
        try await CRDTManager.shared.createNewNote(folderId: folderId)
    }

    // MARK: - Lifecycle

    func saveSnapshotAndUpdateMetadata(noteId: String, sdId: String) async {
        await CRDTManager.shared.saveSnapshotAndUpdateMetadata(noteId: noteId, sdId: sdId)
    }

    func closeNote(noteId: String) async {
        await CRDTManager.shared.closeNote(noteId: noteId)
    }

    func saveNoteUpdate(noteId: String, updateBase64: String, sdId: String) async throws {
        try await CRDTManager.shared.saveNoteUpdate(noteId: noteId, updateBase64: updateBase64, sdId: sdId)
    }

    func applyNoteUpdateToBridge(noteId: String, updateBase64: String) async {
        await CRDTManager.shared.applyNoteUpdateToBridge(noteId: noteId, updateBase64: updateBase64)
    }

    // MARK: - Note Actions

    func togglePinNote(noteId: String, sdId: String) async throws {
        try await CRDTManager.shared.togglePinNote(noteId: noteId, sdId: sdId)
    }

    func moveNoteToFolder(noteId: String, sdId: String, folderId: String?) async throws {
        try await CRDTManager.shared.moveNoteToFolder(noteId: noteId, sdId: sdId, folderId: folderId)
    }

    func deleteNote(noteId: String, sdId: String) async throws {
        try await CRDTManager.shared.deleteNote(noteId: noteId, sdId: sdId)
    }

    func restoreNote(noteId: String, sdId: String) async throws {
        try await CRDTManager.shared.restoreNote(noteId: noteId, sdId: sdId)
    }

    func permanentlyDeleteNote(noteId: String, sdId: String) async throws {
        try await CRDTManager.shared.permanentlyDeleteNote(noteId: noteId, sdId: sdId)
    }

    // MARK: - Comments

    @discardableResult
    func addCommentThread(noteId: String, thread: CommentThreadInput, sdId: String, itemType: String = "note") async throws -> String {
        try await CRDTManager.shared.addCommentThread(noteId: noteId, thread: thread, itemType: itemType, sdId: sdId)
    }

    func updateCommentThread(noteId: String, threadId: String, updates: CommentThreadUpdate, sdId: String, itemType: String = "note") async throws {
        try await CRDTManager.shared.updateCommentThread(noteId: noteId, threadId: threadId, updates: updates, itemType: itemType, sdId: sdId)
    }

    func deleteCommentThread(noteId: String, threadId: String, sdId: String, itemType: String = "note") async throws {
        try await CRDTManager.shared.deleteCommentThread(noteId: noteId, threadId: threadId, itemType: itemType, sdId: sdId)
    }

    @discardableResult
    func addCommentReply(noteId: String, threadId: String, reply: CommentReplyInput, sdId: String, itemType: String = "note") async throws -> String {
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
