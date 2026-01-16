import Foundation

/**
 * Task Support for CRDTManager
 *
 * Tasks in NoteCove are notes with isTask=true metadata.
 * They share the same CRDT structure and storage infrastructure as notes,
 * stored in sharded directories: {SD}/notes/{a}/{b}/{taskId}/logs/
 *
 * This extension provides convenience methods for working with tasks.
 */

/// Task-specific metadata extracted from a note CRDT
struct TaskInfo: Identifiable {
    let id: String
    let title: String
    let preview: String
    let folderId: String?
    let createdAt: Date
    let modifiedAt: Date
    let deleted: Bool
    let pinned: Bool

    // Task-specific fields
    let projectId: String?
    let stateId: String?
    let priority: String?
    let typeId: String?
    let color: String?
    let parentTaskId: String?
    let boardPositions: String? // JSON string of board positions
}

extension CRDTManager {

    // MARK: - Task Path Helpers

    /// Get the sharded directory path for a task
    /// Tasks are stored in the same location as notes: {SD}/notes/{a}/{b}/{taskId}/
    /// - Parameters:
    ///   - taskId: The task ID
    ///   - sdURL: The storage directory URL
    /// - Returns: The sharded directory path for the task
    func getShardedTaskDirectory(taskId: String, sdURL: URL) -> URL {
        // Tasks use the same sharding as notes (first two characters)
        guard taskId.count >= 2 else {
            // Fallback for IDs shorter than 2 chars (shouldn't happen with Base32 IDs)
            return sdURL.appendingPathComponent("notes").appendingPathComponent(taskId)
        }

        let shard1 = String(taskId.prefix(1))
        let shard2 = String(taskId.dropFirst().prefix(1))

        return sdURL
            .appendingPathComponent("notes")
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
        // Tasks are stored the same way as notes
        return try loadNoteState(noteId: taskId, sdId: sdId)
    }

    /// Load a task's CRDT state for the TipTap editor
    /// Note: This keeps the task open for editing. Call closeTask() when done.
    /// - Parameters:
    ///   - taskId: The task ID
    ///   - sdId: The storage directory ID where the task is located
    /// - Returns: Base64-encoded Yjs state
    func loadTaskStateForEditor(taskId: String, sdId: String) throws -> String {
        // Tasks are stored the same way as notes
        return try loadNoteStateForEditor(noteId: taskId, sdId: sdId)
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

    /// Load a task and extract its metadata (including task-specific fields)
    /// - Parameter taskId: The task ID
    /// - Returns: TaskInfo with title, preview, project, state, priority, etc.
    func loadTaskInfo(taskId: String) throws -> TaskInfo {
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
                guard filename.hasSuffix(".crdtlog") else {
                    continue
                }

                let data = try Data(contentsOf: file)
                let base64 = data.base64EncodedString()

                bridge.invokeMethod("applyLogFile", withArguments: [taskId, base64])

                if let exception = jsContext?.exception {
                    print("[CRDTManager] Error applying log file \(filename): \(exception)")
                    jsContext?.exception = nil
                }
            }
        }

        // Extract metadata using the bridge
        guard let result = bridge.invokeMethod("extractNoteMetadata", withArguments: [taskId]) else {
            throw CRDTError.noteNotOpen(taskId)
        }

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            bridge.invokeMethod("closeNote", withArguments: [taskId])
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
            bridge.invokeMethod("closeNote", withArguments: [taskId])
            throw CRDTError.javaScriptError("Failed to extract task metadata")
        }

        let folderId = dict["folderId"] as? String
        let projectId = dict["projectId"] as? String
        let stateId = dict["stateId"] as? String
        let priority = dict["priority"] as? String
        let typeId = dict["typeId"] as? String
        let color = dict["color"] as? String
        let parentTaskId = dict["parentTaskId"] as? String
        let boardPositions = dict["boardPositions"] as? String

        // Close the task to free memory
        bridge.invokeMethod("closeNote", withArguments: [taskId])

        return TaskInfo(
            id: id,
            title: title,
            preview: preview,
            folderId: folderId,
            createdAt: Date(timeIntervalSince1970: created / 1000),
            modifiedAt: Date(timeIntervalSince1970: modified / 1000),
            deleted: deleted,
            pinned: pinned,
            projectId: projectId,
            stateId: stateId,
            priority: priority,
            typeId: typeId,
            color: color,
            parentTaskId: parentTaskId,
            boardPositions: boardPositions
        )
    }

    /// List all task IDs in the storage directory
    /// Note: This returns all note IDs (since tasks are stored as notes).
    /// Filter by isTask field to get only tasks.
    /// - Returns: Array of task ID strings
    func listTaskIds() throws -> [String] {
        // Tasks are stored in the same directory as notes
        return try listNoteIds()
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

        // Create the task folder structure (sharded)
        let taskDir = getShardedTaskDirectory(taskId: taskId, sdURL: sdURL)
        let logsDir = taskDir.appendingPathComponent("logs")
        try FileManager.default.createDirectory(at: logsDir, withIntermediateDirectories: true)

        // Create an empty note document in JS
        bridge.invokeMethod("createNote", withArguments: [taskId])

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

        print("[CRDTManager] Created new task: \(taskId)")
        return taskId
    }

    /// Save a CRDT update for a task to disk as a new log file
    /// - Parameters:
    ///   - taskId: The task ID
    ///   - updateBase64: The Yjs update as base64 string
    /// - Throws: CRDTError if save fails
    func saveTaskUpdate(taskId: String, updateBase64: String) throws {
        guard isInitialized, let bridge = bridge else {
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
}
