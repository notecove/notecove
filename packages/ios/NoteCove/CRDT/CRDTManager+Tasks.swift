import Foundation
import JavaScriptCore

/**
 * Task Support for CRDTManager
 *
 * Tasks in NoteCove are notes with isTask=true metadata.
 * They share the same CRDT structure as notes but are stored separately
 * in sharded directories: {SD}/tasks/{a}/{b}/{taskId}/logs/
 *
 * This extension provides convenience methods for working with tasks.
 */

/// Task-specific metadata extracted from a note CRDT (defined in Task.swift)

extension CRDTManager {

    // MARK: - Task Path Helpers

    /// Get the sharded directory path for a task
    /// Tasks are stored in their own directory: {SD}/tasks/{a}/{b}/{taskId}/
    /// - Parameters:
    ///   - taskId: The task ID
    ///   - sdURL: The storage directory URL
    /// - Returns: The sharded directory path for the task
    func getShardedTaskDirectory(taskId: String, sdURL: URL) -> URL {
        // Tasks use sharding (first two characters)
        guard taskId.count >= 2 else {
            // Fallback for IDs shorter than 2 chars (shouldn't happen with Base32 IDs)
            return sdURL.appendingPathComponent("tasks").appendingPathComponent(taskId)
        }

        let shard1 = String(taskId.prefix(1)).lowercased()
        let shard2 = String(taskId.dropFirst().prefix(1)).lowercased()

        return sdURL
            .appendingPathComponent("tasks")
            .appendingPathComponent(shard1)
            .appendingPathComponent(shard2)
            .appendingPathComponent(taskId)
    }

    /// Get the logs directory for a task
    /// - Parameters:
    ///   - taskId: The task ID
    ///   - sdURL: The storage directory URL
    /// - Returns: The logs directory path
    func getTaskLogsDirectory(taskId: String, sdURL: URL) -> URL {
        return getShardedTaskDirectory(taskId: taskId, sdURL: sdURL)
            .appendingPathComponent("logs")
    }

    // MARK: - Task Loading

    /// Load a task's CRDT state from storage directory
    /// Tasks are stored as notes with isTask=true metadata
    /// - Parameters:
    ///   - taskId: The task ID
    ///   - sdId: The storage directory ID where the task is located
    /// - Returns: Base64-encoded CRDT state
    /// - Throws: CRDTError if loading fails
    func loadTaskState(taskId: String, sdId: String) throws -> String {
        // Tasks are stored in tasks/ directory, not notes/ directory
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        // Look up the SD by ID
        guard let sd = storageManager.getConcurrentDirectory(id: sdId),
              let sdURL = sd.url else {
            let registeredIds = storageManager.concurrentRegisteredDirectories.map { $0.id }
            NSLog("[CRDTManager] loadTaskState ERROR: SD not found. Looking for: '%@', Registered: %@",
                  sdId, registeredIds.joined(separator: ", "))
            throw CRDTError.fileNotFound("Storage directory not found: \(sdId)")
        }

        // Use task directory path (tasks/ not notes/)
        let taskDir = getShardedTaskDirectory(taskId: taskId, sdURL: sdURL)

        guard FileManager.default.fileExists(atPath: taskDir.path) else {
            throw CRDTError.fileNotFound(taskDir.path)
        }

        // Look for log files in the logs subdirectory
        let logsDir = taskDir.appendingPathComponent("logs")

        // Check if files need downloading from iCloud before accessing them
        if FileManager.default.fileExists(atPath: logsDir.path) {
            let pendingCount = iCloudFileHelper.pendingDownloadCount(in: logsDir)
            if pendingCount > 0 {
                // Start downloads and throw error to retry later
                iCloudFileHelper.startDownloadingDirectory(logsDir)
                throw CRDTError.filesDownloading(count: pendingCount)
            }
        }

        // Create the task in JS
        bridge.invokeMethod("createNote", withArguments: [taskId])

        // Look for log files in the logs subdirectory
        if FileManager.default.fileExists(atPath: logsDir.path) {
            let files = try FileManager.default.contentsOfDirectory(
                at: logsDir,
                includingPropertiesForKeys: [.contentModificationDateKey, .ubiquitousItemDownloadingStatusKey]
            )

            // Sort by filename to apply in order (timestamp in filename)
            let sortedFiles = files.sorted { $0.lastPathComponent < $1.lastPathComponent }

            for file in sortedFiles {
                let filename = file.lastPathComponent
                // Only process .crdtlog and .crdtlog.zst files
                guard filename.hasSuffix(".crdtlog") || filename.hasSuffix(".crdtlog.zst") else {
                    continue
                }

                // Double-check file is downloaded (shouldn't block now)
                guard iCloudFileHelper.isAvailableLocally(file) else {
                    print("[CRDTManager] Skipping not-downloaded file: \(filename)")
                    continue
                }

                var data = try SDFileGateway.shared.readFile(file)
                if filename.hasSuffix(".crdtlog.zst") {
                    data = try ZstdCompression.decompress(data)
                }
                let base64 = data.base64EncodedString()

                // Use tracking variant so vector clocks are populated for sequence verification.
                // For .zst files, use the uncompressed name for filename matching.
                let trackingFilename = filename.hasSuffix(".crdtlog.zst")
                    ? String(filename.dropLast(4))  // Remove ".zst" suffix
                    : filename
                bridge.invokeMethod("applyLogFileWithTracking", withArguments: [taskId, base64, trackingFilename])

                if let exception = jsContext?.exception {
                    print("[CRDTManager] Error applying log file \(filename): \(exception)")
                    jsContext?.exception = nil
                }
            }
        }

        // Get the combined state
        guard let state = bridge.invokeMethod("getDocumentState", withArguments: [taskId]),
              let stateString = state.toString() else {
            bridge.invokeMethod("closeNote", withArguments: [taskId])
            throw CRDTError.noteNotOpen(taskId)
        }

        return stateString
    }

