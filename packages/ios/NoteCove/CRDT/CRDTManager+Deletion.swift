import Foundation

// MARK: - Note Delete/Restore Operations
extension CRDTManager {
    /**
     * Soft delete a note by marking it as deleted in the CRDT.
     * The note remains in storage and can be restored later.
     *
     * - Parameters:
     *   - noteId: The ID of the note to delete
     *   - sdId: The storage directory ID
     * - Throws: CRDTError if the operation fails
     */
    func deleteNote(noteId: String, sdId: String) async throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        // Load the note if not already loaded
        _ = try await loadNoteStateForEditor(noteId: noteId, sdId: sdId)

        // Mark as deleted in CRDT and get the update
        guard let updateBase64 = bridge.invokeMethod("markNoteDeleted", withArguments: [noteId])?.toString() else {
            throw CRDTError.javaScriptError("Failed to get update from markNoteDeleted")
        }

        // Save the CRDT update to disk so it can sync
        try await saveNoteUpdate(noteId: noteId, updateBase64: updateBase64, sdId: sdId)

        // Fetch current note to preserve other fields
        let note: NoteRecord? = await MainActor.run { try? DatabaseManager.shared.fetchNote(id: noteId) }
        guard let note = note else {
            throw CRDTError.fileNotFound("Note not found in database: \(noteId)")
        }

        // Update with deleted flag and unpinned
        var updatedNote = note
        updatedNote.deleted = true
        updatedNote.pinned = false
        updatedNote.modified = Int64(Date().timeIntervalSince1970 * 1000)

        let deletedNote = updatedNote
        try await MainActor.run { try DatabaseManager.shared.upsertNote(deletedNote) }

