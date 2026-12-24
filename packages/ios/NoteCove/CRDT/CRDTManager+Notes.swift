// swiftlint:disable file_length
import Foundation
import JavaScriptCore

// MARK: - Note Operations

extension CRDTManager {
    /// Load a note's CRDT state from storage directory using 3-tier caching
    /// - Parameters:
    ///   - noteId: The note ID
    ///   - sdId: The storage directory ID where the note is located
    /// - Returns: Base64-encoded CRDT state
    /// - Throws: CRDTError.filesDownloading if iCloud files need to be downloaded first
    func loadNoteState(noteId: String, sdId: String) async throws -> String {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        // Look up the SD by ID
        guard let sd = storageManager.getConcurrentDirectory(id: sdId),
              let sdURL = sd.url else {
            let registeredIds = storageManager.concurrentRegisteredDirectories.map { $0.id }
            NSLog("[CRDTManager] loadNoteState ERROR: SD not found. Looking for: '%@', Registered: %@",
                  sdId, registeredIds.joined(separator: ", "))
            throw CRDTError.fileNotFound("Storage directory not found: \(sdId)")
        }

        // Use shared 3-tier cache loading
        let result = try await loadNoteWithCaching(noteId: noteId, sdURL: sdURL, sdId: sdId)

        // Optimization: bypass getDocumentState when DB cache is current
        if result.newRecordsApplied == 0, let cachedBase64 = result.cachedBase64FromDB {
            return cachedBase64
        }

        // Get the combined state
        guard let state = bridge.invokeMethod("getDocumentState", withArguments: [noteId]),
              let stateString = state.toString() else {
            throw CRDTError.noteNotOpen(noteId)
        }

        // Save snapshot so future loads can use the cache tier instead of replaying all logs
        saveNoteSnapshot(noteId: noteId, sdId: sdId)

        return stateString
    }

    /// Extract metadata (title, preview) from a note's CRDT state
    /// - Parameter stateBase64: Base64-encoded CRDT state
    /// - Returns: Extracted metadata
    func extractMetadata(from stateBase64: String) throws -> NoteMetadata {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let titleValue = bridge.invokeMethod("extractTitle", withArguments: [stateBase64]),
              let title = titleValue.toString() else {
            throw CRDTError.javaScriptError("Failed to extract title")
        }

        guard let contentValue = bridge.invokeMethod("extractContent", withArguments: [stateBase64]),
              let content = contentValue.toString() else {
            throw CRDTError.javaScriptError("Failed to extract content")
        }

        // Generate preview from content (first ~100 chars, excluding title)
        let preview = String(content.prefix(200)).trimmingCharacters(in: .whitespacesAndNewlines)

        return NoteMetadata(title: title, preview: preview)
    }

    /// Close a note and free its memory
    func closeNote(noteId: String) {
        guard isInitialized, let bridge = bridge else { return }
        bridge.invokeMethod("closeNote", withArguments: [noteId])
    }

    /// Get the Yjs state vector for an open note, base64-encoded.
    func getNoteStateVector(noteId: String) -> String? {
        guard isInitialized, let bridge = bridge else { return nil }
        guard let result = bridge.invokeMethod("getNoteStateVector", withArguments: [noteId]),
              let sv = result.toString(), !sv.isEmpty, sv != "undefined" else { return nil }
        return sv
    }

    /// Compute base64-encoded update containing all ops not in the remote state vector.
    func getMissingNoteUpdates(noteId: String, remoteStateVectorBase64: String) -> String? {
        guard isInitialized, let bridge = bridge else { return nil }
        guard let result = bridge.invokeMethod("getMissingNoteUpdates", withArguments: [noteId, remoteStateVectorBase64]),
              let update = result.toString(), !update.isEmpty, update != "undefined" else { return nil }
        return update
    }

    /// Get the full document state for an already-open note.
    /// Used by syncNote to push updates to the editor without a second full load.
    /// - Parameter noteId: The note ID (must be open via loadNoteInfo with keepOpen: true)
    /// - Returns: Base64-encoded Yjs state, or nil if note not open
    func getDocumentStateForOpenNote(noteId: String) -> String? {
        guard isInitialized, let bridge = bridge else { return nil }
        guard let result = bridge.invokeMethod("getDocumentState", withArguments: [noteId]),
              let base64 = result.toString(), !base64.isEmpty, base64 != "undefined" else {
            return nil
        }
        return base64
    }