    /// Load a task's CRDT state for the TipTap editor
    /// Note: This keeps the task open for editing. Call closeTask() when done.
    /// - Parameters:
    ///   - taskId: The task ID
    ///   - sdId: The storage directory ID where the task is located
    /// - Returns: Base64-encoded Yjs state
    func loadTaskStateForEditor(taskId: String, sdId: String) async throws -> String {
        // Tasks are stored in tasks/ directory, not notes/ directory
        // Need to use getShardedTaskDirectory instead of getNoteDirectory
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        // Look up the SD by ID
        guard let sd = storageManager.getConcurrentDirectory(id: sdId),
              let sdURL = sd.url else {
            let registeredIds = storageManager.concurrentRegisteredDirectories.map { $0.id }
            NSLog("[CRDTManager] ERROR: SD not found. Looking for: '%@', Registered: %@",
                  sdId, registeredIds.joined(separator: ", "))
            throw CRDTError.fileNotFound("Storage directory not found: \(sdId)")
        }

        // Use task directory path (tasks/ not notes/)
        let taskDir = getShardedTaskDirectory(taskId: taskId, sdURL: sdURL)

        guard FileManager.default.fileExists(atPath: taskDir.path) else {
            throw CRDTError.fileNotFound(taskDir.path)
        }

        // Try to load from DB cache first
        var cachedVectorClock: String?
        let cachedState: NoteSyncStateRecord? = {
            let db = DatabaseManager.sharedForCRDT!
            guard db.isInitializedForCRUD else { return nil }
            return try? db.fetchNoteSyncState(noteId: taskId, sdId: sdId)
        }()
        if let cachedState = cachedState {
            let success = bridge.invokeMethod(
                "loadNoteFromCache",
                withArguments: [taskId, cachedState.documentState.base64EncodedString(), cachedState.vectorClock]
            )

            if let successValue = success?.toBool(), successValue {
                cachedVectorClock = cachedState.vectorClock
                print("[CRDTManager] Loaded task \(taskId) from DB cache")
            }
        }

        // If no DB cache, try filesystem snapshot
        if cachedVectorClock == nil {
            let loadedFromSnapshot = await MainActor.run { SnapshotManager.shared.loadNoteFromFilesystemSnapshot(noteId: taskId, sdURL: sdURL) }
            if loadedFromSnapshot {
                if let vectorClockResult = bridge.invokeMethod("getVectorClock", withArguments: [taskId]),
                   let vcString = vectorClockResult.toString(),
                   !vcString.isEmpty,
                   vcString != "{}" {
                    cachedVectorClock = vcString
                    print("[CRDTManager] Loaded task \(taskId) from filesystem snapshot")
                }
            }
        }

        // If still no cache, create a fresh task
        if cachedVectorClock == nil {
            bridge.invokeMethod("createNote", withArguments: [taskId])
            print("[CRDTManager] No cache for task \(taskId), loading from scratch")
        }

        // Read log files on a background thread
        let logsDir = taskDir.appendingPathComponent("logs")
        let preparedLogs: [[String: String]] = try await Task.detached(priority: .userInitiated) {
            // Inline prepareLogFilesForBridge since it's private
            guard FileManager.default.fileExists(atPath: logsDir.path) else {
                return [[String: String]]()
            }

            let files = try FileManager.default.contentsOfDirectory(
                at: logsDir,
                includingPropertiesForKeys: nil
            )

            let sortedFiles = files.sorted { $0.lastPathComponent < $1.lastPathComponent }
            var result: [[String: String]] = []

            for file in sortedFiles {
                let filename = file.lastPathComponent
                guard filename.hasSuffix(".crdtlog") || filename.hasSuffix(".crdtlog.zst") else { continue }

                var data = try SDFileGateway.shared.readFile(file)
                if filename.hasSuffix(".crdtlog.zst") {
                    data = try ZstdCompression.decompress(data)
                }
                let base64 = data.base64EncodedString()
                result.append(["path": filename, "base64": base64])
            }

            return result
        }.value

        // Apply log files via bridge on CRDT queue.
        // Actor isolation (CRDTExecutor) ensures we're already on the dedicated serial queue.
        var newRecords = 0
        let fileCount = preparedLogs.count

        if !preparedLogs.isEmpty {
            let result = bridge.invokeMethod("applyMultipleLogFiles", withArguments: [taskId, preparedLogs, true])
            newRecords = Int(result?.toInt32() ?? 0)

            if let exception = jsContext?.exception {
                print("[CRDTManager] Error in batch log application for task \(taskId): \(exception)")
                jsContext?.exception = nil
            }
        }

        guard let state = bridge.invokeMethod("getDocumentState", withArguments: [taskId])?.toString(),
              !state.isEmpty,
              state != "undefined" else {
            bridge.invokeMethod("closeNote", withArguments: [taskId])
            throw CRDTError.javaScriptError("Failed to get task editor state")
        }

        let newRecordsApplied = newRecords
        let filesProcessed = fileCount
        let stateBase64 = state

        print("[CRDTManager] Loaded task \(taskId): \(newRecordsApplied) new records from \(filesProcessed) log files")

        return stateBase64
    }

    /// Close a task and free its memory
    func closeTask(taskId: String) {
        // Tasks use the same CRDT infrastructure as notes
        closeNote(noteId: taskId)
    }

    /// Check if a task is currently open
    /// - Parameter taskId: The task ID
    /// - Returns: true if the task is open, false otherwise
    func isTaskOpen(taskId: String) -> Bool {
        return isNoteOpen(noteId: taskId)
    }

    // MARK: - Task Metadata

    /// Result of loading task info, including vector clock for sequence verification
    struct TaskInfoResult: @unchecked Sendable {
        let taskInfo: TaskInfo
        /// Vector clock mapping instanceId → {sequence, offset, file}
        /// Used to verify that expected sequences from activity entries have been applied
        let vectorClock: [String: [String: Any]]
        /// Relationship IDs extracted from CRDT (blocker task IDs and discovered-from task IDs)
        let blockerIds: [String]
        let discoveredFromIds: [String]
        /// Plain text content extracted from the task note body (may be empty)
        let contentText: String
    }

