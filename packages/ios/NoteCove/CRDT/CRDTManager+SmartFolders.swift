import Foundation

/**
 * Smart Folder Support for CRDTManager
 *
 * Smart folders are stored as a singleton SmartFolderDoc per Storage Directory.
 * Storage location: {SD}/virtual-folders/
 *
 * This extension provides methods for loading and extracting smart folder data
 * via the JavaScriptCore bridge.
 */

/// Smart folder info as returned from the JS bridge
struct SmartFolderBridgeInfo {
    let id: String
    let name: String
    let icon: String
    let filterJson: String
    let sortJson: String
    let sdId: String
    let created: Int64
    let modified: Int64
    let deleted: Bool
    let order: Int
}

extension CRDTManager {

    // MARK: - Smart Folder Loading

    /// Load smart folders from CRDT for a storage directory

    func loadSmartFolders(sdId: String) throws -> [SmartFolderBridgeInfo] {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        // Load the doc from disk
        try loadSmartFoldersDocFromDisk(sdId: sdId)

        // Extract smart folders
        guard let result = bridge.invokeMethod("extractSmartFolders", withArguments: [sdId]) else {
            throw CRDTError.parseError("extractSmartFolders returned nil")
        }

        if let exception = jsContext?.exception {
            let msg = exception.toString() ?? "unknown"
            jsContext?.exception = nil
            throw CRDTError.javaScriptError(msg)
        }

        guard let foldersArray = result.toArray() as? [[String: Any]] else {
            throw CRDTError.parseError("extractSmartFolders did not return an array")
        }

        return foldersArray.compactMap { dict in
            guard let id = dict["id"] as? String,
                  let name = dict["name"] as? String else {
                return nil
            }
            return SmartFolderBridgeInfo(
                id: id,
                name: name,
                icon: dict["icon"] as? String ?? "folder",
                filterJson: dict["filterJson"] as? String ?? "{}",
                sortJson: dict["sortJson"] as? String ?? "{}",
                sdId: dict["sdId"] as? String ?? sdId,
                created: Int64(dict["created"] as? Double ?? 0),
                modified: Int64(dict["modified"] as? Double ?? 0),
                deleted: dict["deleted"] as? Bool ?? false,
                order: dict["order"] as? Int ?? 0
            )
        }
    }

    /// Get the virtual-folders directory for a storage directory
    func getSmartFoldersDirectory(sdURL: URL) -> URL {
        return sdURL.appendingPathComponent("virtual-folders")
    }

    // MARK: - Vector Clock and State

    /// Get the vector clock for the smart folders document
    func getSmartFoldersVectorClock(sdId: String) -> String? {
        guard isInitialized, let bridge = bridge else { return nil }
        guard let result = bridge.invokeMethod("getSmartFoldersVectorClock", withArguments: [sdId]),
              let clockJson = result.toString(),
              clockJson != "null",
              !clockJson.isEmpty else {
            return nil
        }
        return clockJson
    }

    /// Get the smart folders state as base64
    func getSmartFoldersStateBase64(sdId: String) -> String? {
        guard isInitialized, let bridge = bridge else { return nil }
        guard let result = bridge.invokeMethod("getSmartFoldersStateBase64", withArguments: [sdId]),
              let stateBase64 = result.toString(),
              !stateBase64.isEmpty,
              stateBase64 != "undefined",
              stateBase64 != "null" else {
            return nil
        }
        return stateBase64
    }

    /// Close the smart folders document
    func closeSmartFoldersDoc(sdId: String) {
        guard isInitialized, let bridge = bridge else { return }
        bridge.invokeMethod("closeSmartFoldersDoc", withArguments: [sdId])
        if let exception = jsContext?.exception {
            NSLog("[CRDTManager+SmartFolders] closeSmartFoldersDoc exception: \(exception)")
            jsContext?.exception = nil
        }
    }

    // MARK: - Smart Folder Query Building

    /// Build a SQL query for a smart folder using the shared TypeScript filter/sort builders.
    /// Returns (sql, params) or nil on failure.
    func buildSmartFolderQuery(filterJson: String, sortJson: String, sdId: String) -> (sql: String, params: [Any])? {
        guard isInitialized, let bridge = bridge else { return nil }

        guard let result = bridge.invokeMethod("buildSmartFolderQueryForIOS", withArguments: [filterJson, sortJson, sdId]),
              let jsonString = result.toString(),
              let data = jsonString.data(using: .utf8),
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let sql = obj["sql"] as? String,
              let rawParams = obj["params"] as? [Any] else {
            if let exception = jsContext?.exception {
                NSLog("[CRDTManager] buildSmartFolderQueryForIOS exception: \(exception)")
                jsContext?.exception = nil
            }
            return nil
        }

        return (sql: sql, params: rawParams)
    }

    // MARK: - Smart Folder CRUD

    /// Create a new smart folder
    /// - Returns: The new smart folder ID