    /// Check if a note is currently open
    /// - Parameter noteId: The note ID
    /// - Returns: true if the note is open, false otherwise
    func isNoteOpen(noteId: String) -> Bool {
        guard isInitialized, let bridge = bridge else { return false }
        guard let result = bridge.invokeMethod("isNoteOpen", withArguments: [noteId]) else {
            return false
        }
        return result.toBool()
    }

    /// Get the vector clock for an open note
    /// - Parameter noteId: The note ID
    /// - Returns: Vector clock JSON string, or nil if note is not open
    func getVectorClock(noteId: String) -> String? {
        guard isInitialized, let bridge = bridge else { return nil }
        guard let result = bridge.invokeMethod("getVectorClock", withArguments: [noteId]),
              let clockJson = result.toString(),
              clockJson != "{}" else {
            return nil
        }
        return clockJson
    }

    /// Get the document state for an open note
    /// - Parameter noteId: The note ID
    /// - Returns: Base64-encoded document state, or nil if note is not open
    func getDocumentState(noteId: String) -> String? {
        guard isInitialized, let bridge = bridge else { return nil }
        guard let result = bridge.invokeMethod("getDocumentState", withArguments: [noteId]),
              let stateBase64 = result.toString(),
              !stateBase64.isEmpty,
              stateBase64 != "undefined" else {
            return nil
        }
        return stateBase64
    }

    /// Load a note and get its content as HTML for rendering, using 3-tier caching
    /// - Parameter noteId: The note ID
    /// - Returns: HTML string of the note content
    func loadNoteContentAsHTML(noteId: String, sdId: String? = nil) async throws -> String {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        let resolvedSdId: String
        let sdURL: URL
        if let sdId = sdId, let url = resolveSDURL(sdId: sdId) {
            resolvedSdId = sdId
            sdURL = url
        } else if let activeDir = storageManager.concurrentActiveDirectory, let url = activeDir.url {
            resolvedSdId = activeDir.id
            sdURL = url
        } else {
            throw CRDTError.fileNotFound("No storage directory available")
        }

        // Use shared 3-tier cache loading
        _ = try await loadNoteWithCaching(noteId: noteId, sdURL: sdURL, sdId: resolvedSdId)

        // Extract content as HTML
        guard let result = bridge.invokeMethod("extractContentAsHTML", withArguments: [noteId]),
              let html = result.toString() else {
            bridge.invokeMethod("closeNote", withArguments: [noteId])
            throw CRDTError.javaScriptError("Failed to extract HTML content")
        }

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            bridge.invokeMethod("closeNote", withArguments: [noteId])
            throw CRDTError.javaScriptError(message)
        }

        // Save snapshot before closing so future loads can use the cache tier
        saveNoteSnapshot(noteId: noteId, sdId: resolvedSdId)

        bridge.invokeMethod("closeNote", withArguments: [noteId])

