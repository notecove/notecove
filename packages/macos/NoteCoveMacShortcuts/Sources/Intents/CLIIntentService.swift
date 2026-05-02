import Foundation
import NoteCoveIntents

/// macOS implementation of IntentServiceProtocol.
/// Proxies all 24+ intent operations to the Electron desktop app via the CLI HTTP API.
public final class CLIIntentService: IntentServiceProtocol, @unchecked Sendable {
    private let client: CLIAPIClient

    public init(client: CLIAPIClient) {
        self.client = client
    }

    // MARK: - Notes

    public func createNote(title: String, content: String?, contentFormat: ContentFormat,
                           folderId: String?, storageDirectoryId: String?) async throws -> NoteResult {
        var noteContent = "# \(title)"
        if let body = content, !body.isEmpty {
            noteContent += "\n\n\(body)"
        }
        let response = try await client.createNote(
            folderId: folderId,
            sdId: storageDirectoryId,
            content: noteContent,
            contentFormat: contentFormat.rawCLIValue
        )
        return NoteResult(from: response)
    }

    public func findNotes(query: String?, folderId: String?,
                          storageDirectoryId: String?) async throws -> [NoteResult] {
        let notes: [CLINoteResponse]
        if let q = query, !q.isEmpty {
            notes = try await client.searchNotes(query: q, folderId: folderId)
        } else {
            notes = try await client.getNotes(folderId: folderId, sdId: storageDirectoryId)
        }
        return notes.compactMap { n -> NoteResult? in
            if let sd = storageDirectoryId, n.sdId != sd { return nil }
            return NoteResult(from: n)
        }
    }

    public func findNotesByTitle(title: String, folderId: String?,
                                 storageDirectoryId: String?) async throws -> [NoteResult] {
        let notes = try await client.searchNotes(query: title, folderId: folderId)
        return notes.compactMap { n -> NoteResult? in
            guard n.title.localizedCaseInsensitiveContains(title) else { return nil }
            if let sd = storageDirectoryId, n.sdId != sd { return nil }
            return NoteResult(from: n)
        }
    }

    public func getNote(id: String) async throws -> NoteResult {
        let response = try await client.getNote(id: id)
        return NoteResult(from: response)
    }

    public func getNoteContent(id: String, format: ContentFormat) async throws -> String {
        let response = try await client.getNote(id: id)
        return response.title
    }

    public func appendToNote(id: String, text: String, format: ContentFormat) async throws -> NoteResult {
        let response = try await client.updateNote(id: id, updates: CLINoteUpdateInput(
            title: nil, content: nil, appendContent: text,
            contentFormat: format.rawCLIValue, pinned: nil, folderId: nil, replace: false
        ))
        return NoteResult(from: response)
    }

    public func editNote(id: String, content: String, format: ContentFormat) async throws -> NoteResult {
        let response = try await client.updateNote(id: id, updates: CLINoteUpdateInput(
            title: nil, content: content, appendContent: nil,
            contentFormat: format.rawCLIValue, pinned: nil, folderId: nil, replace: true
        ))
        return NoteResult(from: response)
    }

    public func deleteNote(id: String, storageDirectoryId: String) async throws {
        try await client.deleteNote(id: id)
    }

    public func moveNote(id: String, toFolderId: String,
                         storageDirectoryId: String) async throws -> NoteResult {
        let response = try await client.updateNote(id: id, updates: CLINoteUpdateInput(
            title: nil, content: nil, appendContent: nil,
            contentFormat: nil, pinned: nil, folderId: toFolderId, replace: false
        ))
        guard response.sdId == storageDirectoryId else {
            throw IntentError.crossSDMoveNotSupported
        }
        return NoteResult(from: response)
    }

    public func setNotePinned(id: String, storageDirectoryId: String,
                              pinned: Bool) async throws -> NoteResult {
        let response = try await client.setNotePinned(id: id, pinned: pinned)
        return NoteResult(from: response)
    }

    // MARK: - Navigation

    public func navigateToNote(id: String) async throws {
        try await client.openNote(id: id)
    }

    public func navigateToTask(id: String) async throws {
        try await client.openTask(id: id)
    }

    public func navigateToFolder(id: String, sdId: String) async throws {
        try await client.openFolder(id: id)
    }

    // MARK: - Folders

