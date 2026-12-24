import Foundation

// MARK: - Folder Tree Operations
extension CRDTManager {
    /// Load the folder tree CRDT from storage directory
    /// - Parameter sdId: The storage directory ID
    /// - Returns: Base64-encoded CRDT state
    func loadFolderTreeState(sdId: String) throws -> String {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        // Look up the SD by ID, not just use active directory
        guard let sd = storageManager.getConcurrentDirectory(id: sdId),
              let sdURL = sd.url else {
            throw CRDTError.fileNotFound("Storage directory not found: \(sdId)")
        }

        let foldersDir = sdURL.appendingPathComponent("folders")

        // Create the folder tree in JS
        bridge.invokeMethod("createFolderTree", withArguments: [sdId])

        // Look for log files in the logs subdirectory
        let logsDir = foldersDir.appendingPathComponent("logs")
        if FileManager.default.fileExists(atPath: logsDir.path) {
            let files = try FileManager.default.contentsOfDirectory(
                at: logsDir,
                includingPropertiesForKeys: nil
            )

            let sortedFiles = files.sorted { $0.lastPathComponent < $1.lastPathComponent }

            for file in sortedFiles {
                let filename = file.lastPathComponent
                guard isCrdtLogFile(filename) else {
                    continue
                }

                // Skip files not yet downloaded from iCloud — don't block on other files
                guard iCloudFileHelper.isAvailableLocally(file) else {
                    NSLog("[CRDTManager+Folders] Skipping not-downloaded file: %@", filename)
                    continue
                }

                do {
                    let data = try readLogFileData(at: file)
                    guard !data.isEmpty else {
                        NSLog("[CRDTManager+Folders] Skipping empty log file: %@", filename)
                        continue
                    }
                    let base64 = data.base64EncodedString()
                    bridge.invokeMethod("applyFolderTreeLogFile", withArguments: [sdId, base64, filename])
                    if let exception = jsContext?.exception {
                        NSLog("[CRDTManager+Folders] Error applying %@: %@", filename, exception.toString() ?? "?")
                        jsContext?.exception = nil
                    }
                } catch {
                    NSLog("[CRDTManager+Folders] Error reading %@: %@", filename, error.localizedDescription)
                }
            }
        }

        // Get the state
        guard let state = bridge.invokeMethod("getFolderTreeState", withArguments: [sdId]),
              let stateString = state.toString() else {
            throw CRDTError.folderTreeNotOpen(sdId)
        }

        return stateString
    }

    /// Close a folder tree and free its memory
    func closeFolderTree(sdId: String) {
        guard isInitialized, let bridge = bridge else { return }
        bridge.invokeMethod("closeFolderTree", withArguments: [sdId])
    }

    /// Get the vector clock for a folder tree
    /// - Parameter sdId: The storage directory ID
    /// - Returns: Vector clock JSON string, or nil if not tracked
    func getFolderVectorClock(sdId: String) -> String? {
        guard isInitialized, let bridge = bridge else { return nil }
        guard let result = bridge.invokeMethod("getFolderVectorClock", withArguments: [sdId]),
              let clockJson = result.toString(),
              clockJson != "{}" else {
            return nil
        }
        return clockJson
    }

    /// Get the folder tree state as base64
    /// - Parameter sdId: The storage directory ID
    /// - Returns: Base64-encoded folder tree state, or nil if not open
    func getFolderTreeStateBase64(sdId: String) -> String? {
        guard isInitialized, let bridge = bridge else { return nil }
        guard let result = bridge.invokeMethod("getFolderTreeState", withArguments: [sdId]),
              let stateBase64 = result.toString(),
              !stateBase64.isEmpty,
              stateBase64 != "undefined" else {
            return nil
        }
        return stateBase64
    }

    /// Extract folders from a loaded folder tree
    /// - Parameter sdId: The storage directory ID
    /// - Returns: Array of FolderInfo objects (includes deleted folders)
    func extractFolders(sdId: String) throws -> [FolderInfo] {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let result = bridge.invokeMethod("extractFolders", withArguments: [sdId]) else {
            throw CRDTError.folderTreeNotOpen(sdId)
        }

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            throw CRDTError.javaScriptError(message)
        }

        guard result.isArray, let array = result.toArray() else {
            throw CRDTError.javaScriptError("extractFolders did not return an array")
        }