        return html
    }

    /// Apply a Yjs update directly to the bridge's in-memory note document.
    /// This keeps the JSContext bridge ydoc in sync with WKWebView editor changes so that
    /// saveSnapshotAndUpdateMetadata reads the correct state when the user navigates away.
    /// - Parameters:
    ///   - noteId: The note ID (must be open in bridge)
    ///   - updateBase64: The Yjs update as base64 string
    func applyNoteUpdateToBridge(noteId: String, updateBase64: String) {
        guard isInitialized, let bridge = bridge else { return }
        bridge.invokeMethod("applyUpdate", withArguments: [noteId, updateBase64])
        if let exception = jsContext?.exception {
            print("[CRDTManager] applyNoteUpdateToBridge: JS error for note \(noteId): \(exception)")
            jsContext?.exception = nil
        }
    }

    /// Save a CRDT update to disk as a new log file
    /// - Parameters:
    ///   - noteId: The note ID
    ///   - updateBase64: The Yjs update as base64 string
    ///   - sdId: The storage directory ID where this note lives
    /// - Throws: CRDTError if save fails
    func saveNoteUpdate(noteId: String, updateBase64: String, sdId: String) async throws {
        guard isInitialized, bridge != nil else {
            throw CRDTError.bridgeNotInitialized
        }

        // Guard: JS bridge functions return "ERROR:..." strings on failure instead of throwing.
        // Catch early here so the error context includes the note ID.
        if updateBase64.hasPrefix("ERROR:") {
            throw CRDTError.javaScriptError(String(updateBase64.dropFirst("ERROR:".count)))
        }

        guard let sdURL = resolveSDURL(sdId: sdId) else {
            throw CRDTError.fileNotFound("Storage directory not found: \(sdId)")
        }

        // Use sharded path: {SD}/notes/{first}/{second}/{noteId}/logs/
        let noteDir = getNoteDirectory(noteId: noteId, sdURL: sdURL)
        let logsDir = noteDir.appendingPathComponent("logs")

        // Create logs directory if needed
        try FileManager.default.createDirectory(at: logsDir, withIntermediateDirectories: true)

        // Get profile ID (unique per installation), instance ID, and timestamp
        let profileId = ProfileID.sharedForCRDT!.id
        let instanceId = InstanceID.sharedForCRDT!.id
        let timestamp = Int(Date().timeIntervalSince1970 * 1000)

        // Get sequence number FIRST - this must match what we write to activity log
        let sequenceNumber = await MainActor.run { ActivityLogger.shared.getNextSequenceNumber(for: noteId) }

        // Try to find an existing appendable log file for this profile+instance
        if let appendableFile = try findAppendableLogFile(in: logsDir, profileId: profileId, instanceId: instanceId) {
            // Append to the existing file
            try appendToLogFile(
                at: appendableFile,
                updateBase64: updateBase64,
                timestamp: timestamp,
                sequence: sequenceNumber
            )
            print("[CRDTManager] Appended note update to \(appendableFile.lastPathComponent), seq=\(sequenceNumber)")
        } else {
            // Create a new log file
            try createNewLogFile(
                in: logsDir,
                profileId: profileId,
                instanceId: instanceId,
                timestamp: timestamp,
                updateBase64: updateBase64,
                sequence: sequenceNumber
            )
            print("[CRDTManager] Created new note log file, seq=\(sequenceNumber)")

            // Compress any finished log files from this profile+instance (rotation)
            compressFinishedLogFiles(in: logsDir, profileId: profileId, instanceId: instanceId)
        }

        // Record activity for sync - sequence MUST match what we wrote to CRDT log
        let capturedNoteId = noteId
        let capturedSeqNum = sequenceNumber
        Task { @MainActor in
            ActivityLogger.shared.recordNoteActivity(noteId: capturedNoteId, sequenceNumber: capturedSeqNum)
        }
    }

    /// Generate a unique compact ID (used for SDs, notes, folders, etc.)
    /// Uses the same format as desktop's generateCompactId()
    /// - Returns: A unique ID string
    func generateId() throws -> String {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let idResult = bridge.invokeMethod("generateNoteId", withArguments: []),
              let newId = idResult.toString(), !newId.isEmpty else {
            throw CRDTError.javaScriptError("Failed to generate ID")
        }

        return newId
    }

    /// Create a new empty note
    /// - Parameter folderId: Optional folder ID to place the note in
    /// - Returns: The new note ID
    func createNewNote(folderId: String? = nil) async throws -> String {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let activeDir = storageManager.concurrentActiveDirectory,
              let sdURL = activeDir.url else {
            throw CRDTError.fileNotFound("No active storage directory")
        }

        // Generate a new note ID
        guard let idResult = bridge.invokeMethod("generateNoteId", withArguments: []),
              let noteId = idResult.toString(), !noteId.isEmpty else {
            throw CRDTError.javaScriptError("Failed to generate note ID")
        }

        // Create the note folder structure (all subdirectories upfront to avoid
        // iCloud sync conflicts when two machines create the same directory independently)
        let notesDir = getNoteDirectory(noteId: noteId, sdURL: sdURL)
        let logsDir = notesDir.appendingPathComponent("logs")
        try FileManager.default.createDirectory(at: logsDir, withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: notesDir.appendingPathComponent("snapshots"), withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: notesDir.appendingPathComponent("attachments"), withIntermediateDirectories: true)

        // Create an empty note document in JS
        bridge.invokeMethod("createNote", withArguments: [noteId])

        // Initialize metadata so extractNoteMetadata returns a valid (non-deleted) note.
        // Without this, hasMetadata() returns false → extractNoteMetadata returns deleted:true
        // → upsertNote writes deleted=true → note vanishes after first DB refresh.
        let timestamp = Int(Date().timeIntervalSince1970 * 1000)
        let noteMeta: [String: Any] = [
            "id": noteId,
            "sdId": activeDir.id,
            "folderId": folderId as Any? ?? NSNull(),
            "created": timestamp,
            "modified": timestamp,
        ]
        guard let initResult = bridge.invokeMethod("initializeNote", withArguments: [noteId, noteMeta]),
              let initDict = initResult.toDictionary() as? [String: Any],
              let stateBase64 = initDict["updateBase64"] as? String else {
            bridge.invokeMethod("closeNote", withArguments: [noteId])
            throw CRDTError.javaScriptError("Failed to initialize note metadata")
        }

        // Save the initial state as a log file
        let profileId = ProfileID.sharedForCRDT!.id
        let instanceId = InstanceID.sharedForCRDT!.id

        // Generate log filename: {profileId}.{instanceId}.{timestamp}.crdtlog
        guard let filenameResult = bridge.invokeMethod("generateLogFilename", withArguments: [profileId, instanceId, timestamp]),
              let filename = filenameResult.toString() else {
            throw CRDTError.javaScriptError("Failed to generate log filename")
        }

        // Use getNextSequenceNumber so ActivityLogger's counter advances to 1.
        // Hardcoding sequenceNumber:1 without calling getNextSequenceNumber() kept the
        // counter at 0, causing the first saveNoteUpdate() to also return seq=1 —
        // duplicating the activity log entry and breaking cross-device replication.
        let creationSeq = await MainActor.run { ActivityLogger.shared.getNextSequenceNumber(for: noteId) }

        guard let logDataResult = bridge.invokeMethod("createLogFileFromUpdate", withArguments: [stateBase64, timestamp, creationSeq]),
              let logDataBase64 = logDataResult.toString() else {
            throw CRDTError.javaScriptError("Failed to create log file")
        }

        guard let logData = Data(base64Encoded: logDataBase64) else {
            throw CRDTError.invalidBase64
        }

        let fileURL = logsDir.appendingPathComponent(filename)
        try SDFileGateway.shared.writeFile(fileURL, logData)

        // Record activity for sync
        let createdNoteId = noteId
        Task { @MainActor in
            ActivityLogger.shared.recordNoteActivity(noteId: createdNoteId, sequenceNumber: creationSeq)
        }

        // Close the note after creating
        bridge.invokeMethod("closeNote", withArguments: [noteId])

        // Sync the new note to the database immediately
        do {
            let noteInfo = try await loadNoteInfo(noteId: noteId)
            let record = NoteRecord(
                id: noteInfo.id,
                title: noteInfo.title,
                sdId: activeDir.id,
                folderId: folderId,  // Use the provided folderId parameter
                created: Int64(noteInfo.createdAt.timeIntervalSince1970 * 1000),
                modified: Int64(noteInfo.modifiedAt.timeIntervalSince1970 * 1000),
                deleted: noteInfo.deleted,
                pinned: noteInfo.pinned,
                contentPreview: noteInfo.preview,
                contentText: noteInfo.preview,
                headingsJson: noteInfo.headingsJson
            )
            let r = record
            try await MainActor.run { try DatabaseManager.shared.upsertNote(r) }
            print("[CRDTManager] Created new note and synced to database: \(noteId)")
        } catch {
            print("[CRDTManager] Warning: Created note \(noteId) but failed to sync to database: \(error)")
            // Don't throw - the note was created on disk successfully
        }

        return noteId
    }

    /// List all note IDs in the storage directory
    /// Handles both flat (legacy) and two-level sharded structure
    /// Sharded: {SD}/notes/{a}/{b}/{noteId}/
    /// Flat: {SD}/notes/{noteId}/
    /// - Returns: Array of note ID strings
    func listNoteIds() throws -> [String] {
        guard let activeDir = storageManager.concurrentActiveDirectory,
              let sdURL = activeDir.url else {
            throw CRDTError.fileNotFound("No active storage directory")
        }
        return try listNoteIds(sdURL: sdURL)
    }

    /// List all note IDs in the given storage directory URL
    func listNoteIds(sdURL: URL) throws -> [String] {
        let notesDir = sdURL.appendingPathComponent("notes")
        guard FileManager.default.fileExists(atPath: notesDir.path) else {
            return []
        }

        var noteIds: [String] = []

        let contents = try FileManager.default.contentsOfDirectory(at: notesDir, includingPropertiesForKeys: [.isDirectoryKey])
        for url in contents {
            var isDir: ObjCBool = false
            guard FileManager.default.fileExists(atPath: url.path, isDirectory: &isDir), isDir.boolValue else {
                continue
            }

            let name = url.lastPathComponent

            // Check if this is a sharded directory (single character) or a note directory
            if name.count == 1 {
                // This is a first-level shard directory - scan recursively
                let shardedNotes = try scanShardedNotes(firstLevelDir: url)
                noteIds.append(contentsOf: shardedNotes)
            } else {
                // This is a direct note directory (flat structure)
                noteIds.append(name)
            }
        }

        return noteIds
    }

    /// Scan two-level sharded notes directory structure
    /// {firstLevelDir}/{b}/{noteId}/
    private func scanShardedNotes(firstLevelDir: URL) throws -> [String] {
        var noteIds: [String] = []

        let secondLevelDirs = try FileManager.default.contentsOfDirectory(
            at: firstLevelDir,
            includingPropertiesForKeys: [.isDirectoryKey]
        )

        for secondLevelURL in secondLevelDirs {
            var isDir: ObjCBool = false
            guard FileManager.default.fileExists(atPath: secondLevelURL.path, isDirectory: &isDir),
                  isDir.boolValue,
                  secondLevelURL.lastPathComponent.count == 1 else {
                continue
            }

            // Read actual note directories
            let noteDirs = try FileManager.default.contentsOfDirectory(
                at: secondLevelURL,
                includingPropertiesForKeys: [.isDirectoryKey]
            )

            for noteURL in noteDirs {
                var isNoteDir: ObjCBool = false
                if FileManager.default.fileExists(atPath: noteURL.path, isDirectory: &isNoteDir), isNoteDir.boolValue {
                    noteIds.append(noteURL.lastPathComponent)
                }
            }
        }

        return noteIds
    }

    /// Get the path to a note's directory in a storage directory
    /// Uses sharded structure: {SD}/notes/{a}/{b}/{noteId}/
    func getNoteDirectory(noteId: String, sdURL: URL) -> URL {
        let notesDir = sdURL.appendingPathComponent("notes")

        // Use sharded path structure
        guard noteId.count >= 2 else {
            // Fallback for edge cases (very short IDs)
            return notesDir.appendingPathComponent(noteId)
        }

        let firstChar = String(noteId.prefix(1)).lowercased()
        let secondChar = String(noteId.dropFirst().prefix(1)).lowercased()
        return notesDir
            .appendingPathComponent(firstChar)
            .appendingPathComponent(secondChar)
            .appendingPathComponent(noteId)
    }

    /// Get the path to a task's directory in a storage directory
    /// Uses sharded structure: {SD}/tasks/{a}/{b}/{taskId}/
    func getTaskDirectory(taskId: String, sdURL: URL) -> URL {
        let tasksDir = sdURL.appendingPathComponent("tasks")

        // Use sharded path structure
        guard taskId.count >= 2 else {
            // Fallback for edge cases (very short IDs)
            return tasksDir.appendingPathComponent(taskId)
        }

        let firstChar = String(taskId.prefix(1)).lowercased()
        let secondChar = String(taskId.dropFirst().prefix(1)).lowercased()
        return tasksDir
            .appendingPathComponent(firstChar)
            .appendingPathComponent(secondChar)
            .appendingPathComponent(taskId)
    }

    /// Load a note and extract its metadata
    /// - Parameter noteId: The note ID
    /// - Returns: NoteInfo with title, preview, folder, dates, etc.
    func loadNoteInfo(noteId: String) async throws -> NoteInfo {
        guard let activeDir = storageManager.concurrentActiveDirectory,
              let sdURL = activeDir.url else {
            throw CRDTError.fileNotFound("No active storage directory")
        }
        return try await loadNoteInfo(noteId: noteId, sdURL: sdURL, sdId: activeDir.id, saveSnapshot: false).noteInfo
    }

    /// Load all notes and return their metadata
    /// - Returns: Array of NoteInfo, excluding deleted notes
    func loadAllNotes() async throws -> [NoteInfo] {
        let noteIds = try listNoteIds()
        var notes: [NoteInfo] = []

        for noteId in noteIds {
            do {
                let noteInfo = try await loadNoteInfo(noteId: noteId)
                if !noteInfo.deleted {
                    notes.append(noteInfo)
                }
            } catch {
                print("[CRDTManager] Error loading note \(noteId): \(error)")
                // Continue with other notes
            }
        }

        // Sort by modified date descending (newest first)
        return notes.sorted { $0.modifiedAt > $1.modifiedAt }
    }

    /// Move a note to a different folder, using 3-tier caching
    /// - Parameters:
    ///   - noteId: The note ID
    ///   - folderId: The target folder ID (nil for "All Notes")
    func moveNoteToFolder(noteId: String, sdId: String, folderId: String?) async throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let sdURL = resolveSDURL(sdId: sdId) else {
            throw CRDTError.fileNotFound("Storage directory not found: \(sdId)")
        }

        // Use shared 3-tier cache loading
        _ = try await loadNoteWithCaching(noteId: noteId, sdURL: sdURL, sdId: sdId)

        // Move the note to the folder (use NSNull for nil to convert to JS null)
        let folderIdArg: Any = folderId ?? NSNull()
        let args: [Any] = [noteId, folderIdArg]
        guard let result = bridge.invokeMethod("moveNoteToFolder", withArguments: args),
              let stateBase64 = result.toString(), !stateBase64.isEmpty else {
            bridge.invokeMethod("closeNote", withArguments: [noteId])
            throw CRDTError.javaScriptError("Failed to move note to folder")
        }

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            bridge.invokeMethod("closeNote", withArguments: [noteId])
            throw CRDTError.javaScriptError(message)
        }

        // Save the update to disk (append to existing log file if possible)
        let profileId = ProfileID.sharedForCRDT!.id
        let instanceId = InstanceID.sharedForCRDT!.id
        let timestamp = Int(Date().timeIntervalSince1970 * 1000)

        let sequenceNumber = await MainActor.run { ActivityLogger.shared.getNextSequenceNumber(for: noteId) }

        let notesDir = getNoteDirectory(noteId: noteId, sdURL: sdURL)
        let logsDir = notesDir.appendingPathComponent("logs")
        try FileManager.default.createDirectory(at: logsDir, withIntermediateDirectories: true)

        if let appendableFile = try findAppendableLogFile(in: logsDir, profileId: profileId, instanceId: instanceId) {
            try appendToLogFile(
                at: appendableFile,
                updateBase64: stateBase64,
                timestamp: timestamp,
                sequence: sequenceNumber
            )
        } else {
            try createNewLogFile(
                in: logsDir,
                profileId: profileId,
                instanceId: instanceId,
                timestamp: timestamp,
                updateBase64: stateBase64,
                sequence: sequenceNumber
            )
            compressFinishedLogFiles(in: logsDir, profileId: profileId, instanceId: instanceId)
        }

        let mnNoteId = noteId
        let mnSeqNum = sequenceNumber
        Task { @MainActor in
            ActivityLogger.shared.recordNoteActivity(noteId: mnNoteId, sequenceNumber: mnSeqNum)
        }

        // Save snapshot after modification
        saveSnapshotAndUpdateMetadata(noteId: noteId, sdId: sdId)

        bridge.invokeMethod("closeNote", withArguments: [noteId])

        print("[CRDTManager] Moved note \(noteId) to folder: \(folderId ?? "All Notes")")
    }

    /// Extract headings JSON from an already-open note in the bridge
    /// Does NOT load/close the note — caller must ensure it's already open
    /// Returns nil if extraction fails (non-fatal)
    func extractHeadingsJson(noteId: String) -> String? {
        guard let bridge = bridge else { return nil }

        guard let result = bridge.invokeMethod("extractHeadings", withArguments: [noteId]) else {
            return nil
        }

        if let exception = jsContext?.exception {
            jsContext?.exception = nil
            print("[CRDTManager] extractHeadingsJson: JS exception: \(exception)")
            return nil
        }

        guard result.isArray, let array = result.toArray() else {
            return nil
        }

        // Serialize to JSON string
        var headings: [[String: Any]] = []
        for item in array {
            guard let dict = item as? [String: Any],
                  let headingId = dict["id"] as? String,
                  let text = dict["text"] as? String,
                  let level = dict["level"] as? Int else {
                continue
            }
            headings.append(["id": headingId, "text": text, "level": level])
        }

        guard let jsonData = try? JSONSerialization.data(withJSONObject: headings),
              let jsonString = String(data: jsonData, encoding: .utf8) else {
            return nil
        }

        return jsonString
    }

    /// Extract headings from a note for link autocomplete, using 3-tier caching
    /// Note: Loads and closes the note if not already open
    /// Internal: used during sync paths only, not from Views (see ADR/architecture/data-flow.md)
    /// - Parameter noteId: The note ID
    /// - Returns: Array of HeadingInfo objects
    func extractHeadings(noteId: String, sdId: String? = nil) async throws -> [HeadingInfo] {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        let resolvedSdId: String
        let sdURL: URL
        if let sdId = sdId, let url = resolveSDURL(sdId: sdId) {
            resolvedSdId = sdId
            sdURL = url
        } else if let activeDir = storageManager.concurrentActiveDirectory, let url = activeDir.url {
            resolvedSdId = activeDir.id
            sdURL = url
        } else {
            throw CRDTError.fileNotFound("No storage directory available")
        }

        // Use shared 3-tier cache loading
        _ = try await loadNoteWithCaching(noteId: noteId, sdURL: sdURL, sdId: resolvedSdId)

        // Extract headings using the bridge
        guard let result = bridge.invokeMethod("extractHeadings", withArguments: [noteId]) else {
            bridge.invokeMethod("closeNote", withArguments: [noteId])
            throw CRDTError.noteNotOpen(noteId)
        }

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            bridge.invokeMethod("closeNote", withArguments: [noteId])
            throw CRDTError.javaScriptError(message)
        }

        var headings: [HeadingInfo] = []

        if result.isArray, let array = result.toArray() {
            for item in array {
                guard let dict = item as? [String: Any],
                      let id = dict["id"] as? String,
                      let text = dict["text"] as? String,
                      let level = dict["level"] as? Int else {
                    continue
                }

                headings.append(HeadingInfo(id: id, text: text, level: level))
            }
        }

        // Save snapshot before closing so future loads can use the cache tier
        saveNoteSnapshot(noteId: noteId, sdId: resolvedSdId)

        bridge.invokeMethod("closeNote", withArguments: [noteId])

        return headings
    }

    /// Get the full Yjs state for a note as base64
    /// Used to push updates to the editor when remote changes arrive.
    /// Note: The note must be loaded first via loadNoteInfo or loadNoteStateForEditor.
    /// - Parameter noteId: The note ID
    /// - Returns: Base64-encoded Yjs state, or nil if note not loaded
    func getFullStateBase64(noteId: String) -> String? {
        guard isInitialized, let bridge = bridge else {
            print("[CRDTManager] getFullStateBase64: not initialized")
            return nil
        }

        guard let result = bridge.invokeMethod("getDocumentState", withArguments: [noteId]),
              let stateBase64 = result.toString(),
              !stateBase64.isEmpty,
              stateBase64 != "undefined" else {
            print("[CRDTManager] getFullStateBase64: note \(noteId) not loaded or no state")
            return nil
        }

        return stateBase64
    }
}
