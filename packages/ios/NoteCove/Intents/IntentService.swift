import NoteCoveIntents
import Foundation
import UIKit

/// Concrete implementation of IntentServiceProtocol.
/// Stateless adapter: reads via DatabaseManager, writes via CRDTManager.
/// Registered as IntentDependencies.service in NoteCoveApp.init().
final class IntentService: IntentServiceProtocol, @unchecked Sendable {
    static let shared = IntentService()
    private init() {}

    // MARK: - Storage Access

    /// Ensures security-scoped storage access before any CRDT write (or content read).
    /// Handles the common "app backgrounded → access released" case synchronously;
    /// for the rare "fresh launch for intent" case it fires restoreAccess() as a task.
    private func ensureStorageAccess() async {
        await MainActor.run {
            StorageDirectoryManager.shared.ensureAccessForIntents()
            DatabaseManager.shared.resumeForIntents()
        }
    }

    // MARK: - Note Operations

    func createNote(
        title: String,
        content: String?,
        contentFormat: ContentFormat,
        folderId: String?,
        storageDirectoryId: String?
    ) async throws -> NoteResult {
        await ensureStorageAccess()
        let sdId = try await resolveSdForNoteCreate(folderId: folderId, requestedSdId: storageDirectoryId)

        // createNewNote uses the active SD — validate the resolved SD matches
        let sdm = await MainActor.run { StorageDirectoryManager.shared }
        guard sdm.concurrentActiveDirectory?.id == sdId else {
            throw IntentError.serviceUnavailable
        }

        let noteId = try await CRDTManager.shared.createNewNote(folderId: folderId)

        // Build content: title as first heading, then body
        var noteContent = "# \(title)"
        if let body = content, !body.isEmpty {
            noteContent += "\n\n\(body)"
        }

        try await CRDTManager.shared.intentReplaceNoteContent(
            noteId: noteId,
            sdId: sdId,
            content: noteContent,
            format: .markdown
        )

        // saveSnapshotAndUpdateMetadata fires a fire-and-forget Task that extracts
        // the title via the JS bridge, but closeNote is called synchronously before
        // that Task runs — so the DB title stays empty. Also, createNewNote's own
        // DB sync swallows errors silently, so the note may not be in the DB at all.
        // Always write the record here so the note is immediately visible.
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        try await MainActor.run {
            let existing = try? DatabaseManager.shared.fetchNote(id: noteId)
            let record = NoteRecord(
                id: noteId,
                title: title,
                sdId: sdId,
                folderId: folderId,
                created: existing?.created ?? now,
                modified: now,
                deleted: false,
                pinned: existing?.pinned ?? false,
                contentPreview: String((content ?? "").prefix(200)),
                contentText: noteContent,
                headingsJson: existing?.headingsJson,
                listPosition: existing?.listPosition
            )
            try DatabaseManager.shared.upsertNote(record)
            NotificationCenter.default.post(name: .notesDidChange, object: nil)
        }

        return NoteResult(
            id: noteId,
            title: title,
            folderId: folderId,
            storageDirectoryId: sdId,
            pinned: false,
            created: Date(),
            modified: Date()
        )
    }

    func findNotesByTitle(
        title: String,
        folderId: String?,
        storageDirectoryId: String?
    ) async throws -> [NoteResult] {
        let records = try await MainActor.run {
            try DatabaseManager.shared.fetchNotesByTitle(
                title: title,
                folderId: folderId,
                sdId: storageDirectoryId
            )
        }
        return records.map { NoteResult(from: $0) }
    }

    func findNotes(
        query: String?,
        folderId: String?,
        storageDirectoryId: String?
    ) async throws -> [NoteResult] {
        if let query = query, !query.isEmpty {
            let results = try await MainActor.run {
                try DatabaseManager.shared.searchNotesFullRecords(
                    query: query,
                    folderId: folderId
                )
            }
            return results.compactMap { r in
                guard !r.deleted else { return nil }
                if let sdFilter = storageDirectoryId, r.sdId != sdFilter { return nil }
                return NoteResult(fromSearch: r)
            }
        } else {
            let records = try await MainActor.run {
                try DatabaseManager.shared.fetchNotes(
                    folderId: folderId,
                    sdId: storageDirectoryId,
                    includeDeleted: false
                )
            }
            return records.map { NoteResult(from: $0) }
        }
    }

