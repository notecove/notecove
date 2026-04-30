import NoteCoveIntents

// MARK: - CRDTManager extensions for App Intents content operations

extension CRDTManager {

    // MARK: Note content

    /// Extract full note content as a markdown string.
    /// Loads the note from disk (3-tier caching), extracts markdown, then closes.
    func intentGetNoteContentAsMarkdown(noteId: String, sdId: String) async throws -> String {
        guard isInitialized, let bridge = bridge else { throw CRDTError.bridgeNotInitialized }
        guard let sdURL = resolveSDURL(sdId: sdId) else {
            throw CRDTError.fileNotFound("Storage directory not found: \(sdId)")
        }

        _ = try await loadNoteWithCaching(noteId: noteId, sdURL: sdURL, sdId: sdId)

        guard let result = bridge.invokeMethod("getNoteContentAsMarkdown", withArguments: [noteId]),
              let markdown = result.toString(), markdown != "undefined" else {
            bridge.invokeMethod("closeNote", withArguments: [noteId])
            throw CRDTError.javaScriptError("getNoteContentAsMarkdown failed for \(noteId)")
        }

        bridge.invokeMethod("closeNote", withArguments: [noteId])
        return markdown
    }

    /// Replace the full content of a note with the given text.
    /// Loads note, applies the bridge replace operation, saves the update, triggers async DB sync.
    func intentReplaceNoteContent(noteId: String, sdId: String, content: String, format: ContentFormat) async throws {
        guard isInitialized, let bridge = bridge else { throw CRDTError.bridgeNotInitialized }
        guard let sdURL = resolveSDURL(sdId: sdId) else {
            throw CRDTError.fileNotFound("Storage directory not found: \(sdId)")
        }

        _ = try await loadNoteWithCaching(noteId: noteId, sdURL: sdURL, sdId: sdId)

        let method = format == .markdown ? "replaceNoteContentWithMarkdown" : "replaceNoteContentWithText"
        guard let result = bridge.invokeMethod(method, withArguments: [noteId, content]),
              let dict = result.toDictionary() as? [String: Any],
              let updateBase64 = dict["updateBase64"] as? String else {
            bridge.invokeMethod("closeNote", withArguments: [noteId])
            throw CRDTError.javaScriptError("\(method) failed for \(noteId)")
        }

        try await saveNoteUpdate(noteId: noteId, updateBase64: updateBase64, sdId: sdId)
        saveSnapshotAndUpdateMetadata(noteId: noteId, sdId: sdId)
        bridge.invokeMethod("closeNote", withArguments: [noteId])
    }

    /// Append text to the end of a note's content.
    /// Loads note, appends via bridge, saves the update, triggers async DB sync.
    func intentAppendToNote(noteId: String, sdId: String, content: String, format: ContentFormat) async throws {
        guard isInitialized, let bridge = bridge else { throw CRDTError.bridgeNotInitialized }
        guard let sdURL = resolveSDURL(sdId: sdId) else {
            throw CRDTError.fileNotFound("Storage directory not found: \(sdId)")
        }

        _ = try await loadNoteWithCaching(noteId: noteId, sdURL: sdURL, sdId: sdId)

        let method = format == .markdown ? "appendMarkdownToNote" : "appendTextToNote"
        guard let result = bridge.invokeMethod(method, withArguments: [noteId, content]),
              let dict = result.toDictionary() as? [String: Any],
              let updateBase64 = dict["updateBase64"] as? String else {
            bridge.invokeMethod("closeNote", withArguments: [noteId])
            throw CRDTError.javaScriptError("\(method) failed for \(noteId)")
        }

        try await saveNoteUpdate(noteId: noteId, updateBase64: updateBase64, sdId: sdId)
        saveSnapshotAndUpdateMetadata(noteId: noteId, sdId: sdId)
        bridge.invokeMethod("closeNote", withArguments: [noteId])
    }

    // MARK: Task content

    /// Extract full task content as a markdown string.
    func intentGetTaskContentAsMarkdown(taskId: String, sdId: String) async throws -> String {
        guard isInitialized, let bridge = bridge else { throw CRDTError.bridgeNotInitialized }

        _ = try loadTaskState(taskId: taskId, sdId: sdId)

        guard let result = bridge.invokeMethod("getNoteContentAsMarkdown", withArguments: [taskId]),
              let markdown = result.toString(), markdown != "undefined" else {
            bridge.invokeMethod("closeNote", withArguments: [taskId])
            throw CRDTError.javaScriptError("getNoteContentAsMarkdown failed for task \(taskId)")
        }

        bridge.invokeMethod("closeNote", withArguments: [taskId])
        return markdown
    }

    /// Replace the full content of a task with the given text.
    func intentReplaceTaskContent(taskId: String, sdId: String, content: String, format: ContentFormat) async throws {
        guard isInitialized, let bridge = bridge else { throw CRDTError.bridgeNotInitialized }

        _ = try loadTaskState(taskId: taskId, sdId: sdId)

        let method = format == .markdown ? "replaceNoteContentWithMarkdown" : "replaceNoteContentWithText"
        guard let result = bridge.invokeMethod(method, withArguments: [taskId, content]),
              let dict = result.toDictionary() as? [String: Any],
              let updateBase64 = dict["updateBase64"] as? String else {
            bridge.invokeMethod("closeNote", withArguments: [taskId])
            throw CRDTError.javaScriptError("\(method) failed for task \(taskId)")
        }

        try await saveTaskUpdate(taskId: taskId, updateBase64: updateBase64, sdId: sdId)
        saveTaskSnapshot(taskId: taskId, sdId: sdId)
        bridge.invokeMethod("closeNote", withArguments: [taskId])
    }
}
