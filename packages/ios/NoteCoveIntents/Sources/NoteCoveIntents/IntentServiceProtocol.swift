/// Stateless adapter protocol between App Intents and the CRDT/database layer.
/// The iOS app target provides the concrete conformance; the package declares the contract.
public protocol IntentServiceProtocol: Sendable {

    // MARK: - Notes

    func createNote(
        title: String,
        content: String?,
        contentFormat: ContentFormat,
        folderId: String?,
        storageDirectoryId: String?
    ) async throws -> NoteResult

    func findNotes(
        query: String?,
        folderId: String?,
        storageDirectoryId: String?
    ) async throws -> [NoteResult]

    func findNotesByTitle(
        title: String,
        folderId: String?,
        storageDirectoryId: String?
    ) async throws -> [NoteResult]

    func getNote(id: String) async throws -> NoteResult

    func getNoteContent(id: String, format: ContentFormat) async throws -> String

    func appendToNote(
        id: String,
        text: String,
        format: ContentFormat
    ) async throws -> NoteResult

    func editNote(
        id: String,
        content: String,
        format: ContentFormat
    ) async throws -> NoteResult

    func deleteNote(id: String, storageDirectoryId: String) async throws

    /// Same-SD move only. Throws IntentError.crossSDMoveNotSupported when folder is in a different SD.
    func moveNote(
        id: String,
        toFolderId: String,
        storageDirectoryId: String
    ) async throws -> NoteResult

    func setNotePinned(
        id: String,
        storageDirectoryId: String,
        pinned: Bool
    ) async throws -> NoteResult

    // MARK: - Folders

    func createFolder(
        name: String,
        parentFolderId: String?,
        storageDirectoryId: String?
    ) async throws -> FolderResult

    func findFolders(
        query: String?,
        storageDirectoryId: String?
    ) async throws -> [FolderResult]

    func getFolder(id: String, storageDirectoryId: String) async throws -> FolderResult

    func renameFolder(
        id: String,
        storageDirectoryId: String,
        newName: String
    ) async throws -> FolderResult

    func deleteFolder(id: String, storageDirectoryId: String) async throws

    func getStorageDirectories() async throws -> [StorageDirectoryResult]

    // MARK: - Tasks

    func createTask(
        title: String,
        projectId: String,
        stateId: String?,
        priority: Int?,
        folderId: String?,
        content: String?,
        contentFormat: ContentFormat
    ) async throws -> TaskResult

    func findTasks(
        query: String?,
        projectId: String?,
        stateId: String?,
        folderId: String?,
        limit: Int
    ) async throws -> [TaskResult]

    func getTask(id: String) async throws -> TaskResult

    func getTaskContent(id: String, format: ContentFormat) async throws -> String

    func updateTask(
        id: String,
        title: String?,
        stateId: String?,
        priority: Int?,
        content: String?,
        contentFormat: ContentFormat
    ) async throws -> TaskResult

    func deleteTask(id: String) async throws

    func getReadyTasks(projectId: String?, minPriority: Int?, limit: Int) async throws -> [TaskResult]

    func addComment(taskId: String, content: String) async throws -> CommentResult

    func addBlocker(taskId: String, blockerTaskId: String) async throws

    func removeBlocker(taskId: String, blockerTaskId: String) async throws

    // MARK: - Projects

    func findProjects() async throws -> [ProjectResult]

    func getProject(id: String) async throws -> ProjectResult

    // MARK: - Search

    func unifiedSearch(
        query: String,
        typeFilter: SearchTypeFilter,
        folderId: String?,
        limit: Int
    ) async throws -> [SearchResultItem]

    // MARK: - Navigation

    func navigateToNote(id: String) async throws
    func navigateToTask(id: String) async throws
    func navigateToFolder(id: String, sdId: String) async throws
}