    func getNote(id: String) async throws -> NoteResult {
        let record = try await MainActor.run { try DatabaseManager.shared.fetchNote(id: id) }
        guard let record = record, !record.deleted else {
            throw IntentError.serviceUnavailable
        }
        return NoteResult(from: record)
    }

    func getNoteContent(id: String, format: ContentFormat) async throws -> String {
        await ensureStorageAccess()
        let record = try await MainActor.run { try DatabaseManager.shared.fetchNote(id: id) }
        guard let record = record, !record.deleted else {
            throw IntentError.serviceUnavailable
        }
        return try await CRDTManager.shared.intentGetNoteContentAsMarkdown(noteId: id, sdId: record.sdId)
    }

    func appendToNote(id: String, text: String, format: ContentFormat) async throws -> NoteResult {
        await ensureStorageAccess()
        let record = try await MainActor.run { try DatabaseManager.shared.fetchNote(id: id) }
        guard let record = record, !record.deleted else {
            throw IntentError.serviceUnavailable
        }
        try await CRDTManager.shared.intentAppendToNote(
            noteId: id,
            sdId: record.sdId,
            content: text,
            format: format
        )
        return NoteResult(from: record)
    }

    func editNote(id: String, content: String, format: ContentFormat) async throws -> NoteResult {
        await ensureStorageAccess()
        let record = try await MainActor.run { try DatabaseManager.shared.fetchNote(id: id) }
        guard let record = record, !record.deleted else {
            throw IntentError.serviceUnavailable
        }
        try await CRDTManager.shared.intentReplaceNoteContent(
            noteId: id,
            sdId: record.sdId,
            content: content,
            format: format
        )
        return NoteResult(from: record)
    }

    func deleteNote(id: String, storageDirectoryId: String) async throws {
        await ensureStorageAccess()
        try await CRDTManager.shared.deleteNote(noteId: id, sdId: storageDirectoryId)
    }

    func moveNote(id: String, toFolderId: String, storageDirectoryId: String) async throws -> NoteResult {
        await ensureStorageAccess()
        let targetFolder = try await MainActor.run { try DatabaseManager.shared.fetchFolder(id: toFolderId) }
        guard let targetFolder = targetFolder else {
            throw IntentError.serviceUnavailable
        }
        guard targetFolder.sdId == storageDirectoryId else {
            throw IntentError.crossSDMoveNotSupported
        }

        try await CRDTManager.shared.moveNoteToFolder(
            noteId: id,
            sdId: storageDirectoryId,
            folderId: toFolderId
        )

        let record = try await MainActor.run { try DatabaseManager.shared.fetchNote(id: id) }
        guard let record = record else { throw IntentError.serviceUnavailable }
        return NoteResult(from: record)
    }

    func setNotePinned(id: String, storageDirectoryId: String, pinned: Bool) async throws -> NoteResult {
        await ensureStorageAccess()
        try await CRDTManager.shared.setPinned(noteId: id, sdId: storageDirectoryId, pinned: pinned)
        let record = try await MainActor.run { try DatabaseManager.shared.fetchNote(id: id) }
        guard let record = record else { throw IntentError.serviceUnavailable }
        return NoteResult(from: record)
    }

    // MARK: - Folder Operations

    func createFolder(
        name: String,
        parentFolderId: String?,
        storageDirectoryId: String?
    ) async throws -> FolderResult {
        await ensureStorageAccess()
        let sdId = try await resolveSdForFolderCreate(parentFolderId: parentFolderId, requestedSdId: storageDirectoryId)
        let folderId = try await CRDTManager.shared.createFolder(sdId: sdId, parentId: parentFolderId, name: name)
        return FolderResult(id: folderId, name: name, parentId: parentFolderId, storageDirectoryId: sdId)
    }

    func findFolders(query: String?, storageDirectoryId: String?) async throws -> [FolderResult] {
        let records = try await MainActor.run {
            try DatabaseManager.shared.fetchFolders(sdId: storageDirectoryId, includeDeleted: false)
        }
        if let query = query, !query.isEmpty {
            return records
                .filter { $0.name.localizedCaseInsensitiveContains(query) }
                .map { FolderResult(from: $0) }
        }
        return records.map { FolderResult(from: $0) }
    }