    /// Load a task and extract its metadata (including task-specific fields)
    /// Uses applyLogFileWithTracking to populate vector clocks for sequence verification.
    /// - Parameter taskId: The task ID
    /// - Returns: TaskInfoResult with metadata and vector clock
    func loadTaskInfo(taskId: String) throws -> TaskInfoResult {
        guard let activeDir = storageManager.concurrentActiveDirectory,
              let sdURL = activeDir.url else {
            throw CRDTError.fileNotFound("No active storage directory")
        }
        return try loadTaskInfo(taskId: taskId, sdURL: sdURL)
    }

    /// Load task info from an explicit SD URL (for multi-SD sync).
    func loadTaskInfo(taskId: String, sdURL: URL) throws -> TaskInfoResult {
        return try loadTaskInfo(taskId: taskId, sdURL: sdURL, pendingUpdates: [])
    }

    /// Load task info applying additional CRDT updates on top of disk state.
    /// `pendingUpdates` are Yjs update payloads applied after loading all disk log files.
    func loadTaskInfo(taskId: String, sdURL: URL, pendingUpdates: [Data]) throws -> TaskInfoResult {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        let taskDir = getShardedTaskDirectory(taskId: taskId, sdURL: sdURL)

        guard FileManager.default.fileExists(atPath: taskDir.path) else {
            throw CRDTError.fileNotFound(taskDir.path)
        }

        // Create the task in JS
        bridge.invokeMethod("createNote", withArguments: [taskId])

        // Look for log files in the logs subdirectory
        let logsDir = taskDir.appendingPathComponent("logs")
        if FileManager.default.fileExists(atPath: logsDir.path) {
            let files = try FileManager.default.contentsOfDirectory(
                at: logsDir,
                includingPropertiesForKeys: nil
            )

            // Sort by filename to apply in order
            let sortedFiles = files.sorted { $0.lastPathComponent < $1.lastPathComponent }

            for file in sortedFiles {
                let filename = file.lastPathComponent
                guard filename.hasSuffix(".crdtlog") || filename.hasSuffix(".crdtlog.zst") else {
                    continue
                }

                var data = try SDFileGateway.shared.readFile(file)
                if filename.hasSuffix(".crdtlog.zst") {
                    data = try ZstdCompression.decompress(data)
                }
                let base64 = data.base64EncodedString()

                // Use tracking variant so vector clocks are populated for sequence verification
                // For .zst files, use the uncompressed name for filename matching
                let trackingFilename = filename.hasSuffix(".crdtlog.zst")
                    ? String(filename.dropLast(4))  // Remove ".zst" suffix
                    : filename
                bridge.invokeMethod("applyLogFileWithTracking", withArguments: [taskId, base64, trackingFilename])

                if let exception = jsContext?.exception {
                    print("[CRDTManager] Error applying log file \(filename): \(exception)")
                    jsContext?.exception = nil
                }
            }
        }

        // Apply any peer pending updates on top of disk state (e.g. from nearby sync before iCloud delivers files)
        for updateData in pendingUpdates {
            let base64 = updateData.base64EncodedString()
            bridge.invokeMethod("applyUpdate", withArguments: [taskId, base64])
            if let exception = jsContext?.exception {
                print("[CRDTManager] Error applying pending update for task \(taskId): \(exception)")
                jsContext?.exception = nil
            }
        }

        // Extract task info using the bridge method
        NSLog("[CRDTManager+Tasks] Calling extractTaskInfo for task: \(taskId)")

        // Check for any pending JS exception from earlier operations
        if let preException = jsContext?.exception {
            NSLog("[CRDTManager+Tasks] Pre-existing JS exception: \(preException.toString() ?? "unknown")")
            jsContext?.exception = nil
        }

        guard let result = bridge.invokeMethod("extractTaskInfo", withArguments: [taskId]) else {
            NSLog("[CRDTManager+Tasks] ERROR: extractTaskInfo returned nil")
            if let exception = jsContext?.exception {
                let message = exception.objectForKeyedSubscript("message")?.toString() ?? exception.toString() ?? "unknown"
                NSLog("[CRDTManager+Tasks] JavaScript exception message: \(message)")
                jsContext?.exception = nil
            }
            bridge.invokeMethod("closeNote", withArguments: [taskId])
            throw CRDTError.noteNotOpen(taskId)
        }

        if let exception = jsContext?.exception {
            let message = exception.objectForKeyedSubscript("message")?.toString() ?? exception.toString() ?? "Unknown error"
            NSLog("[CRDTManager+Tasks] Post-call JS exception: \(message)")
            jsContext?.exception = nil
            bridge.invokeMethod("closeNote", withArguments: [taskId])
            throw CRDTError.javaScriptError(message)
        }

        // Get vector clock BEFORE closing the note
        var vectorClock: [String: [String: Any]] = [:]
        if let clockResult = bridge.invokeMethod("getVectorClock", withArguments: [taskId]),
           let clockString = clockResult.toString(),
           !clockString.isEmpty,
           clockString != "{}",
           let clockData = clockString.data(using: .utf8),
           let parsed = try? JSONSerialization.jsonObject(with: clockData) as? [String: [String: Any]] {
            vectorClock = parsed
        }

        // Extract relationship IDs BEFORE closing the note
        var blockerIds: [String] = []
        var discoveredFromIds: [String] = []
        if let relResult = bridge.invokeMethod("getTaskRelationships", withArguments: [taskId]),
           let relDict = relResult.toDictionary() as? [String: Any] {
            blockerIds = relDict["blockerIds"] as? [String] ?? []
            discoveredFromIds = relDict["discoveredFromIds"] as? [String] ?? []
        }

        // Parse the JSON result
        guard let dict = result.toDictionary() as? [String: Any] else {
            bridge.invokeMethod("closeNote", withArguments: [taskId])
            throw CRDTError.javaScriptError("Failed to parse task metadata")
        }

        // Close the task to free memory
        bridge.invokeMethod("closeNote", withArguments: [taskId])

        // Convert to TaskInfo using JSONDecoder
        do {
            let jsonData = try JSONSerialization.data(withJSONObject: dict)
            let decoder = JSONDecoder()
            let taskInfo = try decoder.decode(TaskInfo.self, from: jsonData)
            // Use the preview as content text — it contains the full visible body text
            return TaskInfoResult(taskInfo: taskInfo, vectorClock: vectorClock, blockerIds: blockerIds, discoveredFromIds: discoveredFromIds, contentText: taskInfo.preview)
        } catch {
            throw CRDTError.javaScriptError("Failed to decode task metadata: \(error)")
        }
    }