    public func createFolder(name: String, parentFolderId: String?,
                             storageDirectoryId: String?) async throws -> FolderResult {
        let sdId: String
        if let v = storageDirectoryId { sdId = v } else { sdId = try await resolveDefaultSd() }
        let response = try await client.createFolder(name: name, parentId: parentFolderId, sdId: sdId)
        return FolderResult(from: response)
    }

    public func findFolders(query: String?,
                            storageDirectoryId: String?) async throws -> [FolderResult] {
        let folders = try await client.getFolders(sdId: storageDirectoryId)
        if let q = query, !q.isEmpty {
            return folders
                .filter { $0.name.localizedCaseInsensitiveContains(q) }
                .map { FolderResult(from: $0) }
        }
        return folders.map { FolderResult(from: $0) }
    }

    public func getFolder(id: String, storageDirectoryId: String) async throws -> FolderResult {
        let response = try await client.getFolder(id: id)
        return FolderResult(from: response)
    }

    public func renameFolder(id: String, storageDirectoryId: String,
                             newName: String) async throws -> FolderResult {
        let response = try await client.renameFolder(id: id, name: newName)
        return FolderResult(from: response)
    }

    public func deleteFolder(id: String, storageDirectoryId: String) async throws {
        try await client.deleteFolder(id: id)
    }

    public func getStorageDirectories() async throws -> [StorageDirectoryResult] {
        let dirs = try await client.getStorageDirs()
        return dirs.map { StorageDirectoryResult(id: $0.id, name: $0.name) }
    }

    // MARK: - Tasks

    public func createTask(title: String, projectId: String, stateId: String?, priority: Int?,
                           folderId: String?, content: String?,
                           contentFormat: ContentFormat) async throws -> TaskResult {
        // The CLI uses slugPrefix not id — find the project first
        let project = try await findProjectById(id: projectId)
        let response = try await client.createTask(
            title: title, projectSlugPrefix: project.slugPrefix,
            stateId: stateId, priority: priority, folderId: folderId,
            content: content, contentFormat: content != nil ? contentFormat.rawCLIValue : nil
        )
        return TaskResult(from: response, project: project)
    }

    public func findTasks(query: String?, projectId: String?, stateId: String?,
                          folderId: String?, limit: Int) async throws -> [TaskResult] {
        let project: CLIProjectResponse? = projectId != nil ? try? await findProjectById(id: projectId!) : nil
        let tasks: [CLITaskResponse]
        if let q = query, !q.isEmpty {
            tasks = try await client.searchTasks(query: q, projectSlugPrefix: project?.slugPrefix,
                                                 folderId: folderId)
        } else {
            tasks = try await client.getTasks(projectSlugPrefix: project?.slugPrefix,
                                             stateId: stateId, folderId: folderId)
        }
        let projects = try await client.getProjects()
        return Array(tasks.prefix(limit).compactMap { t in
            let p = projects.first { $0.id == t.projectId }
            return TaskResult(from: t, project: p)
        })
    }

    public func getTask(id: String) async throws -> TaskResult {
        let response = try await client.getTask(id: id)
        let project = try? await findProjectById(id: response.projectId)
        return TaskResult(from: response, project: project)
    }

    public func getTaskContent(id: String, format: ContentFormat) async throws -> String {
        let response = try await client.getTask(id: id)
        return response.title
    }

    public func updateTask(id: String, title: String?, stateId: String?, priority: Int?,
                           content: String?, contentFormat: ContentFormat) async throws -> TaskResult {
        let updates = CLITaskUpdateInput(title: title, stateId: stateId, priority: priority)
        let response = try await client.updateTask(id: id, updates: updates)
        if let content {
            try await client.updateTaskContent(id: id, content: content,
                                               format: contentFormat.rawCLIValue, replace: true)
        }
        let project = try? await findProjectById(id: response.projectId)
        return TaskResult(from: response, project: project)
    }

    public func deleteTask(id: String) async throws {
        try await client.deleteTask(id: id)
    }

    public func getReadyTasks(projectId: String?, minPriority: Int?,
                              limit: Int) async throws -> [TaskResult] {
        let project: CLIProjectResponse? = projectId != nil ? try? await findProjectById(id: projectId!) : nil
        let tasks = try await client.getReadyTasks(
            projectSlugPrefix: project?.slugPrefix,
            priority: minPriority,
            limit: limit
        )
        let projects = try await client.getProjects()
        return tasks.compactMap { t in
            let p = projects.first { $0.id == t.projectId }
            return TaskResult(from: t, project: p)
        }
    }