    func createSmartFolder(
        sdId: String,
        name: String,
        icon: String,
        filterJson: String,
        sortJson: String
    ) throws -> String {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let sd = storageManager.getConcurrentDirectory(id: sdId),
              let sdURL = sd.url else {
            throw CRDTError.fileNotFound("Storage directory not found: \(sdId)")
        }

        // Ensure doc is loaded
        try loadSmartFoldersDocFromDisk(sdId: sdId)

        let args: [Any] = [sdId, name, icon, filterJson, sortJson]
        guard let result = bridge.invokeMethod("createSmartFolder", withArguments: args),
              let dict = result.toDictionary() as? [String: Any],
              let folderId = dict["folderId"] as? String,
              let updateBase64 = dict["updateBase64"] as? String else {
            if let exception = jsContext?.exception {
                let message = exception.toString() ?? "Unknown error"
                jsContext?.exception = nil
                throw CRDTError.javaScriptError(message)
            }
            throw CRDTError.javaScriptError("Failed to create smart folder")
        }

        // Write the incremental update to a log file
        try writeSmartFolderLogFile(sdURL: sdURL, updateBase64: updateBase64)

        // Close the doc to free memory
        closeSmartFoldersDoc(sdId: sdId)

        return folderId
    }

    /// Update an existing smart folder

    func updateSmartFolder(
        sdId: String,
        folderId: String,
        name: String?,
        icon: String?,
        filterJson: String?,
        sortJson: String?
    ) throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let sd = storageManager.getConcurrentDirectory(id: sdId),
              let sdURL = sd.url else {
            throw CRDTError.fileNotFound("Storage directory not found: \(sdId)")
        }

        // Ensure doc is loaded
        try loadSmartFoldersDocFromDisk(sdId: sdId)

        let args: [Any] = [sdId, folderId, name ?? NSNull(), icon ?? NSNull(), filterJson ?? NSNull(), sortJson ?? NSNull()]
        guard let result = bridge.invokeMethod("updateSmartFolder", withArguments: args),
              let updateBase64 = result.toString(),
              !updateBase64.isEmpty else {
            if let exception = jsContext?.exception {
                let message = exception.toString() ?? "Unknown error"
                jsContext?.exception = nil
                throw CRDTError.javaScriptError(message)
            }
            throw CRDTError.javaScriptError("Failed to update smart folder")
        }

        // Write the incremental update to a log file
        try writeSmartFolderLogFile(sdURL: sdURL, updateBase64: updateBase64)