    /// Apply CRDT updates to a fresh empty doc and extract task metadata.
    /// Used when iCloud hasn't delivered the CRDT log files yet — no disk state.
    /// Does NOT clean up peer_pending_updates; those rows stay until the CRDT files arrive.
    func loadTaskInfoFromPendingUpdates(taskId: String, updates: [Data]) throws -> TaskInfoResult {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        bridge.invokeMethod("createNote", withArguments: [taskId])

        for updateData in updates {
            let base64 = updateData.base64EncodedString()
            bridge.invokeMethod("applyUpdate", withArguments: [taskId, base64])
            if let exception = jsContext?.exception {
                print("[CRDTManager] loadTaskInfoFromPendingUpdates(\(taskId)): error applying update: \(exception)")
                jsContext?.exception = nil
            }
        }

        guard let result = bridge.invokeMethod("extractTaskInfo", withArguments: [taskId]) else {
            if let exception = jsContext?.exception {
                let message = exception.objectForKeyedSubscript("message")?.toString() ?? exception.toString() ?? "unknown"
                jsContext?.exception = nil
                bridge.invokeMethod("closeNote", withArguments: [taskId])
                throw CRDTError.javaScriptError(message)
            }
            bridge.invokeMethod("closeNote", withArguments: [taskId])
            throw CRDTError.noteNotOpen(taskId)
        }
        if let exception = jsContext?.exception {
            let message = exception.objectForKeyedSubscript("message")?.toString() ?? exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            bridge.invokeMethod("closeNote", withArguments: [taskId])
            throw CRDTError.javaScriptError(message)
        }

        var vectorClock: [String: [String: Any]] = [:]
        if let clockResult = bridge.invokeMethod("getVectorClock", withArguments: [taskId]),
           let clockString = clockResult.toString(),
           !clockString.isEmpty, clockString != "{}",
           let clockData = clockString.data(using: .utf8),
           let parsed = try? JSONSerialization.jsonObject(with: clockData) as? [String: [String: Any]] {
            vectorClock = parsed
        }

        var blockerIds: [String] = []
        var discoveredFromIds: [String] = []
        if let relResult = bridge.invokeMethod("getTaskRelationships", withArguments: [taskId]),
           let relDict = relResult.toDictionary() as? [String: Any] {
            blockerIds = relDict["blockerIds"] as? [String] ?? []
            discoveredFromIds = relDict["discoveredFromIds"] as? [String] ?? []
        }

        guard let dict = result.toDictionary() as? [String: Any] else {
            bridge.invokeMethod("closeNote", withArguments: [taskId])
            throw CRDTError.javaScriptError("Failed to parse task metadata from pending updates")
        }
        bridge.invokeMethod("closeNote", withArguments: [taskId])

        let jsonData = try JSONSerialization.data(withJSONObject: dict)
        let taskInfo = try JSONDecoder().decode(TaskInfo.self, from: jsonData)
        return TaskInfoResult(taskInfo: taskInfo, vectorClock: vectorClock, blockerIds: blockerIds, discoveredFromIds: discoveredFromIds, contentText: taskInfo.preview)
    }

    /// List all task IDs in the storage directory
    /// Scans the tasks directory: {SD}/tasks/{first}/{second}/{taskId}/
    /// - Returns: Array of task ID strings
    func listTaskIds() throws -> [String] {
        guard let activeDir = storageManager.concurrentActiveDirectory,
              let sdURL = activeDir.url else {
            throw CRDTError.fileNotFound("No active storage directory")
        }
        return try listTaskIds(sdURL: sdURL)
    }

    /// List all task IDs from an explicit SD URL (for multi-SD sync).
    func listTaskIds(sdURL: URL) throws -> [String] {
        let tasksDir = sdURL.appendingPathComponent("tasks")

        // Check if tasks directory exists
        guard FileManager.default.fileExists(atPath: tasksDir.path) else {
            // No tasks directory - return empty array
            return []
        }

        var taskIds: [String] = []

        // Scan first level (a, b, c, ...)
        let firstLevelDirs = try FileManager.default.contentsOfDirectory(
            at: tasksDir,
            includingPropertiesForKeys: [.isDirectoryKey]
        )

        for firstLevelURL in firstLevelDirs {
            guard let values = try? firstLevelURL.resourceValues(forKeys: [.isDirectoryKey]),
                  values.isDirectory == true,
                  firstLevelURL.lastPathComponent.count == 1 else {
                continue
            }

            // Scan second level (a, b, c, ...)
            let secondLevelDirs = try FileManager.default.contentsOfDirectory(
                at: firstLevelURL,
                includingPropertiesForKeys: [.isDirectoryKey]
            )

            for secondLevelURL in secondLevelDirs {
                guard let values = try? secondLevelURL.resourceValues(forKeys: [.isDirectoryKey]),
                      values.isDirectory == true,
                      secondLevelURL.lastPathComponent.count == 1 else {
                    continue
                }

                // Scan task directories
                let taskDirs = try FileManager.default.contentsOfDirectory(
                    at: secondLevelURL,
                    includingPropertiesForKeys: [.isDirectoryKey]
                )

                for taskURL in taskDirs {
                    guard let values = try? taskURL.resourceValues(forKeys: [.isDirectoryKey]),
                          values.isDirectory == true else {
                        continue
                    }
                    taskIds.append(taskURL.lastPathComponent)
                }
            }
        }

        return taskIds
    }

    // MARK: - Task Creation