        print("[CRDTManager] Deleted note: \(noteId), saved update to disk")
    }

    /**
     * Restore a deleted note by clearing the deleted flag in the CRDT.
     *
     * - Parameters:
     *   - noteId: The ID of the note to restore
     *   - sdId: The storage directory ID
     * - Throws: CRDTError if the operation fails
     */
    func restoreNote(noteId: String, sdId: String) async throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        // Load the note if not already loaded
        _ = try await loadNoteStateForEditor(noteId: noteId, sdId: sdId)

        // Mark as restored in CRDT and get the update
        guard let updateBase64 = bridge.invokeMethod("markNoteRestored", withArguments: [noteId])?.toString() else {
            throw CRDTError.javaScriptError("Failed to get update from markNoteRestored")
        }

        // Save the CRDT update to disk so it can sync
        try await saveNoteUpdate(noteId: noteId, updateBase64: updateBase64, sdId: sdId)

        // Fetch current note to preserve other fields
        let note: NoteRecord? = await MainActor.run { try? DatabaseManager.shared.fetchNote(id: noteId) }
        guard let note = note else {
            throw CRDTError.fileNotFound("Note not found in database: \(noteId)")
        }

        // Update with restored flag
        var updatedNote = note
        updatedNote.deleted = false
        updatedNote.modified = Int64(Date().timeIntervalSince1970 * 1000)

        let restoredNote = updatedNote
        try await MainActor.run { try DatabaseManager.shared.upsertNote(restoredNote) }

        print("[CRDTManager] Restored note: \(noteId), saved update to disk")
    }

    // MARK: - Task Deletion Methods

    /**
     * Soft delete a task by marking it as deleted in the CRDT.
     * The task is moved to the Recently Deleted virtual folder.
     *
     * - Parameters:
     *   - taskId: The ID of the task to delete
     *   - sdId: The storage directory ID
     * - Throws: CRDTError if the operation fails
     */
    func deleteTask(taskId: String, sdId: String) async throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        // Load the task if not already loaded
        _ = try await loadTaskStateForEditor(taskId: taskId, sdId: sdId)

        // Mark as deleted in CRDT and get the update
        guard let updateBase64 = bridge.invokeMethod("markNoteDeleted", withArguments: [taskId])?.toString() else {
            throw CRDTError.javaScriptError("Failed to get update from markNoteDeleted")
        }

        // Save the CRDT update to disk so it can sync
        try await saveTaskUpdate(taskId: taskId, updateBase64: updateBase64, sdId: sdId)

        // Update database: set deleted = true by updating the notes table directly
        try await MainActor.run { try DatabaseManager.shared.deleteTask(id: taskId) }

        print("[CRDTManager] Deleted task: \(taskId), saved update to disk")
    }

    /**
     * Restore a deleted task by clearing the deleted flag in the CRDT.
     *
     * - Parameters:
     *   - taskId: The ID of the task to restore
     *   - sdId: The storage directory ID
     * - Throws: CRDTError if the operation fails
     */
    func restoreTask(taskId: String, sdId: String) async throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        // Load the task if not already loaded
        _ = try await loadTaskStateForEditor(taskId: taskId, sdId: sdId)

        // Mark as restored in CRDT and get the update
        guard let updateBase64 = bridge.invokeMethod("markNoteRestored", withArguments: [taskId])?.toString() else {
            throw CRDTError.javaScriptError("Failed to get update from markNoteRestored")
        }

        // Save the CRDT update to disk so it can sync
        try await saveTaskUpdate(taskId: taskId, updateBase64: updateBase64, sdId: sdId)

        // Update database: set deleted = false by updating the notes table directly
        let capturedTaskId = taskId
        try await MainActor.run {
            try DatabaseManager.shared.pool.write { db in
                try db.execute(sql: """
                    UPDATE notes
                    SET deleted = 0, modified = ?
                    WHERE id = ?
                """, arguments: [Int64(Date().timeIntervalSince1970 * 1000), capturedTaskId])
            }
        }

        print("[CRDTManager] Restored task: \(taskId), saved update to disk")
    }

    /**
     * Permanently delete a note from storage and database.
     * This operation cannot be undone.
     *
     * - Parameters:
     *   - noteId: The ID of the note to permanently delete
     *   - sdId: The storage directory ID
     * - Throws: CRDTError if the operation fails
     */
    func permanentlyDeleteNote(noteId: String, sdId: String) async throws {
        guard isInitialized else {
            throw CRDTError.bridgeNotInitialized
        }

        // Look up the SD
        guard let sd = storageManager.getConcurrentDirectory(id: sdId),
              let sdURL = sd.url else {
            throw CRDTError.fileNotFound("Storage directory not found: \(sdId)")
        }

        // Get vector clock BEFORE deleting (while note may still be loaded)
        // VC format from JS bridge: {"instanceId": {"sequence": N, "offset": M, "file": "..."}}
        var vectorClock: [String: VectorClockEntry] = [:]
        if let vcJson = getVectorClock(noteId: noteId),
           let vcData = vcJson.data(using: .utf8),
           let raw = try? JSONSerialization.jsonObject(with: vcData) as? [String: [String: Any]] {
            for (instanceId, entry) in raw {
                guard let sequence = entry["sequence"] as? Int,
                      let offset = entry["offset"] as? Int,
                      let file = entry["file"] as? String else { continue }
                vectorClock[instanceId] = VectorClockEntry(sequence: sequence, offset: offset, file: file)
            }
        }

        // Determine item type (check if this is a task) — @MainActor access via MainActor.run
        let isTask = await MainActor.run { (try? DatabaseManager.shared.getTask(id: noteId)) != nil }
        let itemType = isTask ? "task" : "note"

        // IMPORTANT: Record deletion BEFORE deleting files
        // This ensures other instances can discover the deletion via sync
        let timestamp = Int64(Date().timeIntervalSince1970 * 1000)
        let capturedVC = vectorClock
        await MainActor.run {
            DeletionLogger.shared.recordDeletion(
                itemType: itemType,
                itemId: noteId,
                timestamp: timestamp,
                vectorClock: capturedVC
            )
        }

        // Delete directory from disk
        if isTask {
            // Tasks stored in {SD}/tasks/{first}/{second}/{taskId}/
            let taskDir = getShardedTaskDirectory(taskId: noteId, sdURL: sdURL)
            if FileManager.default.fileExists(atPath: taskDir.path) {
                try FileManager.default.removeItem(at: taskDir)
            }
        } else {
            // Notes stored in {SD}/notes/{first}/{second}/{noteId}/
            let notesDir = getNoteDirectory(noteId: noteId, sdURL: sdURL)
            if FileManager.default.fileExists(atPath: notesDir.path) {
                try FileManager.default.removeItem(at: notesDir)
            }
        }

        // Delete from database — @MainActor access via MainActor.run
        try await MainActor.run { try DatabaseManager.shared.deleteNote(id: noteId) }

        // Delete sync state
        try? await MainActor.run { try DatabaseManager.shared.deleteNoteSyncState(noteId: noteId, sdId: sdId) }

        // Close the note if it's open
        bridge?.invokeMethod("closeNote", withArguments: [noteId])

        print("[CRDTManager] Permanently deleted \(itemType): \(noteId)")
    }

    /**
     * Permanently delete a task from disk and database.
     * This delegates to permanentlyDeleteNote which handles both notes and tasks.
     *
     * - Parameters:
     *   - taskId: The ID of the task to permanently delete
     *   - sdId: The storage directory ID
     * - Throws: CRDTError if the operation fails
     */
    func permanentlyDeleteTask(taskId: String, sdId: String) async throws {
        // Delegate to permanentlyDeleteNote which already handles tasks
        try await permanentlyDeleteNote(noteId: taskId, sdId: sdId)
    }
}