        var folders: [FolderInfo] = []
        for item in array {
            guard let dict = item as? [String: Any],
                  let id = dict["id"] as? String,
                  let name = dict["name"] as? String,
                  let sdId = dict["sdId"] as? String,
                  let order = dict["order"] as? Int,
                  let deleted = dict["deleted"] as? Bool else {
                continue
            }

            let parentId = dict["parentId"] as? String

            folders.append(FolderInfo(
                id: id,
                name: name,
                parentId: parentId,
                sdId: sdId,
                order: order,
                deleted: deleted
            ))
        }

        return folders
    }

    /// Get visible folders (non-deleted, sorted by order)
    /// - Parameter sdId: The storage directory ID
    /// - Returns: Array of visible FolderInfo objects
    func getVisibleFolders(sdId: String) throws -> [FolderInfo] {
        let allFolders = try extractFolders(sdId: sdId)
        return allFolders.filter { !$0.deleted }
    }

    /// Get root folders (parentId is nil)
    /// - Parameter sdId: The storage directory ID
    /// - Returns: Array of root FolderInfo objects
    func getRootFolders(sdId: String) throws -> [FolderInfo] {
        return try getVisibleFolders(sdId: sdId).filter { $0.parentId == nil }
    }

    /// Get child folders of a parent
    /// - Parameters:
    ///   - sdId: The storage directory ID
    ///   - parentId: The parent folder ID
    /// - Returns: Array of child FolderInfo objects
    func getChildFolders(sdId: String, parentId: String) throws -> [FolderInfo] {
        return try getVisibleFolders(sdId: sdId).filter { $0.parentId == parentId }
    }

    // MARK: - Folder Manipulation

    /// Create a new folder
    /// - Parameters:
    ///   - sdId: The storage directory ID
    ///   - parentId: Optional parent folder ID (nil for root folder)
    ///   - name: The folder name
    /// - Returns: The new folder ID
    func createFolder(sdId: String, parentId: String?, name: String) async throws -> String {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let sdURL = resolveSDURL(sdId: sdId) else {
            throw CRDTError.fileNotFound("Storage directory not found: \(sdId)")
        }

        // Call the bridge method (use NSNull for nil to convert to JS null)
        let parentIdArg: Any = parentId ?? NSNull()
        let args: [Any] = [sdId, parentIdArg, name]

        guard let result = bridge.invokeMethod("createFolder", withArguments: args),
              let dict = result.toDictionary() as? [String: Any],
              let folderId = dict["folderId"] as? String,
              let updateBase64 = dict["updateBase64"] as? String else {
            if let exception = jsContext?.exception {
                let message = exception.toString() ?? "Unknown error"
                jsContext?.exception = nil
                throw CRDTError.javaScriptError(message)
            }
            throw CRDTError.javaScriptError("Failed to create folder")
        }

        // Write the incremental update to a log file
        try await writeFolderLogFile(sdURL: sdURL, updateBase64: updateBase64)

        return folderId
    }

    /// Rename a folder
    /// - Parameters:
    ///   - sdId: The storage directory ID
    ///   - folderId: The folder ID
    ///   - newName: The new name
    func renameFolder(sdId: String, folderId: String, newName: String) async throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let sdURL = resolveSDURL(sdId: sdId) else {
            throw CRDTError.fileNotFound("Storage directory not found: \(sdId)")
        }

        guard let result = bridge.invokeMethod("renameFolder", withArguments: [sdId, folderId, newName]),
              let updateBase64 = result.toString(), !updateBase64.isEmpty else {
            if let exception = jsContext?.exception {
                let message = exception.toString() ?? "Unknown error"
                jsContext?.exception = nil
                throw CRDTError.javaScriptError(message)
            }
            throw CRDTError.javaScriptError("Failed to rename folder")
        }

        // Write the incremental update to a log file
        try await writeFolderLogFile(sdURL: sdURL, updateBase64: updateBase64)
    }

    /// Delete a folder (soft delete) and migrate its notes to parent
    /// - Parameters:
    ///   - sdId: The storage directory ID
    ///   - folderId: The folder ID
    /// - Returns: The parent folder ID (nil if root) for note migration
    func deleteFolder(sdId: String, folderId: String) async throws -> String? {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let sdURL = resolveSDURL(sdId: sdId) else {
            throw CRDTError.fileNotFound("Storage directory not found: \(sdId)")
        }

        guard let result = bridge.invokeMethod("deleteFolder", withArguments: [sdId, folderId]),
              let dict = result.toDictionary() as? [String: Any],
              let updateBase64 = dict["updateBase64"] as? String else {
            if let exception = jsContext?.exception {
                let message = exception.toString() ?? "Unknown error"
                jsContext?.exception = nil
                throw CRDTError.javaScriptError(message)
            }
            throw CRDTError.javaScriptError("Failed to delete folder")
        }

        let parentId = dict["parentId"] as? String

        // Write the incremental update to a log file
        try await writeFolderLogFile(sdURL: sdURL, updateBase64: updateBase64)

        return parentId
    }

    /// Move a folder to a new parent
    /// - Parameters:
    ///   - sdId: The storage directory ID
    ///   - folderId: The folder ID
    ///   - newParentId: The new parent folder ID (nil for root)
    func moveFolder(sdId: String, folderId: String, newParentId: String?) async throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let sdURL = resolveSDURL(sdId: sdId) else {
            throw CRDTError.fileNotFound("Storage directory not found: \(sdId)")
        }

        // Use NSNull for nil to convert to JS null
        let newParentIdArg: Any = newParentId ?? NSNull()
        let args: [Any] = [sdId, folderId, newParentIdArg]

        guard let result = bridge.invokeMethod("moveFolder", withArguments: args),
              let updateBase64 = result.toString(), !updateBase64.isEmpty else {
            if let exception = jsContext?.exception {
                let message = exception.toString() ?? "Unknown error"
                jsContext?.exception = nil
                throw CRDTError.javaScriptError(message)
            }
            throw CRDTError.javaScriptError("Failed to move folder")
        }

        // Write the incremental update to a log file
        try await writeFolderLogFile(sdURL: sdURL, updateBase64: updateBase64)
    }

    /// Reorder a folder among its siblings
    /// - Parameters:
    ///   - sdId: The storage directory ID
    ///   - folderId: The folder ID
    ///   - newIndex: The new position (0-based) among siblings
    func reorderFolder(sdId: String, folderId: String, newIndex: Int) async throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let sdURL = resolveSDURL(sdId: sdId) else {
            throw CRDTError.fileNotFound("Storage directory not found: \(sdId)")
        }

        guard let result = bridge.invokeMethod("reorderFolder", withArguments: [sdId, folderId, newIndex]),
              let updateBase64 = result.toString(), !updateBase64.isEmpty else {
            if let exception = jsContext?.exception {
                let message = exception.toString() ?? "Unknown error"
                jsContext?.exception = nil
                throw CRDTError.javaScriptError(message)
            }
            throw CRDTError.javaScriptError("Failed to reorder folder")
        }

        // Write the incremental update to a log file
        try await writeFolderLogFile(sdURL: sdURL, updateBase64: updateBase64)
    }

    /// Write an incremental folder update to a log file
    /// If an appendable log file exists for this profile+instance, appends to it.
    /// Otherwise creates a new log file.
    /// Records the operation to the activity log so other instances can discover folder changes.
    func writeFolderLogFile(sdURL: URL, updateBase64: String) async throws {
        guard isInitialized, bridge != nil else {
            throw CRDTError.bridgeNotInitialized
        }

        // Guard: JS bridge functions return "ERROR:..." strings on failure instead of throwing.
        // Catch early here so the error context includes the call site.
        if updateBase64.hasPrefix("ERROR:") {
            throw CRDTError.javaScriptError(String(updateBase64.dropFirst("ERROR:".count)))
        }

        let profileId = ProfileID.sharedForCRDT!.id
        let instanceId = InstanceID.sharedForCRDT!.id
        let timestamp = Int(Date().timeIntervalSince1970 * 1000)

        let logsDir = sdURL.appendingPathComponent("folders").appendingPathComponent("logs")
        try FileManager.default.createDirectory(at: logsDir, withIntermediateDirectories: true)

        // Get sequence number BEFORE writing to CRDT log (must match activity log entry)
        let sequence = await MainActor.run { ActivityLogger.shared.getNextFolderSequenceNumber() }

        // Try to find an existing appendable log file for this profile+instance
        if let appendableFile = try findAppendableLogFile(in: logsDir, profileId: profileId, instanceId: instanceId) {
            // Append to the existing file
            try appendToLogFile(
                at: appendableFile,
                updateBase64: updateBase64,
                timestamp: timestamp,
                sequence: sequence
            )
        } else {
            // Create a new log file
            try createNewLogFile(
                in: logsDir,
                profileId: profileId,
                instanceId: instanceId,
                timestamp: timestamp,
                updateBase64: updateBase64,
                sequence: sequence
            )

            // Compress any finished folder log files from this profile+instance (rotation)
            compressFinishedLogFiles(in: logsDir, profileId: profileId, instanceId: instanceId)
        }

        // Record to activity log so other instances can discover this change
        let capturedSequence = sequence
        Task { @MainActor in
            ActivityLogger.shared.recordFolderActivity(sequenceNumber: capturedSequence)
        }
    }
}