    /// Create a new empty task
    /// - Parameters:
    ///   - folderId: Optional folder ID to place the task in
    ///   - projectId: Optional project ID to associate the task with
    /// - Returns: The new task ID
    func createNewTask(folderId: String? = nil, projectId: String? = nil) async throws -> String {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let activeDir = storageManager.concurrentActiveDirectory,
              let sdURL = activeDir.url else {
            throw CRDTError.fileNotFound("No active storage directory")
        }

        // Generate a new task ID
        guard let idResult = bridge.invokeMethod("generateNoteId", withArguments: []),
              let taskId = idResult.toString(), !taskId.isEmpty else {
            throw CRDTError.javaScriptError("Failed to generate task ID")
        }

        // Create the task folder structure (all subdirectories upfront to avoid
        // iCloud sync conflicts when two machines create the same directory independently)
        let taskDir = getShardedTaskDirectory(taskId: taskId, sdURL: sdURL)
        let logsDir = taskDir.appendingPathComponent("logs")
        try FileManager.default.createDirectory(at: logsDir, withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: taskDir.appendingPathComponent("snapshots"), withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: taskDir.appendingPathComponent("attachments"), withIntermediateDirectories: true)

        // Create an empty note document in JS
        bridge.invokeMethod("createNote", withArguments: [taskId])

        // Ensure we close the note even if an error occurs during creation
        do {
            // Initialize task metadata (isTask=true, projectId, folderId, etc.)
            let now = Int(Date().timeIntervalSince1970 * 1000)
            let taskMeta: [String: Any] = [
                "id": taskId,
                "sdId": activeDir.id,
                "projectId": projectId ?? "",
                "folderId": folderId as Any,
                "created": now,
                "modified": now,
            ]
            guard let initResult = bridge.invokeMethod("initializeTask", withArguments: [taskId, taskMeta]),
                  let initDict = initResult.toDictionary() as? [String: Any],
                  let stateBase64 = initDict["updateBase64"] as? String else {
                throw CRDTError.javaScriptError("Failed to initialize task metadata")
            }

            // Save the initial state as a log file
            let profileId = ProfileID.sharedForCRDT!.id
            let instanceId = InstanceID.sharedForCRDT!.id
            let timestamp = now

            // Reserve the sequence number via the same getNextSequenceNumber path used by
            // saveTaskUpdate, so the in-memory counter is incremented before writing the log
            // file. Hardcoding 1 here would leave sequenceNumbers at 0 for this task, causing
            // the next saveTaskUpdate call (e.g. updateTaskTitle) to also get seq=1.
            let creationSeq = await MainActor.run {
                ActivityLogger.shared.getNextSequenceNumber(itemType: .task, itemId: taskId)
            }

            guard let filenameResult = bridge.invokeMethod("generateLogFilename", withArguments: [profileId, instanceId, timestamp]),
                  let filename = filenameResult.toString() else {
                throw CRDTError.javaScriptError("Failed to generate log filename")
            }

            guard let logDataResult = bridge.invokeMethod("createLogFileFromUpdate", withArguments: [stateBase64, timestamp, creationSeq]),
                  let logDataBase64 = logDataResult.toString() else {
                throw CRDTError.javaScriptError("Failed to create log file")
            }

            guard let logData = Data(base64Encoded: logDataBase64) else {
                throw CRDTError.invalidBase64
            }

            let fileURL = logsDir.appendingPathComponent(filename)
            try SDFileGateway.shared.writeFile(fileURL, logData)

            // Record activity for sync (use 'task' item type)
            let stuTaskId = taskId
            let stuCreationSeq = creationSeq
            Task { @MainActor in
                ActivityLogger.shared.recordActivity(itemType: .task, itemId: stuTaskId, sequenceNumber: stuCreationSeq)
            }

            // Close the task after creating
            bridge.invokeMethod("closeNote", withArguments: [taskId])
        } catch {
            bridge.invokeMethod("closeNote", withArguments: [taskId])
            throw error
        }

        // Sync the new task to the database immediately, matching the createNewNote() pattern.
        // Without this, updateTaskTitle/updateTaskState DB cache updates silently no-op because
        // the row doesn't exist yet. If syncTask() in CreateTaskView fails or the app crashes
        // before it runs, the task would be invisible on other devices.
        do {
            let taskInfoResult = try loadTaskInfo(taskId: taskId, sdURL: sdURL)
            let task = NCTask(from: taskInfoResult.taskInfo, sdId: activeDir.id)
            let t = task
            let contentText = taskInfoResult.contentText
            try DatabaseManager.sharedForCRDT!.saveTask(t, contentText: contentText)
            print("[CRDTManager] Created new task and synced to database: \(taskId)")
        } catch {
            print("[CRDTManager] Warning: Created task \(taskId) but failed to sync to database: \(error)")
            // Don't throw — the task was created on disk successfully
        }

        print("[CRDTManager] Created new task: \(taskId)")
        return taskId
    }

    /// Save a CRDT update for a task to disk as a new log file
    /// - Parameters:
    ///   - taskId: The task ID
    ///   - updateBase64: The Yjs update as base64 string
    ///   - sdId: The storage directory ID where this task lives
    /// - Throws: CRDTError if save fails
    func saveTaskUpdate(taskId: String, updateBase64: String, sdId: String) async throws {
        guard isInitialized, bridge != nil else {
            throw CRDTError.bridgeNotInitialized
        }

        // Guard: JS bridge functions return "ERROR:..." strings on failure instead of throwing.
        // Catch early here so the error context includes the task ID.
        if updateBase64.hasPrefix("ERROR:") {
            throw CRDTError.javaScriptError(String(updateBase64.dropFirst("ERROR:".count)))
        }

        guard let sdURL = resolveSDURL(sdId: sdId) else {
            throw CRDTError.fileNotFound("Storage directory not found: \(sdId)")
        }

        let logsDir = getTaskLogsDirectory(taskId: taskId, sdURL: sdURL)

        // Create logs directory if needed
        try FileManager.default.createDirectory(at: logsDir, withIntermediateDirectories: true)

        // Get profile ID (unique per installation), instance ID, and timestamp
        let profileId = ProfileID.sharedForCRDT!.id
        let instanceId = InstanceID.sharedForCRDT!.id
        let timestamp = Int(Date().timeIntervalSince1970 * 1000)

        // Get sequence number FIRST - this must match what we write to activity log
        let sequenceNumber = await MainActor.run { ActivityLogger.shared.getNextSequenceNumber(itemType: .task, itemId: taskId) }

        // Try to find an existing appendable log file for this profile+instance
        if let appendableFile = try findAppendableLogFile(in: logsDir, profileId: profileId, instanceId: instanceId) {
            // Append to the existing file
            try appendToLogFile(
                at: appendableFile,
                updateBase64: updateBase64,
                timestamp: timestamp,
                sequence: sequenceNumber
            )
            print("[CRDTManager] Appended task update to \(appendableFile.lastPathComponent), seq=\(sequenceNumber)")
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
            print("[CRDTManager] Created new task log file, seq=\(sequenceNumber)")
        }

        // Record activity for sync - sequence MUST match what we wrote to CRDT log
        let stuTaskId = taskId
        let stuSeqNum = sequenceNumber
        Task { @MainActor in
            ActivityLogger.shared.recordActivity(itemType: .task, itemId: stuTaskId, sequenceNumber: stuSeqNum)
        }
    }

