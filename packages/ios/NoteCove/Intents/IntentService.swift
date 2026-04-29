import NoteCoveIntents
import Foundation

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