    func getFolder(id: String, storageDirectoryId: String) async throws -> FolderResult {
        let record = try await MainActor.run { try DatabaseManager.shared.fetchFolder(id: id) }
        guard let record = record, !record.deleted, record.sdId == storageDirectoryId else {
            throw IntentError.serviceUnavailable
        }
        return FolderResult(from: record)
    }

    func renameFolder(id: String, storageDirectoryId: String, newName: String) async throws -> FolderResult {
        await ensureStorageAccess()
        let record = try await MainActor.run { try DatabaseManager.shared.fetchFolder(id: id) }
        guard let record = record, !record.deleted, record.sdId == storageDirectoryId else {
            throw IntentError.serviceUnavailable
        }
        try await CRDTManager.shared.renameFolder(sdId: storageDirectoryId, folderId: id, newName: newName)
        return FolderResult(id: id, name: newName, parentId: record.parentId, storageDirectoryId: storageDirectoryId)
    }

    func deleteFolder(id: String, storageDirectoryId: String) async throws {
        await ensureStorageAccess()
        let record = try await MainActor.run { try DatabaseManager.shared.fetchFolder(id: id) }
        guard let record = record, !record.deleted, record.sdId == storageDirectoryId else {
            throw IntentError.serviceUnavailable
        }
        _ = try await CRDTManager.shared.deleteFolder(sdId: storageDirectoryId, folderId: id)
    }

    func getStorageDirectories() async throws -> [StorageDirectoryResult] {
        let sdm = await MainActor.run { StorageDirectoryManager.shared }
        return sdm.concurrentRegisteredDirectories.map {
            StorageDirectoryResult(id: $0.id, name: $0.name)
        }
    }

    // MARK: - Task Operations

    func createTask(
        title: String,
        projectId: String,
        stateId: String?,
        priority: Int?,
        folderId: String?,
        content: String?,
        contentFormat: ContentFormat
    ) async throws -> TaskResult {
        await ensureStorageAccess()
        let sdm = await MainActor.run { StorageDirectoryManager.shared }
        guard sdm.concurrentActiveDirectory != nil else {
            throw IntentError.serviceUnavailable
        }

        let taskId = try await CRDTManager.shared.createNewTask(folderId: folderId, projectId: projectId)

        try await CRDTManager.shared.updateTaskTitle(taskId: taskId, sdId: sdm.concurrentActiveDirectory!.id, title: title)

        if let stateId {
            try await CRDTManager.shared.updateTaskState(taskId: taskId, sdId: sdm.concurrentActiveDirectory!.id, stateId: stateId)
        }

        if let priority {
            try await CRDTManager.shared.updateTaskPriority(taskId: taskId, sdId: sdm.concurrentActiveDirectory!.id, priority: priority)
        }

        if let content, !content.isEmpty {
            try await CRDTManager.shared.intentReplaceTaskContent(taskId: taskId, sdId: sdm.concurrentActiveDirectory!.id, content: content, format: contentFormat)
        }

        guard let record = try await MainActor.run(body: { try DatabaseManager.shared.getTask(id: taskId) }) else {
            throw IntentError.taskNotFound(id: taskId)
        }
        return try await taskResult(from: record)
    }

    func findTasks(
        query: String?,
        projectId: String?,
        stateId: String?,
        folderId: String?,
        limit: Int
    ) async throws -> [TaskResult] {
        let records: [TaskRecord]
        if let query = query, !query.isEmpty {
            records = try await MainActor.run {
                try DatabaseManager.shared.searchTasksFullRecords(
                    query: query,
                    projectId: projectId,
                    folderId: folderId,
                    limit: limit
                )
            }
        } else if let projectId {
            if let stateId {
                records = try await MainActor.run {
                    try DatabaseManager.shared.getTasks(projectId: projectId, stateId: stateId)
                }
            } else {
                records = try await MainActor.run {
                    try DatabaseManager.shared.getTasks(projectId: projectId)
                }
            }
        } else {
            records = try await MainActor.run { try DatabaseManager.shared.getAllTasks() }
        }
        var results: [TaskResult] = []
        for record in records.prefix(limit) {
            results.append(try await taskResult(from: record))
        }
        return results
    }