    /// Save a snapshot of the task's current state to the database
    /// This enables fast loading next time via loadTaskStateForEditor
    /// - Parameter taskId: The task ID
    func saveTaskSnapshot(taskId: String, sdId: String) {
        // Tasks use the same snapshot infrastructure as notes
        saveNoteSnapshot(noteId: taskId, sdId: sdId)
    }

    /// Compute task slug components from task ID and project slug prefix
    /// - Parameters:
    ///   - taskId: The task's UUID
    ///   - projectSlugPrefix: The project's slug prefix (e.g., "TSK")
    /// - Returns: ComputedSlug struct or nil if computation fails
    /// Compute the slug for a task, using all sibling task IDs to determine the correct
    /// minimum unique prefix length N (same algorithm as the desktop).
    ///
    /// - Parameters:
    ///   - taskId: The task being slugged
    ///   - projectSlugPrefix: The project's slug prefix (e.g. "TODO")
    ///   - allProjectTaskIds: All task IDs in the project (including taskId itself).
    ///                        Pass an empty array to fall back to N=3.
    func computeTaskSlug(taskId: String, projectSlugPrefix: String, allProjectTaskIds: [String] = []) -> ComputedSlug? {
        guard isInitialized, let bridge = bridge else {
            return nil
        }

        guard let result = bridge.invokeMethod("computeTaskSlug", withArguments: [taskId, projectSlugPrefix, allProjectTaskIds]),
              let dict = result.toDictionary() as? [String: Any] else {
            return nil
        }

        if let exception = jsContext?.exception {
            print("[CRDTManager] Error computing task slug: \(exception)")
            jsContext?.exception = nil
            return nil
        }

        guard let short = dict["short"] as? String,
              let full = dict["full"] as? String else {
            return nil
        }

        return ComputedSlug(short: short, full: full)
    }

    // MARK: - Task Update Helpers

    /// Performs a CRDT task update: load task → invoke bridge → save update → cache update → close task.
    /// Eliminates boilerplate shared by all write operations.
    private func performTaskUpdate(
        taskId: String,
        sdId: String,
        bridgeMethod: String,
        arguments: [Any],
        cacheUpdate: () throws -> Void = {}
    ) async throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        let wasOpen = isTaskOpen(taskId: taskId)
        if !wasOpen {
            _ = try loadTaskState(taskId: taskId, sdId: sdId)
        }

        defer {
            if !wasOpen { closeTask(taskId: taskId) }
        }

