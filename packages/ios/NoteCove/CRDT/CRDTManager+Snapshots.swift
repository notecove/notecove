import Foundation
import JavaScriptCore

// MARK: - Snapshot Operations

extension CRDTManager {
    /// Extract snapshot file data by calling the JS bridge. Must be called from within
    /// the actor context (CRDTActor queue) to satisfy JSContext thread-affinity.
    /// Returns (filename, raw snapshot data) or nil on failure.
    internal func extractSnapshotFileData(bridge: JSValue, noteId: String) -> (filename: String, data: Data)? {
        let profileId = ProfileID.sharedForCRDT?.id ?? ""
        let instanceId = InstanceID.sharedForCRDT?.id ?? ""
        guard !profileId.isEmpty, !instanceId.isEmpty else { return nil }
        guard let result = bridge.invokeMethod("createSnapshotForFilesystem",
                                               withArguments: [noteId, profileId, instanceId]),
              !result.isNull, !result.isUndefined,
              let dict = result.toDictionary(),
              let filename = dict["filename"] as? String,
              let base64Data = dict["data"] as? String,
              let data = Data(base64Encoded: base64Data) else {
            print("[CRDTManager] extractSnapshotFileData: failed for \(noteId)")
            return nil
        }
        return (filename: filename, data: data)
    }

