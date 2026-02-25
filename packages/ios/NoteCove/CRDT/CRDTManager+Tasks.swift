import Foundation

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
        guard let sd = storageManager.getDirectory(id: sdId),
              let sdURL = sd.url else {
            let registeredIds = storageManager.registeredDirectories.map { $0.id }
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

                var data = try Data(contentsOf: file)
                if filename.hasSuffix(".crdtlog.zst") {
                    data = try ZstdCompression.decompress(data)
                }
                let base64 = data.base64EncodedString()

                bridge.invokeMethod("applyLogFile", withArguments: [taskId, base64])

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
        guard let sd = storageManager.getDirectory(id: sdId),
              let sdURL = sd.url else {
            let registeredIds = storageManager.registeredDirectories.map { $0.id }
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
        let dbManager = DatabaseManager.shared
        if dbManager.isInitialized,
           let cachedState = try? dbManager.fetchNoteSyncState(noteId: taskId, sdId: sdId) {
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
            if SnapshotManager.shared.loadNoteFromFilesystemSnapshot(noteId: taskId, sdURL: sdURL) {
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
        let preparedLogs: [[String: String]] = try await _Concurrency.Task.detached(priority: .userInitiated) {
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

                var data = try Data(contentsOf: file)
                if filename.hasSuffix(".crdtlog.zst") {
                    data = try ZstdCompression.decompress(data)
                }
                let base64 = data.base64EncodedString()
                result.append(["path": filename, "base64": base64])
            }

            return result
        }.value

        // Apply log files via bridge on main thread
        let jsCtx = jsContext
        let (newRecordsApplied, filesProcessed, stateBase64) = try await MainActor.run {
            var newRecords = 0
            let fileCount = preparedLogs.count

            if !preparedLogs.isEmpty {
                let result = bridge.invokeMethod("applyMultipleLogFiles", withArguments: [taskId, preparedLogs, true])
                newRecords = Int(result?.toInt32() ?? 0)

                if let exception = jsCtx?.exception {
                    print("[CRDTManager] Error in batch log application for task \(taskId): \(exception)")
                    jsCtx?.exception = nil
                }
            }

            guard let state = bridge.invokeMethod("getDocumentState", withArguments: [taskId])?.toString(),
                  !state.isEmpty,
                  state != "undefined" else {
                bridge.invokeMethod("closeNote", withArguments: [taskId])
                throw CRDTError.javaScriptError("Failed to get task editor state")
            }

            return (newRecords, fileCount, state)
        }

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
    struct TaskInfoResult {
        let taskInfo: TaskInfo
        /// Vector clock mapping instanceId → {sequence, offset, file}
        /// Used to verify that expected sequences from activity entries have been applied
        let vectorClock: [String: [String: Any]]
        /// Relationship IDs extracted from CRDT (blocker task IDs and discovered-from task IDs)
        let blockerIds: [String]
        let discoveredFromIds: [String]
    }

    /// Load a task and extract its metadata (including task-specific fields)
    /// Uses applyLogFileWithTracking to populate vector clocks for sequence verification.
    /// - Parameter taskId: The task ID
    /// - Returns: TaskInfoResult with metadata and vector clock
    func loadTaskInfo(taskId: String) throws -> TaskInfoResult {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            throw CRDTError.fileNotFound("No active storage directory")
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

                var data = try Data(contentsOf: file)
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
            return TaskInfoResult(taskInfo: taskInfo, vectorClock: vectorClock, blockerIds: blockerIds, discoveredFromIds: discoveredFromIds)
        } catch {
            throw CRDTError.javaScriptError("Failed to decode task metadata: \(error)")
        }
    }

    /// List all task IDs in the storage directory
    /// Scans the tasks directory: {SD}/tasks/{first}/{second}/{taskId}/
    /// - Returns: Array of task ID strings
    func listTaskIds() throws -> [String] {
        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            throw CRDTError.fileNotFound("No active storage directory")
        }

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
    func createNewTask(folderId: String? = nil, projectId: String? = nil) throws -> String {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let activeDir = storageManager.activeDirectory,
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
            // Set isTask metadata
            // TODO: Once the bridge supports setting task metadata, add that here
            // For now, this creates a basic note structure. The task metadata can be set
            // via updateTaskMetadata() after creation.

            // Get the initial state
            guard let stateResult = bridge.invokeMethod("getDocumentState", withArguments: [taskId]),
                  let stateBase64 = stateResult.toString() else {
                throw CRDTError.javaScriptError("Failed to get initial task state")
            }

            // Save the initial state as a log file
            let profileId = ProfileID.shared.id
            let instanceId = InstanceID.shared.id
            let timestamp = Int(Date().timeIntervalSince1970 * 1000)

            guard let filenameResult = bridge.invokeMethod("generateLogFilename", withArguments: [profileId, instanceId, timestamp]),
                  let filename = filenameResult.toString() else {
                throw CRDTError.javaScriptError("Failed to generate log filename")
            }

            guard let logDataResult = bridge.invokeMethod("createLogFileFromUpdate", withArguments: [stateBase64, timestamp, 1]),
                  let logDataBase64 = logDataResult.toString() else {
                throw CRDTError.javaScriptError("Failed to create log file")
            }

            guard let logData = Data(base64Encoded: logDataBase64) else {
                throw CRDTError.invalidBase64
            }

            let fileURL = logsDir.appendingPathComponent(filename)
            try logData.write(to: fileURL)

            // Record activity for sync (use 'task' item type)
            ActivityLogger.shared.recordActivity(itemType: .task, itemId: taskId, sequenceNumber: 1)

            // Close the task after creating
            bridge.invokeMethod("closeNote", withArguments: [taskId])
        } catch {
            bridge.invokeMethod("closeNote", withArguments: [taskId])
            throw error
        }

        print("[CRDTManager] Created new task: \(taskId)")
        return taskId
    }

    /// Save a CRDT update for a task to disk as a new log file
    /// - Parameters:
    ///   - taskId: The task ID
    ///   - updateBase64: The Yjs update as base64 string
    /// - Throws: CRDTError if save fails
    func saveTaskUpdate(taskId: String, updateBase64: String) throws {
        guard isInitialized, bridge != nil else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            throw CRDTError.fileNotFound("No active storage directory")
        }

        let logsDir = getTaskLogsDirectory(taskId: taskId, sdURL: sdURL)

        // Create logs directory if needed
        try FileManager.default.createDirectory(at: logsDir, withIntermediateDirectories: true)

        // Get profile ID (unique per installation), instance ID, and timestamp
        let profileId = ProfileID.shared.id
        let instanceId = InstanceID.shared.id
        let timestamp = Int(Date().timeIntervalSince1970 * 1000)

        // Get sequence number FIRST - this must match what we write to activity log
        let sequenceNumber = ActivityLogger.shared.getNextSequenceNumber(itemType: .task, itemId: taskId)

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
        ActivityLogger.shared.recordActivity(itemType: .task, itemId: taskId, sequenceNumber: sequenceNumber)
    }

    /// Save a snapshot of the task's current state to the database
    /// This enables fast loading next time via loadTaskStateForEditor
    /// - Parameter taskId: The task ID
    func saveTaskSnapshot(taskId: String) {
        // Tasks use the same snapshot infrastructure as notes
        saveNoteSnapshot(noteId: taskId)
    }

    /// Compute task slug components from task ID and project slug prefix
    /// - Parameters:
    ///   - taskId: The task's UUID
    ///   - projectSlugPrefix: The project's slug prefix (e.g., "TSK")
    /// - Returns: ComputedSlug struct or nil if computation fails
    func computeTaskSlug(taskId: String, projectSlugPrefix: String) -> ComputedSlug? {
        guard isInitialized, let bridge = bridge else {
            return nil
        }

        guard let result = bridge.invokeMethod("computeTaskSlug", withArguments: [taskId, projectSlugPrefix]),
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

    // MARK: - Task Write Operations

    /// Update a task's title
    /// - Parameters:
    ///   - taskId: The task ID
    ///   - title: The new title
    /// - Throws: CRDTError if update fails
    func updateTaskTitle(taskId: String, title: String) throws {
        NSLog("[CRDTManager+Tasks] updateTaskTitle called for task: \(taskId), title: '\(title)'")

        guard isInitialized, let bridge = bridge else {
            NSLog("[CRDTManager+Tasks] ERROR: Bridge not initialized")
            throw CRDTError.bridgeNotInitialized
        }

        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            NSLog("[CRDTManager+Tasks] ERROR: No active storage directory")
            throw CRDTError.fileNotFound("No active storage directory")
        }

        // Load task if not already open
        let wasOpen = isTaskOpen(taskId: taskId)
        NSLog("[CRDTManager+Tasks] Task was already open: \(wasOpen)")
        if !wasOpen {
            NSLog("[CRDTManager+Tasks] Loading task state...")
            _ = try loadTaskState(taskId: taskId, sdId: activeDir.id)
        }

        // Check for JavaScript exceptions BEFORE calling
        if let exception = jsContext?.exception {
            NSLog("[CRDTManager+Tasks] Pre-existing JavaScript exception: \(exception.toString() ?? "unknown")")
            jsContext?.exception = nil
        }

        // Call bridge method to update title
        NSLog("[CRDTManager+Tasks] Calling bridge.invokeMethod('updateTaskTitle', args: [\(taskId), '\(title)'])")
        let result = bridge.invokeMethod("updateTaskTitle", withArguments: [taskId, title])

        // Check for JavaScript exception immediately after call
        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown JavaScript error"
            NSLog("[CRDTManager+Tasks] JavaScript exception after updateTaskTitle: \(message)")
            jsContext?.exception = nil
            if !wasOpen { closeTask(taskId: taskId) }
            throw CRDTError.javaScriptError("JavaScript error in updateTaskTitle: \(message)")
        }

        guard let result = result else {
            NSLog("[CRDTManager+Tasks] ERROR: invokeMethod returned nil (no exception)")
            if !wasOpen { closeTask(taskId: taskId) }
            throw CRDTError.javaScriptError("Failed to update task title - invokeMethod returned nil")
        }

        NSLog("[CRDTManager+Tasks] Bridge returned result: \(result)")

        guard let dict = result.toDictionary() as? [String: Any] else {
            NSLog("[CRDTManager+Tasks] ERROR: Could not convert result to dictionary")
            if !wasOpen { closeTask(taskId: taskId) }
            throw CRDTError.javaScriptError("Failed to update task title - result not a dictionary")
        }

        NSLog("[CRDTManager+Tasks] Result dictionary: \(dict)")

        guard let updateBase64 = dict["updateBase64"] as? String else {
            NSLog("[CRDTManager+Tasks] ERROR: No updateBase64 in result dictionary")
            if !wasOpen { closeTask(taskId: taskId) }
            throw CRDTError.javaScriptError("Failed to update task title - no updateBase64")
        }

        NSLog("[CRDTManager+Tasks] Got updateBase64, length: \(updateBase64.count)")

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            if !wasOpen { closeTask(taskId: taskId) }
            throw CRDTError.javaScriptError(message)
        }

        // Save the update to disk
        try saveTaskUpdate(taskId: taskId, updateBase64: updateBase64)

        // Update database cache so UI updates immediately
        try DatabaseManager.shared.updateTaskTitle(id: taskId, title: title)

        // Close task if we opened it
        if !wasOpen {
            closeTask(taskId: taskId)
        }

        print("[CRDTManager] Updated task \(taskId) title to: \(title)")
    }

    /// Update a task's state (e.g., todo → doing → done)
    /// - Parameters:
    ///   - taskId: The task ID
    ///   - stateId: The new state ID
    /// - Throws: CRDTError if update fails
    func updateTaskState(taskId: String, stateId: String) throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            throw CRDTError.fileNotFound("No active storage directory")
        }

        // Load task if not already open
        let wasOpen = isTaskOpen(taskId: taskId)
        if !wasOpen {
            _ = try loadTaskState(taskId: taskId, sdId: activeDir.id)
        }

        // Call bridge method to update state
        guard let result = bridge.invokeMethod("updateTaskState", withArguments: [taskId, stateId]),
              let dict = result.toDictionary() as? [String: Any],
              let updateBase64 = dict["updateBase64"] as? String else {
            if !wasOpen { closeTask(taskId: taskId) }
            throw CRDTError.javaScriptError("Failed to update task state")
        }

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            if !wasOpen { closeTask(taskId: taskId) }
            throw CRDTError.javaScriptError(message)
        }

        // Save the update to disk
        try saveTaskUpdate(taskId: taskId, updateBase64: updateBase64)

        // Update database cache so UI updates immediately
        try DatabaseManager.shared.updateTaskState(id: taskId, stateId: stateId)

        // Close task if we opened it
        if !wasOpen {
            closeTask(taskId: taskId)
        }

        print("[CRDTManager] Updated task \(taskId) state to: \(stateId)")
    }

    /// Update a task's priority (1-5)
    /// - Parameters:
    ///   - taskId: The task ID
    ///   - priority: The new priority (1=highest, 5=lowest)
    /// - Throws: CRDTError if update fails
    func updateTaskPriority(taskId: String, priority: Int) throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            throw CRDTError.fileNotFound("No active storage directory")
        }

        // Load task if not already open
        let wasOpen = isTaskOpen(taskId: taskId)
        if !wasOpen {
            _ = try loadTaskState(taskId: taskId, sdId: activeDir.id)
        }

        // Call bridge method to update priority
        guard let result = bridge.invokeMethod("updateTaskPriority", withArguments: [taskId, priority]),
              let dict = result.toDictionary() as? [String: Any],
              let updateBase64 = dict["updateBase64"] as? String else {
            if !wasOpen { closeTask(taskId: taskId) }
            throw CRDTError.javaScriptError("Failed to update task priority")
        }

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            if !wasOpen { closeTask(taskId: taskId) }
            throw CRDTError.javaScriptError(message)
        }

        // Save the update to disk
        try saveTaskUpdate(taskId: taskId, updateBase64: updateBase64)

        // Update database cache so UI updates immediately
        try DatabaseManager.shared.updateTaskPriority(id: taskId, priority: priority)

        // Close task if we opened it
        if !wasOpen {
            closeTask(taskId: taskId)
        }

        print("[CRDTManager] Updated task \(taskId) priority to: \(priority)")
    }

    /// Update a task's type
    /// - Parameters:
    ///   - taskId: The task ID
    ///   - typeId: The new type ID (or nil to clear)
    /// - Throws: CRDTError if update fails
    func updateTaskType(taskId: String, typeId: String?) throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            throw CRDTError.fileNotFound("No active storage directory")
        }

        // Load task if not already open
        let wasOpen = isTaskOpen(taskId: taskId)
        if !wasOpen {
            _ = try loadTaskState(taskId: taskId, sdId: activeDir.id)
        }

        // Call bridge method to update type (use NSNull for nil)
        let typeIdArg: Any = typeId ?? NSNull()
        guard let result = bridge.invokeMethod("updateTaskType", withArguments: [taskId, typeIdArg]),
              let dict = result.toDictionary() as? [String: Any],
              let updateBase64 = dict["updateBase64"] as? String else {
            if !wasOpen { closeTask(taskId: taskId) }
            throw CRDTError.javaScriptError("Failed to update task type")
        }

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            if !wasOpen { closeTask(taskId: taskId) }
            throw CRDTError.javaScriptError(message)
        }

        // Save the update to disk
        try saveTaskUpdate(taskId: taskId, updateBase64: updateBase64)

        // Update database cache so UI updates immediately
        try DatabaseManager.shared.updateTaskType(id: taskId, typeId: typeId)

        // Close task if we opened it
        if !wasOpen {
            closeTask(taskId: taskId)
        }

        print("[CRDTManager] Updated task \(taskId) type to: \(typeId ?? "nil")")
    }

    /// Update a task's color
    /// - Parameters:
    ///   - taskId: The task ID
    ///   - color: The new color (or nil to clear)
    /// - Throws: CRDTError if update fails
    func updateTaskColor(taskId: String, color: String?) throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            throw CRDTError.fileNotFound("No active storage directory")
        }

        // Load task if not already open
        let wasOpen = isTaskOpen(taskId: taskId)
        if !wasOpen {
            _ = try loadTaskState(taskId: taskId, sdId: activeDir.id)
        }

        // Call bridge method to update color (use NSNull for nil)
        let colorArg: Any = color ?? NSNull()
        guard let result = bridge.invokeMethod("updateTaskColor", withArguments: [taskId, colorArg]),
              let dict = result.toDictionary() as? [String: Any],
              let updateBase64 = dict["updateBase64"] as? String else {
            if !wasOpen { closeTask(taskId: taskId) }
            throw CRDTError.javaScriptError("Failed to update task color")
        }

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            if !wasOpen { closeTask(taskId: taskId) }
            throw CRDTError.javaScriptError(message)
        }

        // Save the update to disk
        try saveTaskUpdate(taskId: taskId, updateBase64: updateBase64)

        // Update database cache so UI updates immediately
        try DatabaseManager.shared.updateTaskColor(id: taskId, color: color)

        // Close task if we opened it
        if !wasOpen {
            closeTask(taskId: taskId)
        }

        print("[CRDTManager] Updated task \(taskId) color to: \(color ?? "nil")")
    }

    /// Set a task's parent (for subtask hierarchy)
    /// - Parameters:
    ///   - taskId: The task ID
    ///   - parentTaskId: The parent task ID (or nil to clear)
    /// - Throws: CRDTError if update fails
    func setTaskParent(taskId: String, parentTaskId: String?) throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            throw CRDTError.fileNotFound("No active storage directory")
        }

        // Load task if not already open
        let wasOpen = isTaskOpen(taskId: taskId)
        if !wasOpen {
            _ = try loadTaskState(taskId: taskId, sdId: activeDir.id)
        }

        // Call bridge method to set parent (use NSNull for nil)
        let parentArg: Any = parentTaskId ?? NSNull()
        guard let result = bridge.invokeMethod("setTaskParent", withArguments: [taskId, parentArg]),
              let dict = result.toDictionary() as? [String: Any],
              let updateBase64 = dict["updateBase64"] as? String else {
            if !wasOpen { closeTask(taskId: taskId) }
            throw CRDTError.javaScriptError("Failed to set task parent")
        }

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            if !wasOpen { closeTask(taskId: taskId) }
            throw CRDTError.javaScriptError(message)
        }

        // Save the update to disk
        try saveTaskUpdate(taskId: taskId, updateBase64: updateBase64)

        // Update database cache so UI updates immediately
        try DatabaseManager.shared.updateTaskParent(id: taskId, parentTaskId: parentTaskId)

        // Close task if we opened it
        if !wasOpen {
            closeTask(taskId: taskId)
        }

        print("[CRDTManager] Set task \(taskId) parent to: \(parentTaskId ?? "nil")")
    }

    /// Add a blocking task relationship
    /// - Parameters:
    ///   - taskId: The task ID being blocked
    ///   - blockerTaskId: The task ID that blocks it
    /// - Throws: CRDTError if update fails
    func addBlockingTask(taskId: String, blockerTaskId: String) throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            throw CRDTError.fileNotFound("No active storage directory")
        }

        // Load task if not already open
        let wasOpen = isTaskOpen(taskId: taskId)
        if !wasOpen {
            _ = try loadTaskState(taskId: taskId, sdId: activeDir.id)
        }

        // Call bridge method to add blocker
        guard let result = bridge.invokeMethod("addBlockingTask", withArguments: [taskId, blockerTaskId]),
              let dict = result.toDictionary() as? [String: Any],
              let updateBase64 = dict["updateBase64"] as? String else {
            if !wasOpen { closeTask(taskId: taskId) }
            throw CRDTError.javaScriptError("Failed to add blocking task")
        }

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            if !wasOpen { closeTask(taskId: taskId) }
            throw CRDTError.javaScriptError(message)
        }

        // Save the update to disk
        try saveTaskUpdate(taskId: taskId, updateBase64: updateBase64)

        // Close task if we opened it
        if !wasOpen {
            closeTask(taskId: taskId)
        }

        print("[CRDTManager] Added blocker \(blockerTaskId) to task \(taskId)")
    }

    /// Remove a blocking task relationship
    /// - Parameters:
    ///   - taskId: The task ID
    ///   - blockerTaskId: The blocker task ID to remove
    /// - Throws: CRDTError if update fails
    func removeBlockingTask(taskId: String, blockerTaskId: String) throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            throw CRDTError.fileNotFound("No active storage directory")
        }

        // Load task if not already open
        let wasOpen = isTaskOpen(taskId: taskId)
        if !wasOpen {
            _ = try loadTaskState(taskId: taskId, sdId: activeDir.id)
        }

        // Call bridge method to remove blocker
        guard let result = bridge.invokeMethod("removeBlockingTask", withArguments: [taskId, blockerTaskId]),
              let dict = result.toDictionary() as? [String: Any],
              let updateBase64 = dict["updateBase64"] as? String else {
            if !wasOpen { closeTask(taskId: taskId) }
            throw CRDTError.javaScriptError("Failed to remove blocking task")
        }

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            if !wasOpen { closeTask(taskId: taskId) }
            throw CRDTError.javaScriptError(message)
        }

        // Save the update to disk
        try saveTaskUpdate(taskId: taskId, updateBase64: updateBase64)

        // Close task if we opened it
        if !wasOpen {
            closeTask(taskId: taskId)
        }

        print("[CRDTManager] Removed blocker \(blockerTaskId) from task \(taskId)")
    }

    /// Add a "discovered from" relationship
    /// - Parameters:
    ///   - taskId: The task ID that was discovered
    ///   - sourceTaskId: The source task ID it was discovered from
    /// - Throws: CRDTError if update fails
    func addDiscoveredFromTask(taskId: String, sourceTaskId: String) throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            throw CRDTError.fileNotFound("No active storage directory")
        }

        // Load task if not already open
        let wasOpen = isTaskOpen(taskId: taskId)
        if !wasOpen {
            _ = try loadTaskState(taskId: taskId, sdId: activeDir.id)
        }

        // Call bridge method to add discovered from
        guard let result = bridge.invokeMethod("addDiscoveredFromTask", withArguments: [taskId, sourceTaskId]),
              let dict = result.toDictionary() as? [String: Any],
              let updateBase64 = dict["updateBase64"] as? String else {
            if !wasOpen { closeTask(taskId: taskId) }
            throw CRDTError.javaScriptError("Failed to add discovered from task")
        }

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            if !wasOpen { closeTask(taskId: taskId) }
            throw CRDTError.javaScriptError(message)
        }

        // Save the update to disk
        try saveTaskUpdate(taskId: taskId, updateBase64: updateBase64)

        // Close task if we opened it
        if !wasOpen {
            closeTask(taskId: taskId)
        }

        print("[CRDTManager] Added discovered from \(sourceTaskId) to task \(taskId)")
    }

    /// Remove a "discovered from" relationship
    /// - Parameters:
    ///   - taskId: The task ID
    ///   - sourceTaskId: The source task ID to remove
    /// - Throws: CRDTError if update fails
    func removeDiscoveredFromTask(taskId: String, sourceTaskId: String) throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            throw CRDTError.fileNotFound("No active storage directory")
        }

        // Load task if not already open
        let wasOpen = isTaskOpen(taskId: taskId)
        if !wasOpen {
            _ = try loadTaskState(taskId: taskId, sdId: activeDir.id)
        }

        // Call bridge method to remove discovered from
        guard let result = bridge.invokeMethod("removeDiscoveredFromTask", withArguments: [taskId, sourceTaskId]),
              let dict = result.toDictionary() as? [String: Any],
              let updateBase64 = dict["updateBase64"] as? String else {
            if !wasOpen { closeTask(taskId: taskId) }
            throw CRDTError.javaScriptError("Failed to remove discovered from task")
        }

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            if !wasOpen { closeTask(taskId: taskId) }
            throw CRDTError.javaScriptError(message)
        }

        // Save the update to disk
        try saveTaskUpdate(taskId: taskId, updateBase64: updateBase64)

        // Close task if we opened it
        if !wasOpen {
            closeTask(taskId: taskId)
        }

        print("[CRDTManager] Removed discovered from \(sourceTaskId) from task \(taskId)")
    }

    /// Get relationship IDs for a task (blockers and discovered-from)
    /// - Parameter taskId: The task ID
    /// - Returns: Tuple of blocker IDs and discovered-from IDs
    /// - Throws: CRDTError if retrieval fails
    func getTaskRelationships(taskId: String) throws -> (blockerIds: [String], discoveredFromIds: [String]) {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let activeDir = storageManager.activeDirectory else {
            throw CRDTError.fileNotFound("No active storage directory")
        }

        // Load task if not already open
        let wasOpen = isTaskOpen(taskId: taskId)
        if !wasOpen {
            _ = try loadTaskState(taskId: taskId, sdId: activeDir.id)
        }

        // Call bridge method to get relationships
        guard let result = bridge.invokeMethod("getTaskRelationships", withArguments: [taskId]),
              let dict = result.toDictionary() as? [String: Any] else {
            if !wasOpen { closeTask(taskId: taskId) }
            throw CRDTError.javaScriptError("Failed to get task relationships")
        }

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            if !wasOpen { closeTask(taskId: taskId) }
            throw CRDTError.javaScriptError(message)
        }

        let blockerIds = dict["blockerIds"] as? [String] ?? []
        let discoveredFromIds = dict["discoveredFromIds"] as? [String] ?? []

        // Close task if we opened it
        if !wasOpen {
            closeTask(taskId: taskId)
        }

        return (blockerIds, discoveredFromIds)
    }

    // MARK: - Task Relationship DB Sync

    /// Extract task relationships from an open CRDT doc and write-through to DB.
    /// Called during sync/snapshot paths while the doc is already loaded.
    /// Internal: used during sync only, not from Views (see ADR/architecture/data-flow.md)
    func syncTaskRelationshipsToDatabase(taskId: String, dbManager: DatabaseManager) {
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

        do {
            try dbManager.syncTaskRelationships(taskId: taskId, blockerIds: blockerIds, discoveredFromIds: discoveredFromIds)
        } catch {
            print("[CRDTManager] syncTaskRelationshipsToDatabase: failed for \(taskId): \(error)")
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
    func updateTaskBoardPosition(taskId: String, boardId: String, columnId: String, position: Double) throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            throw CRDTError.fileNotFound("No active storage directory")
        }

        let wasOpen = isTaskOpen(taskId: taskId)
        if !wasOpen {
            _ = try loadTaskState(taskId: taskId, sdId: activeDir.id)
        }

        guard let result = bridge.invokeMethod("updateTaskBoardPosition", withArguments: [taskId, boardId, columnId, position]),
              let dict = result.toDictionary() as? [String: Any],
              let updateBase64 = dict["updateBase64"] as? String else {
            if !wasOpen { closeTask(taskId: taskId) }
            throw CRDTError.javaScriptError("Failed to update task board position")
        }

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            if !wasOpen { closeTask(taskId: taskId) }
            throw CRDTError.javaScriptError(message)
        }

        try saveTaskUpdate(taskId: taskId, updateBase64: updateBase64)

        // Update database cache
        let positionRecord = TaskBoardPositionRecord(
            taskId: taskId,
            boardId: boardId,
            projectId: "",
            columnId: columnId,
            position: position
        )
        try DatabaseManager.shared.saveTaskBoardPosition(positionRecord)

        if !wasOpen {
            closeTask(taskId: taskId)
        }

        print("[CRDTManager] Updated task \(taskId) board position: board=\(boardId) col=\(columnId) pos=\(position)")
    }

    /// Remove a task's position from a specific board
    /// - Parameters:
    ///   - taskId: The task ID
    ///   - boardId: The board ID to remove position from
    /// - Throws: CRDTError if update fails
    func removeTaskBoardPosition(taskId: String, boardId: String) throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            throw CRDTError.fileNotFound("No active storage directory")
        }

        let wasOpen = isTaskOpen(taskId: taskId)
        if !wasOpen {
            _ = try loadTaskState(taskId: taskId, sdId: activeDir.id)
        }

        guard let result = bridge.invokeMethod("removeTaskBoardPosition", withArguments: [taskId, boardId]),
              let dict = result.toDictionary() as? [String: Any],
              let updateBase64 = dict["updateBase64"] as? String else {
            if !wasOpen { closeTask(taskId: taskId) }
            throw CRDTError.javaScriptError("Failed to remove task board position")
        }

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            if !wasOpen { closeTask(taskId: taskId) }
            throw CRDTError.javaScriptError(message)
        }

        try saveTaskUpdate(taskId: taskId, updateBase64: updateBase64)

        // Update database cache
        try DatabaseManager.shared.removeTaskBoardPosition(taskId: taskId, boardId: boardId)

        if !wasOpen {
            closeTask(taskId: taskId)
        }

        print("[CRDTManager] Removed task \(taskId) board position from board \(boardId)")
    }

    /// Extract all board positions for a task
    /// - Parameters:
    ///   - taskId: The task ID
    /// - Returns: Dictionary mapping boardId to TaskBoardPosition
    /// - Throws: CRDTError if extraction fails
    func extractTaskBoardPositions(taskId: String) throws -> [String: TaskBoardPosition] {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            throw CRDTError.fileNotFound("No active storage directory")
        }

        let wasOpen = isTaskOpen(taskId: taskId)
        if !wasOpen {
            _ = try loadTaskState(taskId: taskId, sdId: activeDir.id)
        }

        guard let result = bridge.invokeMethod("extractTaskBoardPositions", withArguments: [taskId]),
              let dict = result.toDictionary() as? [String: Any] else {
            if !wasOpen { closeTask(taskId: taskId) }
            throw CRDTError.javaScriptError("Failed to extract task board positions")
        }

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            if !wasOpen { closeTask(taskId: taskId) }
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

        if !wasOpen {
            closeTask(taskId: taskId)
        }

        return positions
    }

    /// Move a task to a different project, updating all project-related metadata atomically.
    /// - Parameters:
    ///   - taskId: The task ID
    ///   - projectId: The target project ID
    ///   - stateId: The target state ID (mapped or overridden by caller)
    ///   - typeId: The target type ID (or nil)
    ///   - folderId: The target folder ID (or nil for no folder)
    func moveTaskToProject(taskId: String, projectId: String, stateId: String, typeId: String?, folderId: String?) throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            throw CRDTError.fileNotFound("No active storage directory")
        }

        // Load task if not already open
        let wasOpen = isTaskOpen(taskId: taskId)
        if !wasOpen {
            _ = try loadTaskState(taskId: taskId, sdId: activeDir.id)
        }

        let typeIdArg: Any = typeId ?? NSNull()
        let folderIdArg: Any = folderId ?? NSNull()
        guard let result = bridge.invokeMethod("moveTaskToProject",
              withArguments: [taskId, projectId, stateId, typeIdArg, folderIdArg]),
              let dict = result.toDictionary() as? [String: Any],
              let updateBase64 = dict["updateBase64"] as? String else {
            if !wasOpen { closeTask(taskId: taskId) }
            throw CRDTError.javaScriptError("Failed to move task to project")
        }

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            if !wasOpen { closeTask(taskId: taskId) }
            throw CRDTError.javaScriptError(message)
        }

        // Save the update to disk
        try saveTaskUpdate(taskId: taskId, updateBase64: updateBase64)

        // Update database cache so UI updates immediately
        try DatabaseManager.shared.moveTaskToProject(
            id: taskId,
            projectId: projectId,
            stateId: stateId,
            typeId: typeId,
            folderId: folderId
        )

        // Close task if we opened it
        if !wasOpen {
            closeTask(taskId: taskId)
        }

        print("[CRDTManager] Moved task \(taskId) to project \(projectId)")
    }
}

/// Computed task slug components (matches desktop formatTaskSlug output)
struct ComputedSlug {
    let short: String  // e.g., "TSK-abc"
    let full: String   // e.g., "TSK-abc:defghijk..."
}