        guard let result = bridge.invokeMethod(bridgeMethod, withArguments: arguments),
              let dict = result.toDictionary() as? [String: Any],
              let updateBase64 = dict["updateBase64"] as? String else {
            throw CRDTError.javaScriptError("Failed to \(bridgeMethod)")
        }

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            throw CRDTError.javaScriptError(message)
        }

        try await saveTaskUpdate(taskId: taskId, updateBase64: updateBase64, sdId: sdId)
        try cacheUpdate()
    }

    /// Executes a read operation on a task CRDT, handling the load/close lifecycle.
    private func withOpenTask<T>(taskId: String, sdId: String, operation: (_ bridge: JSValue) throws -> T) throws -> T {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        let wasOpen = isTaskOpen(taskId: taskId)
        if !wasOpen {
            _ = try loadTaskState(taskId: taskId, sdId: sdId)
        }

        defer {
            if !wasOpen { closeTask(taskId: taskId) }
        }

        return try operation(bridge)
    }

    // MARK: - Task Write Operations

    /// Update a task's title
    /// - Parameters:
    ///   - taskId: The task ID
    ///   - title: The new title
    /// - Throws: CRDTError if update fails
    func updateTaskTitle(taskId: String, sdId: String, title: String) async throws {
        try await performTaskUpdate(taskId: taskId, sdId: sdId, bridgeMethod: "updateTaskTitle", arguments: [taskId, title]) {
            try DatabaseManager.sharedForCRDT!.updateTaskTitle(id: taskId, title: title)
        }
        print("[CRDTManager] Updated task \(taskId) title to: \(title)")
    }

    /// Set the task description (body content) as plain text.
    /// No-op when description is empty. The SQL content preview is updated by the
    /// caller's subsequent syncTask() call — no separate cacheUpdate needed here.
    func updateTaskDescription(taskId: String, sdId: String, description: String) async throws {
        guard !description.isEmpty else { return }
        try await performTaskUpdate(
            taskId: taskId, sdId: sdId,
            bridgeMethod: "replaceNoteContentWithText",
            arguments: [taskId, description]
        )
        print("[CRDTManager] Updated task \(taskId) description (\(description.count) chars)")
    }

    /// Update a task's state (e.g., todo → doing → done)
    /// - Parameters:
    ///   - taskId: The task ID
    ///   - stateId: The new state ID
    /// - Throws: CRDTError if update fails
    func updateTaskState(taskId: String, sdId: String, stateId: String) async throws {
        try await performTaskUpdate(taskId: taskId, sdId: sdId, bridgeMethod: "updateTaskState", arguments: [taskId, stateId]) {
            try DatabaseManager.sharedForCRDT!.updateTaskState(id: taskId, stateId: stateId)
        }
        print("[CRDTManager] Updated task \(taskId) state to: \(stateId)")
    }

    /// Update a task's priority (1-5)
    /// - Parameters:
    ///   - taskId: The task ID
    ///   - priority: The new priority (1=highest, 5=lowest)
    /// - Throws: CRDTError if update fails
    func updateTaskPriority(taskId: String, sdId: String, priority: Int) async throws {
        try await performTaskUpdate(taskId: taskId, sdId: sdId, bridgeMethod: "updateTaskPriority", arguments: [taskId, priority]) {
            try DatabaseManager.sharedForCRDT!.updateTaskPriority(id: taskId, priority: priority)
        }
        print("[CRDTManager] Updated task \(taskId) priority to: \(priority)")
    }

    /// Update a task's type
    /// - Parameters:
    ///   - taskId: The task ID
    ///   - typeId: The new type ID (or nil to clear)
    /// - Throws: CRDTError if update fails
    func updateTaskType(taskId: String, sdId: String, typeId: String?) async throws {
        let typeIdArg: Any = typeId ?? NSNull()
        try await performTaskUpdate(taskId: taskId, sdId: sdId, bridgeMethod: "updateTaskType", arguments: [taskId, typeIdArg]) {
            try DatabaseManager.sharedForCRDT!.updateTaskType(id: taskId, typeId: typeId)
        }
        print("[CRDTManager] Updated task \(taskId) type to: \(typeId ?? "nil")")
    }

    /// Update a task's types (multi-type support)
    /// - Parameters:
    ///   - taskId: The task ID
    ///   - typeIds: Array of type IDs (empty = no type)
    /// - Throws: CRDTError if update fails
    func updateTaskTypes(taskId: String, sdId: String, typeIds: [String]) async throws {
        try await performTaskUpdate(taskId: taskId, sdId: sdId, bridgeMethod: "updateTaskTypes", arguments: [taskId, typeIds]) {
            try DatabaseManager.sharedForCRDT!.updateTaskTypes(id: taskId, typeIds: typeIds)
        }
        print("[CRDTManager] Updated task \(taskId) types to: \(typeIds)")
    }

    /// Set a task's parent (for subtask hierarchy)
    /// - Parameters:
    ///   - taskId: The task ID
    ///   - parentTaskId: The parent task ID (or nil to clear)
    /// - Throws: CRDTError if update fails
    func setTaskParent(taskId: String, sdId: String, parentTaskId: String?) async throws {
        let parentArg: Any = parentTaskId ?? NSNull()
        try await performTaskUpdate(taskId: taskId, sdId: sdId, bridgeMethod: "setTaskParent", arguments: [taskId, parentArg]) {
            try DatabaseManager.sharedForCRDT!.updateTaskParent(id: taskId, parentTaskId: parentTaskId)
        }
        print("[CRDTManager] Set task \(taskId) parent to: \(parentTaskId ?? "nil")")
    }

    /// Add a blocking task relationship
    /// - Parameters:
    ///   - taskId: The task ID being blocked
    ///   - blockerTaskId: The task ID that blocks it
    /// - Throws: CRDTError if update fails
    func addBlockingTask(taskId: String, sdId: String, blockerTaskId: String) async throws {
        try await performTaskUpdate(taskId: taskId, sdId: sdId, bridgeMethod: "addBlockingTask", arguments: [taskId, blockerTaskId])
        print("[CRDTManager] Added blocker \(blockerTaskId) to task \(taskId)")
    }

    /// Remove a blocking task relationship
    /// - Parameters:
    ///   - taskId: The task ID
    ///   - blockerTaskId: The blocker task ID to remove
    /// - Throws: CRDTError if update fails
    func removeBlockingTask(taskId: String, sdId: String, blockerTaskId: String) async throws {
        try await performTaskUpdate(taskId: taskId, sdId: sdId, bridgeMethod: "removeBlockingTask", arguments: [taskId, blockerTaskId])
        print("[CRDTManager] Removed blocker \(blockerTaskId) from task \(taskId)")
    }

    /// Add a "discovered from" relationship
    /// - Parameters:
    ///   - taskId: The task ID that was discovered
    ///   - sourceTaskId: The source task ID it was discovered from
    /// - Throws: CRDTError if update fails
    func addDiscoveredFromTask(taskId: String, sdId: String, sourceTaskId: String) async throws {
        try await performTaskUpdate(taskId: taskId, sdId: sdId, bridgeMethod: "addDiscoveredFromTask", arguments: [taskId, sourceTaskId])
        print("[CRDTManager] Added discovered from \(sourceTaskId) to task \(taskId)")
    }

    /// Remove a "discovered from" relationship
    /// - Parameters:
    ///   - taskId: The task ID
    ///   - sourceTaskId: The source task ID to remove
    /// - Throws: CRDTError if update fails
    func removeDiscoveredFromTask(taskId: String, sdId: String, sourceTaskId: String) async throws {
        try await performTaskUpdate(taskId: taskId, sdId: sdId, bridgeMethod: "removeDiscoveredFromTask", arguments: [taskId, sourceTaskId])
        print("[CRDTManager] Removed discovered from \(sourceTaskId) from task \(taskId)")
    }

    /// Get relationship IDs for a task (blockers and discovered-from)
    /// - Parameter taskId: The task ID
    /// - Returns: Tuple of blocker IDs and discovered-from IDs
    /// - Throws: CRDTError if retrieval fails
    func getTaskRelationships(taskId: String, sdId: String) throws -> (blockerIds: [String], discoveredFromIds: [String]) {
        try withOpenTask(taskId: taskId, sdId: sdId) { bridge in
            guard let result = bridge.invokeMethod("getTaskRelationships", withArguments: [taskId]),
                  let dict = result.toDictionary() as? [String: Any] else {
                throw CRDTError.javaScriptError("Failed to get task relationships")
            }

            if let exception = jsContext?.exception {
                let message = exception.toString() ?? "Unknown error"
                jsContext?.exception = nil
                throw CRDTError.javaScriptError(message)
            }

            let blockerIds = dict["blockerIds"] as? [String] ?? []
            let discoveredFromIds = dict["discoveredFromIds"] as? [String] ?? []
            return (blockerIds, discoveredFromIds)
        }
    }

    // MARK: - Task Relationship DB Sync

    /// Extract task relationships from an open CRDT doc and write-through to DB.
    /// Called during sync/snapshot paths while the doc is already loaded.
    /// Internal: used during sync only, not from Views (see ADR/architecture/data-flow.md)
    func syncTaskRelationshipsToDatabase(taskId: String) {
        guard isInitialized, let bridge = bridge else { return }

        // Get relationships from already-open doc (no load needed)
        guard let result = bridge.invokeMethod("getTaskRelationships", withArguments: [taskId]),
              let dict = result.toDictionary() as? [String: Any] else {
            return
        }

        if let exception = jsContext?.exception {
            jsContext?.exception = nil
            print("[CRDTManager] syncTaskRelationshipsToDatabase: JS exception: \(exception)")
            return
        }

        let blockerIds = dict["blockerIds"] as? [String] ?? []
        let discoveredFromIds = dict["discoveredFromIds"] as? [String] ?? []

        let capturedTaskId = taskId
        let capturedBlockerIds = blockerIds
        let capturedDiscoveredFromIds = discoveredFromIds
        Task {
            do {
                try DatabaseManager.sharedForCRDT!.syncTaskRelationships(taskId: capturedTaskId, blockerIds: capturedBlockerIds, discoveredFromIds: capturedDiscoveredFromIds)
            } catch {
                print("[CRDTManager] syncTaskRelationshipsToDatabase: failed for \(capturedTaskId): \(error)")
            }
        }
    }

    // MARK: - Board Position Operations

    /// Update a task's position on a specific board
    /// - Parameters:
    ///   - taskId: The task ID
    ///   - boardId: The board ID
    ///   - columnId: The column to place the task in
    ///   - position: Fractional position within the column
    /// - Throws: CRDTError if update fails
    func updateTaskBoardPosition(taskId: String, sdId: String, boardId: String, columnId: String, position: Double) async throws {
        try await performTaskUpdate(
            taskId: taskId,
            sdId: sdId,
            bridgeMethod: "updateTaskBoardPosition",
            arguments: [taskId, boardId, columnId, position]
        ) {
            let positionRecord = TaskBoardPositionRecord(
                taskId: taskId,
                boardId: boardId,
                projectId: "",
                columnId: columnId,
                position: position
            )
            try DatabaseManager.sharedForCRDT!.saveTaskBoardPosition(positionRecord)
        }
        print("[CRDTManager] Updated task \(taskId) board position: board=\(boardId) col=\(columnId) pos=\(position)")
    }

    /// Remove a task's position from a specific board
    /// - Parameters:
    ///   - taskId: The task ID
    ///   - boardId: The board ID to remove position from
    /// - Throws: CRDTError if update fails
    func removeTaskBoardPosition(taskId: String, sdId: String, boardId: String) async throws {
        try await performTaskUpdate(taskId: taskId, sdId: sdId, bridgeMethod: "removeTaskBoardPosition", arguments: [taskId, boardId]) {
            try DatabaseManager.sharedForCRDT!.removeTaskBoardPosition(taskId: taskId, boardId: boardId)
        }
        print("[CRDTManager] Removed task \(taskId) board position from board \(boardId)")
    }

    /// Extract all board positions for a task
    /// - Parameters:
    ///   - taskId: The task ID
    /// - Returns: Dictionary mapping boardId to TaskBoardPosition
    /// - Throws: CRDTError if extraction fails
    func extractTaskBoardPositions(taskId: String, sdId: String) throws -> [String: TaskBoardPosition] {
        try withOpenTask(taskId: taskId, sdId: sdId) { bridge in
            guard let result = bridge.invokeMethod("extractTaskBoardPositions", withArguments: [taskId]),
                  let dict = result.toDictionary() as? [String: Any] else {
                throw CRDTError.javaScriptError("Failed to extract task board positions")
            }

            if let exception = jsContext?.exception {
                let message = exception.toString() ?? "Unknown error"
                jsContext?.exception = nil
                throw CRDTError.javaScriptError(message)
            }

            var positions: [String: TaskBoardPosition] = [:]
            for (boardId, value) in dict {
                if let posDict = value as? [String: Any],
                   let columnId = posDict["columnId"] as? String,
                   let position = posDict["position"] as? Double {
                    positions[boardId] = TaskBoardPosition(columnId: columnId, position: position)
                }
            }
            return positions
        }
    }

    /// Move a task to a different project, updating all project-related metadata atomically.
    /// - Parameters:
    ///   - taskId: The task ID
    ///   - projectId: The target project ID
    ///   - stateId: The target state ID (mapped or overridden by caller)
    ///   - typeId: The target type ID (or nil)
    ///   - folderId: The target folder ID (or nil for no folder)
    func moveTaskToProject(taskId: String, sdId: String, projectId: String, stateId: String, typeId: String?, folderId: String?) async throws {
        let typeIdArg: Any = typeId ?? NSNull()
        let folderIdArg: Any = folderId ?? NSNull()
        try await performTaskUpdate(
            taskId: taskId,
            sdId: sdId,
            bridgeMethod: "moveTaskToProject",
            arguments: [taskId, projectId, stateId, typeIdArg, folderIdArg]
        ) {
            try DatabaseManager.sharedForCRDT!.moveTaskToProject(
                id: taskId,
                projectId: projectId,
                stateId: stateId,
                typeId: typeId,
                folderId: folderId
            )
        }
        print("[CRDTManager] Moved task \(taskId) to project \(projectId)")
    }
}

/// Computed task slug components (matches desktop formatTaskSlug output)
struct ComputedSlug {
    let short: String  // e.g., "TSK-abc"
    let full: String   // e.g., "TSK-abc:defghijk..."
}
