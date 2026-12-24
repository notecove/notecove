import Foundation

extension CRDTManager {
    /// Set the pinned state of a note to an explicit value (not a toggle).
    /// Follows the canonical write invariant: CRDT → activity log → SQL cache.
    ///
    /// - Parameters:
    ///   - noteId: The note ID to pin or unpin.
    ///   - sdId: The storage directory that owns the note.
    ///   - pinned: The desired pinned state.
    func setPinned(noteId: String, sdId: String, pinned: Bool) async throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let sdURL = resolveSDURL(sdId: sdId) else {
            throw CRDTError.fileNotFound("Storage directory not found: \(sdId)")
        }

        let notesDir = getNoteDirectory(noteId: noteId, sdURL: sdURL)
        guard FileManager.default.fileExists(atPath: notesDir.path) else {
            throw CRDTError.fileNotFound(notesDir.path)
        }

        let logsDir = notesDir.appendingPathComponent("logs")
        let now = Int64(Date().timeIntervalSince1970 * 1000)

        let wasOpen = isNoteOpen(noteId: noteId)
        if !wasOpen {
            _ = try await loadNoteWithCaching(noteId: noteId, sdURL: sdURL, sdId: sdId)
        }

        // CRDT write
        guard let result = bridge.invokeMethod("setPinned", withArguments: [noteId, pinned]),
              let updateBase64 = result.toString(), !updateBase64.isEmpty else {
            if !wasOpen { bridge.invokeMethod("closeNote", withArguments: [noteId]) }
            throw CRDTError.javaScriptError("Failed to set pinned state")
        }

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            if !wasOpen { bridge.invokeMethod("closeNote", withArguments: [noteId]) }
            throw CRDTError.javaScriptError(message)
        }

        // Activity log write
        let profileId = ProfileID.sharedForCRDT!.id
        let instanceId = InstanceID.sharedForCRDT!.id
        let timestamp = Int(Date().timeIntervalSince1970 * 1000)
        let sequenceNumber = await MainActor.run { ActivityLogger.shared.getNextSequenceNumber(for: noteId) }

        do {
            try FileManager.default.createDirectory(at: logsDir, withIntermediateDirectories: true)
            if let appendableFile = try findAppendableLogFile(in: logsDir, profileId: profileId, instanceId: instanceId) {
                try appendToLogFile(
                    at: appendableFile,
                    updateBase64: updateBase64,
                    timestamp: timestamp,
                    sequence: sequenceNumber
                )
            } else {
                try createNewLogFile(
                    in: logsDir,
                    profileId: profileId,
                    instanceId: instanceId,
                    timestamp: timestamp,
                    updateBase64: updateBase64,
                    sequence: sequenceNumber
                )
                compressFinishedLogFiles(in: logsDir, profileId: profileId, instanceId: instanceId)
            }
        } catch {
            if !wasOpen { bridge.invokeMethod("closeNote", withArguments: [noteId]) }
            throw error
        }

        Task { @MainActor in
            ActivityLogger.shared.recordNoteActivity(noteId: noteId, sequenceNumber: sequenceNumber)
        }

        saveNoteSnapshot(noteId: noteId, sdId: sdId)

        if !wasOpen { bridge.invokeMethod("closeNote", withArguments: [noteId]) }

        // SQL cache update
        let note: NoteRecord? = await MainActor.run { try? DatabaseManager.shared.fetchNote(id: noteId) }
        guard let note = note else {
            throw CRDTError.fileNotFound("Note \(noteId) not found in database")
        }

        let updated = NoteRecord(
            id: note.id,
            title: note.title,
            sdId: note.sdId,
            folderId: note.folderId,
            created: note.created,
            modified: now,
            deleted: note.deleted,
            pinned: pinned,
            contentPreview: note.contentPreview,
            contentText: note.contentText,
            headingsJson: note.headingsJson
        )
        try await MainActor.run { try DatabaseManager.shared.upsertNote(updated) }

        NotificationCenter.default.post(name: .notesDidChange, object: nil)
    }
}