    /// Load a note and get its Yjs state as base64 for the TipTap editor
    /// Note: This keeps the note open for editing. Call closeNote() when done.
    /// Uses DB snapshot caching for faster loading - only applies new log files.
    /// - Parameters:
    ///   - noteId: The note ID
    ///   - sdId: The storage directory ID where the note is located
    /// - Returns: Base64-encoded Yjs state
    func loadNoteStateForEditor(noteId: String, sdId: String) async throws -> String {
        #if DEBUG
        let tTotal = CFAbsoluteTimeGetCurrent()
        #endif

        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        // Look up the SD by ID
        guard let sd = storageManager.getConcurrentDirectory(id: sdId),
              let sdURL = sd.url else {
            // Log detailed debug info to help diagnose registration issues
            let registeredIds = storageManager.concurrentRegisteredDirectories.map { $0.id }
            NSLog("[CRDTManager] ERROR: SD not found. Looking for: '%@', Registered: %@",
                  sdId, registeredIds.joined(separator: ", "))
            throw CRDTError.fileNotFound("Storage directory not found: \(sdId)")
        }

        let notesDir = getNoteDirectory(noteId: noteId, sdURL: sdURL)

        if !FileManager.default.fileExists(atPath: notesDir.path) {
            try? FileManager.default.createDirectory(
                at: notesDir.appendingPathComponent("logs"),
                withIntermediateDirectories: true
            )
            print("[CRDTManager] Note directory missing for \(noteId), created empty structure")
        }

        // Try to load from DB cache first (bridge call — must be main thread)
        #if DEBUG
        let tCache = CFAbsoluteTimeGetCurrent()
        #endif
        var cachedVectorClock: String?
        var cachedBase64FromDB: String?  // For bypass: skip getDocumentState when 0 new records
        let cachedState: NoteSyncStateRecord? = await MainActor.run {
            let db = DatabaseManager.shared
            guard db.isInitialized else { return nil }
            return try? db.fetchNoteSyncState(noteId: noteId, sdId: sdId)
        }
        if let cachedState = cachedState {
            let base64 = cachedState.documentState.base64EncodedString()
            let success = bridge.invokeMethod(
                "loadNoteFromCache",
                withArguments: [noteId, base64, cachedState.vectorClock]
            )

            if let successValue = success?.toBool(), successValue {
                cachedVectorClock = cachedState.vectorClock
                cachedBase64FromDB = base64
                print("[CRDTManager] Loaded note \(noteId) from DB cache")
            }
        }
        #if DEBUG
        let cacheMs = (CFAbsoluteTimeGetCurrent() - tCache) * 1000
        #endif

        // If no DB cache, try filesystem snapshot (bridge calls — must be main thread)
        #if DEBUG
        let tSnapshot = CFAbsoluteTimeGetCurrent()
        #endif
        if cachedVectorClock == nil {
            let loadedFromSnapshot = await MainActor.run { SnapshotManager.shared.loadNoteFromFilesystemSnapshot(noteId: noteId, sdURL: sdURL) }
            if loadedFromSnapshot {
                if let vectorClockResult = bridge.invokeMethod("getVectorClock", withArguments: [noteId]),
                   let vcString = vectorClockResult.toString(),
                   !vcString.isEmpty,
                   vcString != "{}" {
                    cachedVectorClock = vcString
                    print("[CRDTManager] Loaded note \(noteId) from filesystem snapshot")
                }
            }
        }
        #if DEBUG
        let snapshotMs = (CFAbsoluteTimeGetCurrent() - tSnapshot) * 1000
        #endif

        // If still no cache, create a fresh note (bridge call — must be main thread)
        if cachedVectorClock == nil {
            bridge.invokeMethod("createNote", withArguments: [noteId])
            print("[CRDTManager] No cache for note \(noteId), loading from scratch")
        }

        // Check for pending iCloud downloads before reading log files
        let logsDir = notesDir.appendingPathComponent("logs")
        if FileManager.default.fileExists(atPath: logsDir.path) {
            let pendingCount = iCloudFileHelper.pendingDownloadCount(in: logsDir)
            if pendingCount > 0 {
                iCloudFileHelper.startDownloadingDirectory(logsDir)
                bridge.invokeMethod("closeNote", withArguments: [noteId])
                throw CRDTError.filesDownloading(count: pendingCount)
            }
        }

        // Read log files on a background thread (file I/O: enumerate, read, decompress, base64 encode)
        #if DEBUG
        let tLogIO = CFAbsoluteTimeGetCurrent()
        #endif
        let preparedLogs = try await Task.detached(priority: .userInitiated) {
            try prepareLogFilesForBridge(logsDir: logsDir)
        }.value
        #if DEBUG
        let logIOMs = (CFAbsoluteTimeGetCurrent() - tLogIO) * 1000
        #endif

        // Apply log files via bridge on CRDT queue.
        // Actor isolation (CRDTExecutor) ensures we're already on the dedicated serial queue —
        // no MainActor.run hop needed. JSContext is safely single-threaded by construction.
        #if DEBUG
        let tBridge = CFAbsoluteTimeGetCurrent()
        #endif
        var newRecords = 0
        let fileCount = preparedLogs.count

        if !preparedLogs.isEmpty {
            let result = bridge.invokeMethod("applyMultipleLogFiles", withArguments: [noteId, preparedLogs, true])
            newRecords = Int(result?.toInt32() ?? 0)

            if let exception = jsContext?.exception {
                print("[CRDTManager] Error in batch log application for \(noteId): \(exception)")
                jsContext?.exception = nil
            }
        }

        if cachedVectorClock != nil {
            print("[CRDTManager] Note \(noteId): \(newRecords) new records from \(fileCount) log files (batch, with tracking)")
        } else {
            print("[CRDTManager] Note \(noteId): loaded \(newRecords) records from \(fileCount) log files (batch, no cache)")
        }

        let stateBase64: String
        // Bypass getDocumentState when DB cache is current (0 new records applied).
        // The Y.Doc state is identical to the cached state — re-encoding is a waste.
        if newRecords == 0, let cachedBase64 = cachedBase64FromDB {
            #if DEBUG
            NSLog("[NoteLoad] Bypassed getDocumentState for %@ — returning cached state (0 new records)", noteId)
            #endif
            stateBase64 = cachedBase64
        } else {
            // Get the document state as base64 (only when new records were applied or no DB cache)
            #if DEBUG
            let tGetState = CFAbsoluteTimeGetCurrent()
            #endif
            guard let stateResult = bridge.invokeMethod("getDocumentState", withArguments: [noteId]),
                  let state = stateResult.toString() else {
                bridge.invokeMethod("closeNote", withArguments: [noteId])
                throw CRDTError.javaScriptError("Failed to get document state")
            }
            #if DEBUG
            NSLog("[NoteLoad] getDocumentState for %@ took %.1fms", noteId, (CFAbsoluteTimeGetCurrent() - tGetState) * 1000)
            #endif

            if let exception = jsContext?.exception {
                let message = exception.toString() ?? "Unknown error"
                jsContext?.exception = nil
                bridge.invokeMethod("closeNote", withArguments: [noteId])
                throw CRDTError.javaScriptError(message)
            }
            stateBase64 = state
        }
        let newRecordsApplied = newRecords
        let filesProcessed = fileCount
        #if DEBUG
        let bridgeMs = (CFAbsoluteTimeGetCurrent() - tBridge) * 1000
        let totalMs = (CFAbsoluteTimeGetCurrent() - tTotal) * 1000
        NSLog("[NoteLoad] note %@: cache=%.1fms, snapshot=%.1fms, logIO=%.1fms, bridge=%.1fms (%d files, %d new), total=%.1fms",
              noteId, cacheMs, snapshotMs, logIOMs, bridgeMs, filesProcessed, newRecordsApplied, totalMs)
        #endif

        // Note: We don't close the note here - it stays open for editing
        return stateBase64
    }

    // MARK: - Shared 3-Tier Cache Loading

    /// Result of loading a note via the 3-tier cache strategy
    struct NoteLoadResult {
        /// Number of new CRDT records applied (0 = cache was fully current)
        let newRecordsApplied: Int
        /// Number of log files processed
        let filesProcessed: Int
        /// The cached base64 from DB, non-nil when DB cache was used.
        /// Callers can use this to bypass getDocumentState() when newRecordsApplied == 0.
        let cachedBase64FromDB: String?
    }