    public func addComment(taskId: String, content: String) async throws -> CommentResult {
        let response = try await client.addComment(taskId: taskId, content: content)
        return CommentResult(id: response.threadId, taskId: taskId, content: content, created: Date())
    }

    public func addBlocker(taskId: String, blockerTaskId: String) async throws {
        try await client.addBlocker(taskId: taskId, blockerTaskId: blockerTaskId)
    }

    public func removeBlocker(taskId: String, blockerTaskId: String) async throws {
        try await client.removeBlocker(taskId: taskId, blockerTaskId: blockerTaskId)
    }

    // MARK: - Projects

    public func findProjects() async throws -> [ProjectResult] {
        let projects = try await client.getProjects()
        return projects.map { ProjectResult(from: $0) }
    }

    public func getProject(id: String) async throws -> ProjectResult {
        let project = try await findProjectById(id: id)
        return ProjectResult(from: project)
    }

    // MARK: - Search

    public func unifiedSearch(query: String, typeFilter: SearchTypeFilter,
                              folderId: String?, limit: Int) async throws -> [SearchResultItem] {
        let typeParam: String?
        switch typeFilter {
        case .notes: typeParam = "note"
        case .tasks: typeParam = "task"
        default: typeParam = nil
        }
        let results = try await client.search(query: query, type: typeParam,
                                              folderId: folderId, limit: limit)
        return results.compactMap { r in
            if r.type == "note" {
                let note = NoteResult(id: r.id, title: r.title, folderId: r.folderId,
                                     storageDirectoryId: r.sdId ?? "",
                                     pinned: false, created: Date(), modified: Date())
                return SearchResultItem(note: note)
            } else if r.type == "task" {
                let task = TaskResult(id: r.id, title: r.title, projectId: r.projectId ?? "",
                                      stateId: "", stateName: "", isTerminalState: false,
                                      priority: nil, folderId: r.folderId,
                                      storageDirectoryId: r.sdId ?? "",
                                      hasBlockers: false, created: Date(), modified: Date())
                return SearchResultItem(task: task)
            }
            return nil
        }
    }

    // MARK: - Helpers

    private func findProjectById(id: String) async throws -> CLIProjectResponse {
        let projects = try await client.getProjects()
        guard let project = projects.first(where: { $0.id == id }) else {
            throw IntentError.projectNotFound(id: id)
        }
        return project
    }

    private func resolveDefaultSd() async throws -> String {
        let dirs = try await client.getStorageDirs()
        guard let first = dirs.first else { throw IntentError.serviceUnavailable }
        return first.id
    }
}

// MARK: - ContentFormat helpers

private extension ContentFormat {
    var rawCLIValue: String {
        switch self {
        case .markdown: return "markdown"
        case .plainText: return "text"
        }
    }
}

// MARK: - Result type conversions

private extension NoteResult {
    init(from r: CLINoteResponse) {
        self.init(id: r.id, title: r.title, folderId: r.folderId,
                  storageDirectoryId: r.sdId, pinned: r.pinned,
                  created: Date(timeIntervalSince1970: TimeInterval(r.created) / 1000),
                  modified: Date(timeIntervalSince1970: TimeInterval(r.modified) / 1000))
    }
}

private extension FolderResult {
    init(from r: CLIFolderResponse) {
        self.init(id: r.id, name: r.name, parentId: r.parentId, storageDirectoryId: r.sdId)
    }
}

private extension TaskResult {
    init(from r: CLITaskResponse, project: CLIProjectResponse?) {
        let stateInfo = project?.states?.first { $0.id == r.stateId }
        self.init(id: r.id, title: r.title, projectId: r.projectId,
                  stateId: r.stateId, stateName: stateInfo?.name ?? r.stateId,
                  isTerminalState: stateInfo?.isTerminal ?? false,
                  priority: r.priority, folderId: r.folderId,
                  storageDirectoryId: r.sdId,
                  hasBlockers: (r.blockerCount ?? 0) > 0,
                  created: Date(timeIntervalSince1970: TimeInterval(r.created) / 1000),
                  modified: Date(timeIntervalSince1970: TimeInterval(r.modified) / 1000))
    }
}

private extension ProjectResult {
    init(from r: CLIProjectResponse) {
        self.init(id: r.id, name: r.name, slugPrefix: r.slugPrefix,
                  states: (r.states ?? []).map { StateResult(id: $0.id, name: $0.name, isTerminal: $0.isTerminal) })
    }
}