    func getTask(id: String) async throws -> TaskResult {
        guard let record = try await MainActor.run(body: { try DatabaseManager.shared.getTask(id: id) }) else {
            throw IntentError.taskNotFound(id: id)
        }
        return try await taskResult(from: record)
    }

    func getTaskContent(id: String, format: ContentFormat) async throws -> String {
        guard let record = try await MainActor.run(body: { try DatabaseManager.shared.getTask(id: id) }) else {
            throw IntentError.taskNotFound(id: id)
        }
        await ensureStorageAccess()
        if format == .markdown {
            return try await CRDTManager.shared.intentGetTaskContentAsMarkdown(taskId: id, sdId: record.sdId)
        } else {
            let markdown = try await CRDTManager.shared.intentGetTaskContentAsMarkdown(taskId: id, sdId: record.sdId)
            return markdown.replacingOccurrences(of: #"#+\s"#, with: "", options: .regularExpression)
        }
    }

    func updateTask(
        id: String,
        title: String?,
        stateId: String?,
        priority: Int?,
        content: String?,
        contentFormat: ContentFormat
    ) async throws -> TaskResult {
        guard let record = try await MainActor.run(body: { try DatabaseManager.shared.getTask(id: id) }) else {
            throw IntentError.taskNotFound(id: id)
        }
        await ensureStorageAccess()
        let sdId = record.sdId

        if let title {
            try await CRDTManager.shared.updateTaskTitle(taskId: id, sdId: sdId, title: title)
        }
        if let stateId {
            try await CRDTManager.shared.updateTaskState(taskId: id, sdId: sdId, stateId: stateId)
        }
        if let priority {
            try await CRDTManager.shared.updateTaskPriority(taskId: id, sdId: sdId, priority: priority)
        }
        if let content {
            try await CRDTManager.shared.intentReplaceTaskContent(taskId: id, sdId: sdId, content: content, format: contentFormat)
        }

        guard let updated = try await MainActor.run(body: { try DatabaseManager.shared.getTask(id: id) }) else {
            throw IntentError.taskNotFound(id: id)
        }
        return try await taskResult(from: updated)
    }

    func deleteTask(id: String) async throws {
        guard let record = try await MainActor.run(body: { try DatabaseManager.shared.getTask(id: id) }) else {
            throw IntentError.taskNotFound(id: id)
        }
        await ensureStorageAccess()
        try await CRDTManager.shared.deleteTask(taskId: id, sdId: record.sdId)
    }

    func getReadyTasks(projectId: String?, minPriority: Int?, limit: Int) async throws -> [TaskResult] {
        let allRecords: [TaskRecord]
        if let projectId {
            allRecords = try await MainActor.run { try DatabaseManager.shared.getTasks(projectId: projectId) }
        } else {
            allRecords = try await MainActor.run { try DatabaseManager.shared.getAllTasks() }
        }

        // Cache project states to avoid repeated DB calls
        var statesCache: [String: [StateConfig]] = [:]
        var results: [TaskResult] = []
        for record in allRecords {
            // Filter: not blocked, not in terminal state
            guard record.blockerCount == 0 else { continue }
            if statesCache[record.projectId] == nil {
                let states = (try? await MainActor.run { try DatabaseManager.shared.getProjectStates(projectId: record.projectId) }) ?? []
                statesCache[record.projectId] = states
            }
            let states = statesCache[record.projectId] ?? []
            let stateInfo = states.first { $0.id == record.stateId }
            if stateInfo?.isTerminal == true { continue }

            if let minPriority, let p = record.priority {
                if p > minPriority { continue }
            }

            let stateName = stateInfo?.name ?? record.stateId
            let isTerminal = stateInfo?.isTerminal ?? false
            results.append(TaskResult(from: record, stateName: stateName, isTerminalState: isTerminal))

            if results.count >= limit { break }
        }
        return results
    }

    func addComment(taskId: String, content: String) async throws -> CommentResult {
        guard let record = try await MainActor.run(body: { try DatabaseManager.shared.getTask(id: taskId) }) else {
            throw IntentError.taskNotFound(id: taskId)
        }
        await ensureStorageAccess()
        let input = CommentThreadInput(
            noteId: taskId,
            anchorStartBase64: "",
            anchorEndBase64: "",
            originalText: "",
            authorId: "intent",
            authorName: "Siri / Shortcuts",
            authorHandle: "shortcuts",
            content: content
        )
        let threadId = try await CRDTManager.shared.addCommentThread(
            noteId: taskId, thread: input, itemType: "task", sdId: record.sdId
        )
        return CommentResult(
            id: threadId,
            taskId: taskId,
            content: content,
            created: Date()
        )
    }

    func addBlocker(taskId: String, blockerTaskId: String) async throws {
        guard let record = try await MainActor.run(body: { try DatabaseManager.shared.getTask(id: taskId) }) else {
            throw IntentError.taskNotFound(id: taskId)
        }
        await ensureStorageAccess()
        try await CRDTManager.shared.addBlockingTask(taskId: taskId, sdId: record.sdId, blockerTaskId: blockerTaskId)
    }

    func removeBlocker(taskId: String, blockerTaskId: String) async throws {
        guard let record = try await MainActor.run(body: { try DatabaseManager.shared.getTask(id: taskId) }) else {
            throw IntentError.taskNotFound(id: taskId)
        }
        await ensureStorageAccess()
        try await CRDTManager.shared.removeBlockingTask(taskId: taskId, sdId: record.sdId, blockerTaskId: blockerTaskId)
    }

    // MARK: - Project Operations

    func findProjects() async throws -> [ProjectResult] {
        let sdm = await MainActor.run { StorageDirectoryManager.shared }
        var results: [ProjectResult] = []
        for sd in sdm.concurrentRegisteredDirectories {
            let projects = (try? await MainActor.run { try DatabaseManager.shared.getProjects(sdId: sd.id) }) ?? []
            for proj in projects {
                let states = (try? await MainActor.run { try DatabaseManager.shared.getProjectStates(projectId: proj.id) }) ?? []
                results.append(ProjectResult(from: proj, states: states))
            }
        }
        return results
    }

    func getProject(id: String) async throws -> ProjectResult {
        guard let record = try await MainActor.run(body: { try DatabaseManager.shared.getProject(id: id) }) else {
            throw IntentError.projectNotFound(id: id)
        }
        let states = (try? await MainActor.run { try DatabaseManager.shared.getProjectStates(projectId: id) }) ?? []
        return ProjectResult(from: record, states: states)
    }

    // MARK: - Navigation

    func navigateToNote(id: String) async throws {
        guard let url = URL(string: "notecove://note/\(id)") else { return }
        await MainActor.run { UIApplication.shared.open(url, options: [:], completionHandler: nil) }
    }

    func navigateToTask(id: String) async throws {
        guard let url = URL(string: "notecove://task/\(id)") else { return }
        await MainActor.run { UIApplication.shared.open(url, options: [:], completionHandler: nil) }
    }

    func navigateToFolder(id: String, sdId: String) async throws {
        guard let url = URL(string: "notecove://folder/\(sdId)/\(id)") else { return }
        await MainActor.run { UIApplication.shared.open(url, options: [:], completionHandler: nil) }
    }

    // MARK: - Search Operations

    func unifiedSearch(
        query: String,
        typeFilter: SearchTypeFilter,
        folderId: String?,
        limit: Int
    ) async throws -> [SearchResultItem] {
        var results: [SearchResultItem] = []

        if typeFilter == .all || typeFilter == .notes {
            let noteRecords = try await MainActor.run {
                try DatabaseManager.shared.searchNotesFullRecords(
                    query: query, folderId: folderId, limit: limit
                )
            }
            for record in noteRecords {
                guard !record.deleted else { continue }
                results.append(SearchResultItem(note: NoteResult(fromSearch: record)))
            }
        }

        if typeFilter == .all || typeFilter == .tasks {
            let remaining = limit - results.count
            if remaining > 0 {
                let taskRecords = try await MainActor.run {
                    try DatabaseManager.shared.searchTasksFullRecords(query: query, folderId: folderId, limit: remaining)
                }
                for record in taskRecords {
                    if let taskResult = try? await taskResult(from: record) {
                        results.append(SearchResultItem(task: taskResult))
                    }
                }
            }
        }

        return results
    }

    // MARK: - Task Result Helper

    /// Build a TaskResult from a TaskRecord, looking up state name + isTerminal from the project.
    private func taskResult(from record: TaskRecord) async throws -> TaskResult {
        let states = (try? await MainActor.run { try DatabaseManager.shared.getProjectStates(projectId: record.projectId) }) ?? []
        let stateInfo = states.first { $0.id == record.stateId }
        return TaskResult(
            from: record,
            stateName: stateInfo?.name ?? record.stateId,
            isTerminalState: stateInfo?.isTerminal ?? false
        )
    }

    // MARK: - SD Resolution Helpers

    private func resolveSdForNoteCreate(folderId: String?, requestedSdId: String?) async throws -> String {
        if let folderId = folderId,
           let folder = try await MainActor.run(body: { try DatabaseManager.shared.fetchFolder(id: folderId) }) {
            return folder.sdId
        }
        if let sdId = requestedSdId { return sdId }
        let sdm1 = await MainActor.run { StorageDirectoryManager.shared }
        guard let activeDir = sdm1.concurrentActiveDirectory else {
            throw IntentError.serviceUnavailable
        }
        return activeDir.id
    }

    private func resolveSdForFolderCreate(parentFolderId: String?, requestedSdId: String?) async throws -> String {
        if let parentId = parentFolderId,
           let folder = try await MainActor.run(body: { try DatabaseManager.shared.fetchFolder(id: parentId) }) {
            return folder.sdId
        }
        if let sdId = requestedSdId { return sdId }
        let sdm2 = await MainActor.run { StorageDirectoryManager.shared }
        guard let activeDir = sdm2.concurrentActiveDirectory else {
            throw IntentError.serviceUnavailable
        }
        return activeDir.id
    }
}

// MARK: - NoteResult convenience initializers

private extension NoteResult {
    init(from record: NoteRecord) {
        self.init(
            id: record.id,
            title: record.title,
            folderId: record.folderId,
            storageDirectoryId: record.sdId,
            pinned: record.pinned,
            created: Date(timeIntervalSince1970: TimeInterval(record.created) / 1000),
            modified: Date(timeIntervalSince1970: TimeInterval(record.modified) / 1000)
        )
    }