    /// Load a note using the 3-tier cache strategy: DB cache → filesystem snapshot → incremental CRDT logs.
    ///
    /// The note is left **open** in the JS bridge. The caller is responsible for:
    /// - Performing any operations on the open note (extract metadata, modify state, etc.)
    /// - Closing the note via `bridge.invokeMethod("closeNote", withArguments: [noteId])`
    /// - Optionally saving a snapshot via `saveSnapshotForNote()` or `saveNoteSnapshot()`
    ///
    /// - Parameters:
    ///   - noteId: The note ID
    ///   - sdURL: The storage directory URL
    ///   - sdId: The storage directory ID (for DB cache lookup)
    /// - Returns: A `NoteLoadResult` describing what was loaded
    /// - Throws: `CRDTError` on failure
    func loadNoteWithCaching(noteId: String, sdURL: URL, sdId: String) async throws -> NoteLoadResult {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        let notesDir = getNoteDirectory(noteId: noteId, sdURL: sdURL)

        guard FileManager.default.fileExists(atPath: notesDir.path) else {
            throw CRDTError.fileNotFound(notesDir.path)
        }

        // Tier 1: Try DB cache (fastest path)
        var cachedVectorClock: String?
        var cachedBase64FromDB: String?
        let cachedState: NoteSyncStateRecord? = await MainActor.run {
            let db = DatabaseManager.shared
            guard db.isInitialized else { return nil }
            return try? db.fetchNoteSyncState(noteId: noteId, sdId: sdId)
        }
        if let cachedState = cachedState {
            let base64 = cachedState.documentState.base64EncodedString()
            let success = bridge.invokeMethod(
                "loadNoteFromCache",
                withArguments: [noteId, base64, cachedState.vectorClock]
            )

            if let successValue = success?.toBool(), successValue {
                cachedVectorClock = cachedState.vectorClock
                cachedBase64FromDB = base64
                print("[CRDTManager] loadNoteWithCaching(\(noteId)): loaded from DB cache")
            }
        }

        // Tier 2: Try filesystem snapshot
        if cachedVectorClock == nil {
            let loadedFromSnapshot = await MainActor.run { SnapshotManager.shared.loadNoteFromFilesystemSnapshot(noteId: noteId, sdURL: sdURL) }
            if loadedFromSnapshot {
                if let vectorClockResult = bridge.invokeMethod("getVectorClock", withArguments: [noteId]),
                   let vcString = vectorClockResult.toString(),
                   !vcString.isEmpty,
                   vcString != "{}" {
                    cachedVectorClock = vcString
                    print("[CRDTManager] loadNoteWithCaching(\(noteId)): loaded from filesystem snapshot")
                }
            }
        }

        // Tier 3: Create fresh note (no cache available)
        if cachedVectorClock == nil {
            bridge.invokeMethod("createNote", withArguments: [noteId])
            print("[CRDTManager] loadNoteWithCaching(\(noteId)): no cache, loading from scratch")
        }

        // Check iCloud downloads
        let logsDir = notesDir.appendingPathComponent("logs")
        if FileManager.default.fileExists(atPath: logsDir.path) {
            let pendingCount = iCloudFileHelper.pendingDownloadCount(in: logsDir)
            if pendingCount > 0 {
                iCloudFileHelper.startDownloadingDirectory(logsDir)
                bridge.invokeMethod("closeNote", withArguments: [noteId])
                throw CRDTError.filesDownloading(count: pendingCount)
            }
        }

        // Read log files on background thread (file I/O: enumerate, read, decompress, base64)
        let preparedLogs = try await Task.detached(priority: .userInitiated) {
            try prepareLogFilesForBridge(logsDir: logsDir)
        }.value

        // Apply log files via bridge (must be main thread)
        // Always use tracking so vector clock is populated, even on fresh loads
        let jsCtx = jsContext
        var newRecords = 0
        let fileCount = preparedLogs.count

        if !preparedLogs.isEmpty {
            let result = bridge.invokeMethod("applyMultipleLogFiles", withArguments: [noteId, preparedLogs, true])
            newRecords = Int(result?.toInt32() ?? 0)

            if let exception = jsCtx?.exception {
                print("[CRDTManager] Error in batch log application for \(noteId): \(exception)")
                jsCtx?.exception = nil
            }
        }

        if cachedVectorClock != nil {
            print("[CRDTManager] loadNoteWithCaching(\(noteId)): \(newRecords) new records from \(fileCount) log files (with cache)")
        } else {
            print("[CRDTManager] loadNoteWithCaching(\(noteId)): loaded \(newRecords) records from \(fileCount) log files (from scratch)")
        }

        // Note is left open for the caller
        return NoteLoadResult(
            newRecordsApplied: newRecords,
            filesProcessed: fileCount,
            cachedBase64FromDB: cachedBase64FromDB
        )
    }