        // Close the doc to free memory
        closeSmartFoldersDoc(sdId: sdId)
    }

    /// Delete a smart folder (soft delete)

    func deleteSmartFolder(sdId: String, folderId: String) throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let sd = storageManager.getConcurrentDirectory(id: sdId),
              let sdURL = sd.url else {
            throw CRDTError.fileNotFound("Storage directory not found: \(sdId)")
        }

        // Ensure doc is loaded
        try loadSmartFoldersDocFromDisk(sdId: sdId)

        guard let result = bridge.invokeMethod("deleteSmartFolder", withArguments: [sdId, folderId]),
              let updateBase64 = result.toString(),
              !updateBase64.isEmpty else {
            if let exception = jsContext?.exception {
                let message = exception.toString() ?? "Unknown error"
                jsContext?.exception = nil
                throw CRDTError.javaScriptError(message)
            }
            throw CRDTError.javaScriptError("Failed to delete smart folder")
        }

        // Write the incremental update to a log file
        try writeSmartFolderLogFile(sdURL: sdURL, updateBase64: updateBase64)

        // Close the doc to free memory
        closeSmartFoldersDoc(sdId: sdId)
    }

    /// Write an incremental smart folder update to a log file
    private func writeSmartFolderLogFile(sdURL: URL, updateBase64: String) throws {
        guard isInitialized, bridge != nil else {
            throw CRDTError.bridgeNotInitialized
        }

        let profileId = ProfileID.sharedForCRDT!.id
        let instanceId = InstanceID.sharedForCRDT!.id
        let timestamp = Int(Date().timeIntervalSince1970 * 1000)
        let sequenceNumber = 1

        let logsDir = sdURL.appendingPathComponent("virtual-folders").appendingPathComponent("logs")
        try FileManager.default.createDirectory(at: logsDir, withIntermediateDirectories: true)

        // Try to find an existing appendable log file for this profile+instance
        if let appendableFile = try findAppendableLogFile(in: logsDir, profileId: profileId, instanceId: instanceId) {
            try appendToLogFile(
                at: appendableFile,
                updateBase64: updateBase64,
                timestamp: timestamp,
                sequence: sequenceNumber
            )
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
        }

        // Record activity for sync — dispatch to @MainActor since ActivityLogger is @MainActor
        let seqNum = sequenceNumber
        Task { @MainActor in
            ActivityLogger.shared.recordActivity(
                itemType: .virtualFolder,
                itemId: "0",
                sequenceNumber: seqNum
            )
        }
    }

    // MARK: - Private Helpers

    /// Load SmartFolderDoc from disk (creates doc and applies log files)

    private func loadSmartFoldersDocFromDisk(sdId: String) throws {
        guard let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let sd = storageManager.getConcurrentDirectory(id: sdId),
              let sdURL = sd.url else {
            throw CRDTError.fileNotFound("Storage directory not found: \(sdId)")
        }

        NSLog("[CRDTManager+SmartFolders] Loading SmartFolderDoc for SD: \(sdId)")

        // Create the doc (idempotent)
        bridge.invokeMethod("createSmartFoldersDoc", withArguments: [sdId])

        if let exception = jsContext?.exception {
            NSLog("[CRDTManager+SmartFolders] createSmartFoldersDoc exception: \(exception)")
            jsContext?.exception = nil
        }

        // Load log files from {SD}/virtual-folders/logs/
        let logsDir = sdURL.appendingPathComponent("virtual-folders").appendingPathComponent("logs")

        guard FileManager.default.fileExists(atPath: logsDir.path) else {
            NSLog("[CRDTManager+SmartFolders] No virtual-folders/logs directory (new SD or no smart folders)")
            return
        }

        // Trigger iCloud downloads for any files not yet available locally
        let pendingCount = iCloudFileHelper.pendingDownloadCount(in: logsDir)
        if pendingCount > 0 {
            NSLog("[CRDTManager+SmartFolders] \(pendingCount) log files pending iCloud download, triggering downloads")
            iCloudFileHelper.startDownloadingDirectory(logsDir)
            throw CRDTError.filesDownloading(count: pendingCount)
        }

        let contents = try FileManager.default.contentsOfDirectory(atPath: logsDir.path)
        let logFiles = contents.filter { $0.hasSuffix(".crdtlog") || $0.hasSuffix(".crdtlog.zst") }
            .sorted()

        NSLog("[CRDTManager+SmartFolders] Found \(logFiles.count) log files")

        guard !logFiles.isEmpty else { return }

        var totalRecords = 0
        for filename in logFiles {
            let logFile = logsDir.appendingPathComponent(filename)

            // Skip files not yet downloaded from iCloud
            guard iCloudFileHelper.isAvailableLocally(logFile) else {
                NSLog("[CRDTManager+SmartFolders] Skipping not-downloaded file: \(filename)")
                continue
            }

            do {
                var logData = try SDFileGateway.shared.readFile(logFile)

                if ZstdCompression.isZstdCompressed(logData) {
                    logData = try ZstdCompression.decompress(logData)
                }

                guard !logData.isEmpty else {
                    NSLog("[CRDTManager+SmartFolders] Skipping empty log file: \(filename)")
                    continue
                }

                let logBase64 = logData.base64EncodedString()

                let result = bridge.invokeMethod("applySmartFoldersLogFile", withArguments: [sdId, logBase64, filename])

                if let exception = jsContext?.exception {
                    NSLog("[CRDTManager+SmartFolders] applySmartFoldersLogFile exception for \(filename): \(exception)")
                    jsContext?.exception = nil
                }

                if let count = result?.toInt32() {
                    totalRecords += Int(count)
                }
            } catch {
                NSLog("[CRDTManager+SmartFolders] Error reading \(filename): \(error)")
            }
        }

        // Also load snapshots if present
        let snapshotsDir = sdURL.appendingPathComponent("virtual-folders").appendingPathComponent("snapshots")
        if FileManager.default.fileExists(atPath: snapshotsDir.path) {
            let snapshotFiles = try FileManager.default.contentsOfDirectory(atPath: snapshotsDir.path)
                .filter { $0.hasSuffix(".snapshot") || $0.hasSuffix(".snapshot.zst") }
                .sorted()

            for filename in snapshotFiles {
                let snapshotFile = snapshotsDir.appendingPathComponent(filename)
                do {
                    var snapshotData = try SDFileGateway.shared.readFile(snapshotFile)
                    if ZstdCompression.isZstdCompressed(snapshotData) {
                        snapshotData = try ZstdCompression.decompress(snapshotData)
                    }
                    let snapshotBase64 = snapshotData.base64EncodedString()
                    bridge.invokeMethod("applySmartFoldersUpdate", withArguments: [sdId, snapshotBase64])

                    if let exception = jsContext?.exception {
                        NSLog("[CRDTManager+SmartFolders] snapshot apply exception: \(exception)")
                        jsContext?.exception = nil
                    }
                } catch {
                    NSLog("[CRDTManager+SmartFolders] Error reading snapshot \(filename): \(error)")
                }
            }
        }

        NSLog("[CRDTManager+SmartFolders] Loaded SmartFolderDoc (\(totalRecords) log records)")
    }
}