    init(fromSearch record: NoteWithSearchInfo) {
        self.init(
            id: record.id,
            title: record.title,
            folderId: record.folderId,
            storageDirectoryId: record.sdId,
            pinned: record.pinned,
            created: Date(timeIntervalSince1970: TimeInterval(record.created) / 1000),
            modified: Date(timeIntervalSince1970: TimeInterval(record.modified) / 1000)
        )
    }
}

// MARK: - FolderResult convenience initializer

private extension FolderResult {
    init(from record: FolderRecord) {
        self.init(
            id: record.id,
            name: record.name,
            parentId: record.parentId,
            storageDirectoryId: record.sdId
        )
    }
}

// MARK: - TaskResult convenience initializer

private extension TaskResult {
    init(from record: TaskRecord, stateName: String, isTerminalState: Bool) {
        self.init(
            id: record.id,
            title: record.title,
            projectId: record.projectId,
            stateId: record.stateId,
            stateName: stateName,
            isTerminalState: isTerminalState,
            priority: record.priority,
            folderId: record.folderId,
            storageDirectoryId: record.sdId,
            hasBlockers: record.blockerCount > 0,
            created: Date(timeIntervalSince1970: TimeInterval(record.created) / 1000),
            modified: Date(timeIntervalSince1970: TimeInterval(record.modified) / 1000)
        )
    }
}

// MARK: - ProjectResult convenience initializers

private extension ProjectResult {
    init(from record: ProjectRecord, states: [StateConfig]) {
        self.init(
            id: record.id,
            name: record.name,
            slugPrefix: record.slugPrefix,
            states: states.map { StateResult(id: $0.id, name: $0.name, isTerminal: $0.isTerminal) }
        )
    }
}