    /// Save a snapshot of the note's current state to the database
    /// This enables fast loading next time via loadNoteStateForEditor
    /// - Parameters:
    ///   - noteId: The note ID
    ///   - sdId: The storage directory ID where the note lives
    func saveNoteSnapshot(noteId: String, sdId: String) {
        guard isInitialized, let bridge = bridge else { return }

        // Get current document state
        guard let stateResult = bridge.invokeMethod("getDocumentState", withArguments: [noteId]),
              let stateBase64 = stateResult.toString(),
              !stateBase64.isEmpty,
              stateBase64 != "undefined" else {
            print("[CRDTManager] saveNoteSnapshot: note \(noteId) not open or no state")
            return
        }

        // Get current vector clock
        guard let clockResult = bridge.invokeMethod("getVectorClock", withArguments: [noteId]),
              let vectorClock = clockResult.toString() else {
            print("[CRDTManager] saveNoteSnapshot: failed to get vector clock for \(noteId)")
            return
        }

        // Decode state to Data
        guard let stateData = Data(base64Encoded: stateBase64) else {
            print("[CRDTManager] saveNoteSnapshot: failed to decode state for \(noteId)")
            return
        }

        // Save to database
        let record = NoteSyncStateRecord(
            noteId: noteId,
            sdId: sdId,
            vectorClock: vectorClock,
            documentState: stateData,
            updatedAt: Int64(Date().timeIntervalSince1970 * 1000)
        )

        // Extract filesystem snapshot data on the actor queue (JSContext thread-affinity requirement).
        let sdURL = resolveSDURL(sdId: sdId)
        let capturedSnapshotFileData: (filename: String, data: Data)? =
            sdURL != nil ? extractSnapshotFileData(bridge: bridge, noteId: noteId) : nil
        let capturedRecord = record
        let capturedNoteId = noteId
        let capturedStateCount = stateData.count
        let capturedSdURL = sdURL
        Task { @MainActor in
            do {
                try DatabaseManager.shared.saveNoteSyncState(capturedRecord)
                print("[CRDTManager] Saved snapshot for note \(capturedNoteId), state size: \(capturedStateCount) bytes")
            } catch {
                print("[CRDTManager] Failed to save snapshot for \(capturedNoteId): \(error)")
            }
            if let (filename, data) = capturedSnapshotFileData, let sdURL = capturedSdURL {
                SnapshotManager.shared.writeSnapshotFile(
                    noteId: capturedNoteId, filename: filename, data: data, sdURL: sdURL
                )
            }
        }
    }

    /// Save a snapshot AND update note metadata in one operation while note is still open
    /// This avoids the expensive reload that syncChangedNotes would require
    /// - Parameter noteId: The note ID
    /// - Parameter sdId: The storage directory ID
    func saveSnapshotAndUpdateMetadata(noteId: String, sdId: String) {
        guard isInitialized, let bridge = bridge else { return }

        // Get current document state
        guard let stateResult = bridge.invokeMethod("getDocumentState", withArguments: [noteId]),
              let stateBase64 = stateResult.toString(),
              !stateBase64.isEmpty,
              stateBase64 != "undefined" else {
            print("[CRDTManager] saveSnapshotAndUpdateMetadata: note \(noteId) not open or no state")
            return
        }

        // Get current vector clock
        guard let clockResult = bridge.invokeMethod("getVectorClock", withArguments: [noteId]),
              let vectorClock = clockResult.toString() else {
            print("[CRDTManager] saveSnapshotAndUpdateMetadata: failed to get vector clock for \(noteId)")
            return
        }

        // Extract metadata while note is still open
        guard let metaResult = bridge.invokeMethod("extractNoteMetadata", withArguments: [noteId]),
              let dict = metaResult.toDictionary() as? [String: Any],
              let title = dict["title"] as? String,
              let preview = dict["preview"] as? String,
              let created = dict["created"] as? Double,
              let modified = dict["modified"] as? Double,
              let deleted = dict["deleted"] as? Bool,
              let pinned = dict["pinned"] as? Bool else {
            print("[CRDTManager] saveSnapshotAndUpdateMetadata: failed to extract metadata for \(noteId)")
            return
        }

        let folderId = dict["folderId"] as? String

        // Decode state to Data
        guard let stateData = Data(base64Encoded: stateBase64) else {
            print("[CRDTManager] saveSnapshotAndUpdateMetadata: failed to decode state for \(noteId)")
            return
        }

        // Save sync state (snapshot)
        let syncRecord = NoteSyncStateRecord(
            noteId: noteId,
            sdId: sdId,
            vectorClock: vectorClock,
            documentState: stateData,
            updatedAt: Int64(Date().timeIntervalSince1970 * 1000)
        )

        // Extract headings while the doc is still open
        let headingsJson = extractHeadingsJson(noteId: noteId)

        // Extract comments while the doc is still open and cache to DB
        syncCommentsToDatabase(noteId: noteId)

        // Build note metadata record
        let noteRecord = NoteRecord(
            id: noteId,
            title: title,
            sdId: sdId,
            folderId: folderId,
            created: Int64(created),
            modified: Int64(modified),
            deleted: deleted,
            pinned: pinned,
            contentPreview: preview,
            contentText: preview,
            headingsJson: headingsJson
        )

        // Write sync state and note metadata to DB on MainActor
        let capturedSyncRecord = syncRecord
        let capturedNoteRecord = noteRecord
        let capturedNoteId = noteId
        let capturedTitle = title
        Task { @MainActor in
            let db = DatabaseManager.shared
            do {
                try db.saveNoteSyncState(capturedSyncRecord)
            } catch {
                print("[CRDTManager] saveSnapshotAndUpdateMetadata: failed to save sync state for \(capturedNoteId): \(error)")
            }
            do {
                try db.upsertNote(capturedNoteRecord)
                print("[CRDTManager] Saved snapshot and metadata for note \(capturedNoteId): '\(capturedTitle)'")
                NotificationCenter.default.post(name: .notesDidChange, object: nil)
                // Schedule background embedding indexing for the saved note
                let contentForIndex = capturedNoteRecord.contentText
                Task.detached(priority: .background) {
                    try? await EmbeddingIndexer.shared.indexNote(
                        id: capturedNoteId,
                        sdId: capturedNoteRecord.sdId,
                        content: contentForIndex
                    )
                }
            } catch {
                print("[CRDTManager] saveSnapshotAndUpdateMetadata: failed to update note for \(capturedNoteId): \(error)")
            }
        }
    }

    /// Save a snapshot and update metadata for a task that is currently open in the JS bridge.
    /// Similar to saveSnapshotAndUpdateMetadata but uses extractTaskInfo and updates task records.
    /// - Parameters:
    ///   - taskId: The task ID (must be open in bridge)
    ///   - sdId: The storage directory ID
    func saveTaskSnapshotAndUpdateMetadata(taskId: String, sdId: String) {
        guard isInitialized, let bridge = bridge else { return }

        // Get current document state
        guard let stateResult = bridge.invokeMethod("getDocumentState", withArguments: [taskId]),
              let stateBase64 = stateResult.toString(),
              !stateBase64.isEmpty,
              stateBase64 != "undefined" else {
            print("[CRDTManager] saveTaskSnapshotAndUpdateMetadata: task \(taskId) not open or no state")
            return
        }

        // Get current vector clock
        guard let clockResult = bridge.invokeMethod("getVectorClock", withArguments: [taskId]),
              let vectorClock = clockResult.toString() else {
            print("[CRDTManager] saveTaskSnapshotAndUpdateMetadata: failed to get vector clock for \(taskId)")
            return
        }

        // Extract task metadata while task is still open
        guard let metaResult = bridge.invokeMethod("extractTaskInfo", withArguments: [taskId]),
              let dict = metaResult.toDictionary() as? [String: Any],
              let title = dict["title"] as? String else {
            print("[CRDTManager] saveTaskSnapshotAndUpdateMetadata: failed to extract metadata for \(taskId)")
            return
        }

        let preview = dict["preview"] as? String ?? ""
        let created = dict["created"] as? Double ?? Date().timeIntervalSince1970 * 1000
        let modified = dict["modified"] as? Double ?? Date().timeIntervalSince1970 * 1000
        let deleted = dict["deleted"] as? Bool ?? false
        let pinned = dict["pinned"] as? Bool ?? false
        let folderId = dict["folderId"] as? String

        // Decode state to Data
        guard let stateData = Data(base64Encoded: stateBase64) else {
            print("[CRDTManager] saveTaskSnapshotAndUpdateMetadata: failed to decode state for \(taskId)")
            return
        }

        // Save sync state (snapshot) — uses same note_sync_states table (tasks are notes)
        let syncRecord = NoteSyncStateRecord(
            noteId: taskId,
            sdId: sdId,
            vectorClock: vectorClock,
            documentState: stateData,
            updatedAt: Int64(Date().timeIntervalSince1970 * 1000)
        )

        // Extract comments while the doc is still open and cache to DB
        syncCommentsToDatabase(noteId: taskId)

        // Extract task relationships while the doc is open and cache to DB
        syncTaskRelationshipsToDatabase(taskId: taskId)

        // Update note record (tasks are notes — the note record stores content preview)
        let noteRecord = NoteRecord(
            id: taskId,
            title: title,
            sdId: sdId,
            folderId: folderId,
            created: Int64(created),
            modified: Int64(modified),
            deleted: deleted,
            pinned: pinned,
            contentPreview: preview,
            contentText: preview,
            headingsJson: nil  // Tasks don't use heading autocomplete
        )

        // Extract filesystem snapshot data on the actor queue (JSContext thread-affinity requirement).
        let taskSdURL = resolveSDURL(sdId: sdId)
        let capturedSnapshotFileData: (filename: String, data: Data)? =
            taskSdURL != nil ? extractSnapshotFileData(bridge: bridge, noteId: taskId) : nil
        // Write sync state and task metadata to DB on MainActor; also save filesystem snapshot
        let capturedSyncRecord = syncRecord
        let capturedNoteRecord = noteRecord
        let capturedTaskId = taskId
        let capturedTitle = title
        let capturedSdURL = taskSdURL
        Task { @MainActor in
            let db = DatabaseManager.shared
            do {
                try db.saveNoteSyncState(capturedSyncRecord)
            } catch {
                print("[CRDTManager] saveTaskSnapshotAndUpdateMetadata: failed to save sync state for \(capturedTaskId): \(error)")
            }
            do {
                try db.upsertNote(capturedNoteRecord)
                print("[CRDTManager] Saved snapshot and metadata for task \(capturedTaskId): '\(capturedTitle)'")
                NotificationCenter.default.post(name: .notesDidChange, object: nil)
            } catch {
                print("[CRDTManager] saveTaskSnapshotAndUpdateMetadata: failed to update note for \(capturedTaskId): \(error)")
            }
            if let (filename, data) = capturedSnapshotFileData, let sdURL = capturedSdURL {
                SnapshotManager.shared.writeSnapshotFile(
                    noteId: capturedTaskId, filename: filename, data: data, sdURL: sdURL, itemType: "task"
                )
            }
        }
    }

    /// Load a note and extract its metadata with optional snapshot saving.
    /// File I/O runs on a background thread; bridge calls run on main thread.
    /// - Parameters:
    ///   - noteId: The note ID
    ///   - sdURL: The storage directory URL
    ///   - sdId: The storage directory ID
    /// Result of loading note info, including vector clock for sequence verification
    struct NoteInfoResult: @unchecked Sendable {
        let noteInfo: NoteInfo
        /// Vector clock mapping instanceId → {sequence, offset, file}
        /// Used to verify that expected sequences from activity entries have been applied
        let vectorClock: [String: [String: Any]]
    }

    ///   - saveSnapshot: If true, saves a snapshot to the database before closing (skipped if note is open in editor)
    ///   - saveFilesystemSnapshot: If true, also saves a filesystem snapshot (default true). Set false during fullSync when snapshots already exist on disk.
    /// - Returns: NoteInfoResult with metadata and vector clock
    func loadNoteInfo(noteId: String, sdURL: URL, sdId: String, saveSnapshot: Bool, saveFilesystemSnapshot: Bool = true, keepOpen: Bool = false) async throws -> NoteInfoResult {
        return try await loadNoteInfo(noteId: noteId, sdURL: sdURL, sdId: sdId, saveSnapshot: saveSnapshot, saveFilesystemSnapshot: saveFilesystemSnapshot, keepOpen: keepOpen, pendingUpdates: [])
    }

    /// Load note info applying additional CRDT updates on top of disk state.
    /// `pendingUpdates` are Yjs update payloads applied after loading all cached/disk log files.
    func loadNoteInfo(noteId: String, sdURL: URL, sdId: String, saveSnapshot: Bool, saveFilesystemSnapshot: Bool = true, keepOpen: Bool = false, pendingUpdates: [Data]) async throws -> NoteInfoResult {
        NSLog("[CRDTManager] loadNoteInfo(%@): starting...", noteId)
        guard isInitialized, let bridge = bridge else {
            NSLog("[CRDTManager] loadNoteInfo(%@): bridge not initialized!", noteId)
            throw CRDTError.bridgeNotInitialized
        }

        // Use shared 3-tier cache loading (DB cache → FS snapshot → incremental logs)
        _ = try await loadNoteWithCaching(noteId: noteId, sdURL: sdURL, sdId: sdId)
        print("[CRDTManager] loadNoteInfo(\(noteId)): note loaded, extracting metadata...")

        // Apply any peer pending updates on top of disk state (e.g. from nearby sync before iCloud delivers files)
        for updateData in pendingUpdates {
            let base64 = updateData.base64EncodedString()
            bridge.invokeMethod("applyUpdate", withArguments: [noteId, base64])
            if let exception = jsContext?.exception {
                print("[CRDTManager] loadNoteInfo(\(noteId)): error applying pending update: \(exception)")
                jsContext?.exception = nil
            }
        }

        // Extract metadata using the bridge
        guard let result = bridge.invokeMethod("extractNoteMetadata", withArguments: [noteId]) else {
            print("[CRDTManager] loadNoteInfo(\(noteId)): extractNoteMetadata returned nil!")
            throw CRDTError.noteNotOpen(noteId)
        }

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            print("[CRDTManager] loadNoteInfo(\(noteId)): JS exception: \(message)")
            jsContext?.exception = nil
            bridge.invokeMethod("closeNote", withArguments: [noteId])
            throw CRDTError.javaScriptError(message)
        }

        // Debug: Print what we got from JS
        if let dict = result.toDictionary() {
            print("[CRDTManager] loadNoteInfo(\(noteId)): metadata dict keys: \(dict.keys)")
            print("[CRDTManager] loadNoteInfo(\(noteId)): title=\(dict["title"] ?? "nil"), preview=\(dict["preview"] ?? "nil")")
        } else {
            print("[CRDTManager] loadNoteInfo(\(noteId)): result.toDictionary() returned nil!")
        }

        guard let dict = result.toDictionary() as? [String: Any],
              let id = dict["id"] as? String,
              let title = dict["title"] as? String,
              let preview = dict["preview"] as? String,
              let created = dict["created"] as? Double,
              let modified = dict["modified"] as? Double,
              let deleted = dict["deleted"] as? Bool,
              let pinned = dict["pinned"] as? Bool else {
            bridge.invokeMethod("closeNote", withArguments: [noteId])
            print("[CRDTManager] loadNoteInfo(\(noteId)): Failed to extract required metadata fields")
            throw CRDTError.javaScriptError("Failed to extract note metadata")
        }

        let folderId = dict["folderId"] as? String
        print("[CRDTManager] loadNoteInfo(\(noteId)): metadata extracted, title='\(title)'")

        // Extract headings while the doc is open (no additional CRDT replay cost)
        let headingsJson = extractHeadingsJson(noteId: noteId)

        // Extract comments while the doc is open and cache to DB
        syncCommentsToDatabase(noteId: noteId)

        // Get vector clock BEFORE saving snapshot or closing the note
        var vectorClock: [String: [String: Any]] = [:]
        if let clockResult = bridge.invokeMethod("getVectorClock", withArguments: [noteId]),
           let clockString = clockResult.toString(),
           !clockString.isEmpty,
           clockString != "{}",
           let clockData = clockString.data(using: .utf8),
           let parsed = try? JSONSerialization.jsonObject(with: clockData) as? [String: [String: Any]] {
            vectorClock = parsed
        }

        // Save snapshot before closing if requested (and note is not open in editor)
        let isCurrentEditorNote = await MainActor.run { NoteEditorBridge.shared.currentNoteId == noteId }
        if saveSnapshot && !isCurrentEditorNote {
            print("[CRDTManager] loadNoteInfo(\(noteId)): saving snapshot...")
            saveSnapshotForNote(noteId: noteId, sdId: sdId, bridge: bridge, skipFilesystemSnapshot: !saveFilesystemSnapshot)
        }

        // Close the note to free memory (unless caller wants to keep it open)
        if !keepOpen {
            bridge.invokeMethod("closeNote", withArguments: [noteId])
        }
        print("[CRDTManager] loadNoteInfo(\(noteId)): complete (keepOpen=\(keepOpen))")

        let noteInfo = NoteInfo(
            id: id,
            title: title,
            preview: preview,
            folderId: folderId,
            createdAt: Date(timeIntervalSince1970: created / 1000),
            modifiedAt: Date(timeIntervalSince1970: modified / 1000),
            deleted: deleted,
            pinned: pinned,
            headingsJson: headingsJson
        )
        return NoteInfoResult(noteInfo: noteInfo, vectorClock: vectorClock)
    }

    /// Apply CRDT updates to a fresh empty doc and extract note metadata.
    /// Used when iCloud hasn't delivered the CRDT log files yet — no disk state, no snapshot.
    /// Does NOT clean up peer_pending_updates; those rows stay until the CRDT files arrive.
    func loadNoteInfoFromPendingUpdates(noteId: String, sdId: String, updates: [Data]) async throws -> NoteInfoResult {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        bridge.invokeMethod("createNote", withArguments: [noteId])

        for updateData in updates {
            let base64 = updateData.base64EncodedString()
            bridge.invokeMethod("applyUpdate", withArguments: [noteId, base64])
            if let exception = jsContext?.exception {
                print("[CRDTManager] loadNoteInfoFromPendingUpdates(\(noteId)): error applying update: \(exception)")
                jsContext?.exception = nil
            }
        }

        guard let result = bridge.invokeMethod("extractNoteMetadata", withArguments: [noteId]) else {
            bridge.invokeMethod("closeNote", withArguments: [noteId])
            throw CRDTError.noteNotOpen(noteId)
        }
        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            bridge.invokeMethod("closeNote", withArguments: [noteId])
            throw CRDTError.javaScriptError(message)
        }

        guard let dict = result.toDictionary() as? [String: Any],
              let id = dict["id"] as? String,
              let title = dict["title"] as? String,
              let preview = dict["preview"] as? String,
              let created = dict["created"] as? Double,
              let modified = dict["modified"] as? Double,
              let deleted = dict["deleted"] as? Bool,
              let pinned = dict["pinned"] as? Bool else {
            bridge.invokeMethod("closeNote", withArguments: [noteId])
            throw CRDTError.javaScriptError("Failed to extract note metadata from pending updates")
        }
        let folderId = dict["folderId"] as? String
        let headingsJson = extractHeadingsJson(noteId: noteId)

        var vectorClock: [String: [String: Any]] = [:]
        if let clockResult = bridge.invokeMethod("getVectorClock", withArguments: [noteId]),
           let clockString = clockResult.toString(),
           !clockString.isEmpty, clockString != "{}",
           let clockData = clockString.data(using: .utf8),
           let parsed = try? JSONSerialization.jsonObject(with: clockData) as? [String: [String: Any]] {
            vectorClock = parsed
        }
        bridge.invokeMethod("closeNote", withArguments: [noteId])

        let noteInfo = NoteInfo(
            id: id, title: title, preview: preview, folderId: folderId,
            createdAt: Date(timeIntervalSince1970: created / 1000),
            modifiedAt: Date(timeIntervalSince1970: modified / 1000),
            deleted: deleted, pinned: pinned, headingsJson: headingsJson
        )
        return NoteInfoResult(noteInfo: noteInfo, vectorClock: vectorClock)
    }

    /// Save a snapshot for a note that is currently open in the bridge
    /// - Parameters:
    ///   - noteId: The note ID
    ///   - sdId: The storage directory ID
    ///   - bridge: The JS bridge with the note open
    ///   - skipFilesystemSnapshot: If true, only save to DB (skip the slower filesystem write)
    internal func saveSnapshotForNote(noteId: String, sdId: String, bridge: JSValue, skipFilesystemSnapshot: Bool = false) {
        // Get current document state
        guard let stateResult = bridge.invokeMethod("getDocumentState", withArguments: [noteId]),
              let stateBase64 = stateResult.toString(),
              !stateBase64.isEmpty,
              stateBase64 != "undefined" else {
            print("[CRDTManager] saveSnapshotForNote: note \(noteId) not open or no state")
            return
        }

        // Get current vector clock
        guard let clockResult = bridge.invokeMethod("getVectorClock", withArguments: [noteId]),
              let vectorClock = clockResult.toString() else {
            print("[CRDTManager] saveSnapshotForNote: failed to get vector clock for \(noteId)")
            return
        }

        // Decode state to Data
        guard let stateData = Data(base64Encoded: stateBase64) else {
            print("[CRDTManager] saveSnapshotForNote: failed to decode state for \(noteId)")
            return
        }

        // Save to database
        let record = NoteSyncStateRecord(
            noteId: noteId,
            sdId: sdId,
            vectorClock: vectorClock,
            documentState: stateData,
            updatedAt: Int64(Date().timeIntervalSince1970 * 1000)
        )

        // Extract filesystem snapshot data on the actor queue (JSContext thread-affinity requirement).
        let capturedSnapshotFileData: (filename: String, data: Data)? = skipFilesystemSnapshot ? nil :
            extractSnapshotFileData(bridge: bridge, noteId: noteId)
        let capturedRecord = record
        let capturedNoteId = noteId
        let capturedStateCount = stateData.count
        let capturedSdURL = resolveSDURL(sdId: sdId)
        Task { @MainActor in
            do {
                try DatabaseManager.shared.saveNoteSyncState(capturedRecord)
                print("[CRDTManager] Saved snapshot for note \(capturedNoteId) during sync, state size: \(capturedStateCount) bytes")
            } catch {
                print("[CRDTManager] Failed to save snapshot for \(capturedNoteId) during sync: \(error)")
            }
            if let (filename, data) = capturedSnapshotFileData, let sdURL = capturedSdURL {
                SnapshotManager.shared.writeSnapshotFile(
                    noteId: capturedNoteId, filename: filename, data: data, sdURL: sdURL
                )
            }
        }
    }

    /// Toggle the pinned state of a note, using 3-tier caching for loading
    /// - Parameters:
    ///   - noteId: The note ID
    ///   - sdId: The storage directory ID
    /// - Throws: CRDTError if the operation fails
    func togglePinNote(noteId: String, sdId: String) async throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        // Get current pinned state from database
        let note: NoteRecord? = await MainActor.run { try? DatabaseManager.shared.fetchNote(id: noteId) }
        guard let note = note else {
            throw CRDTError.fileNotFound("Note \(noteId) not found in database")
        }

        let newPinned = !note.pinned
        let now = Int64(Date().timeIntervalSince1970 * 1000)

        // Get SD URL from the item's own SD, not the active directory
        guard let sdURL = resolveSDURL(sdId: sdId) else {
            throw CRDTError.fileNotFound("Storage directory not found: \(sdId)")
        }

        let notesDir = getNoteDirectory(noteId: noteId, sdURL: sdURL)
        guard FileManager.default.fileExists(atPath: notesDir.path) else {
            throw CRDTError.fileNotFound(notesDir.path)
        }

        let logsDir = notesDir.appendingPathComponent("logs")

        // Check if note is already open, otherwise load with caching
        let wasOpen = isNoteOpen(noteId: noteId)

        if !wasOpen {
            // Use shared 3-tier cache loading instead of manual log iteration
            _ = try await loadNoteWithCaching(noteId: noteId, sdURL: sdURL, sdId: sdId)
        }

        // Set the pinned state
        guard let result = bridge.invokeMethod("setPinned", withArguments: [noteId, newPinned]),
              let updateBase64 = result.toString(), !updateBase64.isEmpty else {
            if !wasOpen {
                bridge.invokeMethod("closeNote", withArguments: [noteId])
            }
            throw CRDTError.javaScriptError("Failed to set pinned state")
        }

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            if !wasOpen {
                bridge.invokeMethod("closeNote", withArguments: [noteId])
            }
            throw CRDTError.javaScriptError(message)
        }

        // Save the update to disk (append to existing log file if possible)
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
            if !wasOpen {
                bridge.invokeMethod("closeNote", withArguments: [noteId])
            }
            throw error
        }

        // Record activity
        let tpNoteId = noteId
        let tpSeqNum = sequenceNumber
        Task { @MainActor in
            ActivityLogger.shared.recordNoteActivity(noteId: tpNoteId, sequenceNumber: tpSeqNum)
        }

        // Save snapshot after modification (always, regardless of wasOpen)
        saveNoteSnapshot(noteId: noteId, sdId: sdId)

        // Close the note if we opened it
        if !wasOpen {
            bridge.invokeMethod("closeNote", withArguments: [noteId])
        }

        // Update database (preserve existing headings)
        let pinRecord = NoteRecord(
            id: note.id,
            title: note.title,
            sdId: note.sdId,
            folderId: note.folderId,
            created: note.created,
            modified: now,
            deleted: note.deleted,
            pinned: newPinned,
            contentPreview: note.contentPreview,
            contentText: note.contentText,
            headingsJson: note.headingsJson
        )
        try await MainActor.run { try DatabaseManager.shared.upsertNote(pinRecord) }

        NotificationCenter.default.post(name: .notesDidChange, object: nil)

        print("[CRDTManager] Toggled pin for note \(noteId): \(newPinned)")
    }
}
