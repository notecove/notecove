import Foundation

/**
 * Project Support for CRDTManager
 *
 * Projects in NoteCove are stored as a singleton ProjectsDoc per Storage Directory.
 * The ProjectsDoc contains all projects with their states, types, and kanban board configs.
 *
 * Storage location: {SD}/projects/
 *
 * This extension provides methods for working with ProjectsDoc via the JavaScriptCore bridge.
 */

/// Projects information extracted from ProjectsDoc
struct ProjectsInfo: Codable {
    let projects: [ProjectInfo]
}

extension CRDTManager {

    // MARK: - Projects Path Helpers

    /// Get the projects directory path for a storage directory
    /// - Parameter sdURL: The storage directory URL
    /// - Returns: The projects directory path
    func getProjectsDirectory(sdURL: URL) -> URL {
        return sdURL.appendingPathComponent("projects")
    }

    /// Get the logs directory for projects
    /// - Parameter sdURL: The storage directory URL
    /// - Returns: The projects logs directory path
    func getProjectsLogsDirectory(sdURL: URL) -> URL {
        return getProjectsDirectory(sdURL: sdURL)
            .appendingPathComponent("logs")
    }

    // MARK: - Projects Loading

    /// Load the ProjectsDoc CRDT state from storage directory
    /// - Parameter sdId: The storage directory ID
    /// - Returns: Base64-encoded CRDT state
    /// - Throws: CRDTError if loading fails
    func loadProjectsState(sdId: String) throws -> String {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            throw CRDTError.fileNotFound("No active storage directory")
        }

        let projectsDir = getProjectsDirectory(sdURL: sdURL)

        guard FileManager.default.fileExists(atPath: projectsDir.path) else {
            throw CRDTError.fileNotFound(projectsDir.path)
        }

        // Create the ProjectsDoc in JS
        bridge.invokeMethod("createProjectsDoc", withArguments: [sdId])

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            throw CRDTError.javaScriptError(message)
        }

        // Look for log files in the logs subdirectory
        let logsDir = projectsDir.appendingPathComponent("logs")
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

                bridge.invokeMethod("applyProjectsUpdate", withArguments: [sdId, base64])

                if let exception = jsContext?.exception {
                    print("[CRDTManager] Error applying projects log file \(filename): \(exception)")
                    jsContext?.exception = nil
                }
            }
        }

        // Get the current state
        guard let result = bridge.invokeMethod("getProjectsState", withArguments: [sdId]) else {
            throw CRDTError.javaScriptError("Failed to get projects state")
        }

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            throw CRDTError.javaScriptError(message)
        }

        guard let stateBase64 = result.toString() else {
            throw CRDTError.javaScriptError("Failed to convert projects state to string")
        }

        return stateBase64
    }

    /// Close the ProjectsDoc and free its memory
    /// - Parameter sdId: The storage directory ID
    func closeProjectsDoc(sdId: String) {
        guard let bridge = bridge else { return }
        bridge.invokeMethod("closeProjectsDoc", withArguments: [sdId])
    }

    // MARK: - Projects Metadata

    /// Load ProjectsDoc and extract all projects with their configurations
    /// - Parameter sdId: The storage directory ID
    /// - Returns: ProjectsInfo containing all projects, states, types, and boards
    /// - Throws: CRDTError if loading fails
    func loadProjectsInfo(sdId: String) throws -> ProjectsInfo {
        NSLog("🔍🔍🔍 [CRDTManager+Projects] ========== loadProjectsInfo START ==========")
        NSLog("🔍 [CRDTManager+Projects] loadProjectsInfo called for SD: \(sdId)")

        guard isInitialized, let bridge = bridge else {
            NSLog("❌ [CRDTManager+Projects] Bridge not initialized")
            throw CRDTError.bridgeNotInitialized
        }

        NSLog("✅ [CRDTManager+Projects] Bridge is initialized")

        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            NSLog("❌ [CRDTManager+Projects] No active storage directory")
            throw CRDTError.fileNotFound("No active storage directory")
        }

        let projectsDir = getProjectsDirectory(sdURL: sdURL)
        NSLog("📂 [CRDTManager+Projects] Looking for projects at: \(projectsDir.path)")

        guard FileManager.default.fileExists(atPath: projectsDir.path) else {
            NSLog("⚠️ [CRDTManager+Projects] Projects directory not found: \(projectsDir.path)")
            NSLog("⚠️ [CRDTManager+Projects] Returning empty projects list")
            // Don't throw error if directory doesn't exist - just return empty list
            return ProjectsInfo(projects: [])
        }

        // Log all files in the projects directory
        print("📂📂📂 ABOUT TO LIST PROJECTS DIRECTORY")
        do {
            let projectsFiles = try FileManager.default.contentsOfDirectory(at: projectsDir, includingPropertiesForKeys: nil)
            print("📂 [CRDTManager+Projects] Projects directory contains \(projectsFiles.count) files/directories:")
            NSLog("📂 [CRDTManager+Projects] Projects directory contains \(projectsFiles.count) files/directories:")
            for file in projectsFiles {
                print("    - \(file.lastPathComponent)")
                NSLog("    - \(file.lastPathComponent)")
            }
        } catch {
            print("⚠️ [CRDTManager+Projects] Error listing projects directory: \(error)")
            NSLog("⚠️ [CRDTManager+Projects] Error listing projects directory: \(error)")
        }

        // Extract document GUID from log filename if it exists
        // Log filename format: {instanceId}.{documentId}.{timestamp}.crdtlog
        var documentGuid: String? = nil
        let logsDir = projectsDir.appendingPathComponent("logs")
        if FileManager.default.fileExists(atPath: logsDir.path) {
            let logFiles = try FileManager.default.contentsOfDirectory(at: logsDir, includingPropertiesForKeys: nil)
                .filter { $0.lastPathComponent.hasSuffix(".crdtlog") }

            if let firstLog = logFiles.first {
                let parts = firstLog.deletingPathExtension().lastPathComponent.split(separator: ".")
                if parts.count >= 2 {
                    documentGuid = String(parts[1])
                    NSLog("📝 [CRDTManager+Projects] Extracted document GUID from log: \(documentGuid!)")
                }
            }
        }

        // Create the ProjectsDoc in JS with the correct GUID
        print("🔧🔧🔧 ABOUT TO CREATE PROJECTSDOC IN JS")
        NSLog("🔧 [CRDTManager+Projects] Creating ProjectsDoc with GUID: \(documentGuid ?? "default")")

        if let guid = documentGuid {
            // Create with the GUID from the log file
            bridge.invokeMethod("createProjectsDocWithGuid", withArguments: [sdId, guid])
        } else {
            // No logs exist yet, create with default (will use sdId as guid)
            bridge.invokeMethod("createProjectsDoc", withArguments: [sdId])
        }
        print("🔧🔧🔧 PROJECTSDOC CREATED IN JS")

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            NSLog("❌ [CRDTManager+Projects] Error creating ProjectsDoc: \(message)")
            throw CRDTError.javaScriptError(message)
        }

        // First, look for and load snapshot files
        print("📸📸📸 ABOUT TO LOOK FOR SNAPSHOTS")
        let projectsFiles = try FileManager.default.contentsOfDirectory(at: projectsDir, includingPropertiesForKeys: nil)
        print("📸📸📸 GOT \(projectsFiles.count) FILES")
        let snapshotFiles = projectsFiles.filter { $0.lastPathComponent.hasSuffix(".crdtsnapshot") }
            .sorted { $0.lastPathComponent < $1.lastPathComponent }

        if !snapshotFiles.isEmpty {
            NSLog("📸 [CRDTManager+Projects] Found \(snapshotFiles.count) snapshot file(s)")
            for snapshotFile in snapshotFiles {
                NSLog("📸 [CRDTManager+Projects] Loading snapshot: \(snapshotFile.lastPathComponent)")
                let data = try Data(contentsOf: snapshotFile)
                let base64 = data.base64EncodedString()

                bridge.invokeMethod("applyProjectsUpdate", withArguments: [sdId, base64])

                if let exception = jsContext?.exception {
                    NSLog("❌ [CRDTManager+Projects] Error applying snapshot \(snapshotFile.lastPathComponent): \(exception)")
                    jsContext?.exception = nil
                } else {
                    NSLog("✅ [CRDTManager+Projects] Snapshot applied successfully")
                }
            }
        } else {
            NSLog("ℹ️ [CRDTManager+Projects] No snapshot files found")
        }

        // Then look for log files in the logs subdirectory (logsDir already declared above)
        NSLog("📂 [CRDTManager+Projects] Looking for log files at: \(logsDir.path)")

        if FileManager.default.fileExists(atPath: logsDir.path) {
            let files = try FileManager.default.contentsOfDirectory(
                at: logsDir,
                includingPropertiesForKeys: nil
            )

            NSLog("📄 [CRDTManager+Projects] Found \(files.count) files in logs directory")

            // Sort by filename to apply in order
            let sortedFiles = files.sorted { $0.lastPathComponent < $1.lastPathComponent }

            var logFileCount = 0
            for file in sortedFiles {
                let filename = file.lastPathComponent
                guard filename.hasSuffix(".crdtlog") else {
                    continue
                }

                logFileCount += 1
                NSLog("📋 [CRDTManager+Projects] Applying log file: \(filename)")

                let data = try Data(contentsOf: file)
                let base64 = data.base64EncodedString()

                // Use applyProjectsLogFile which parses the log file format
                guard let result = bridge.invokeMethod("applyProjectsLogFile", withArguments: [sdId, base64]) else {
                    NSLog("❌ [CRDTManager+Projects] applyProjectsLogFile returned nil for \(filename)")
                    continue
                }

                if let exception = jsContext?.exception {
                    NSLog("❌ [CRDTManager+Projects] Error applying projects log file \(filename): \(exception)")
                    jsContext?.exception = nil
                } else if let recordCount = result.toNumber() {
                    NSLog("✅ [CRDTManager+Projects] Applied \(recordCount) records from \(filename)")
                }
            }

            NSLog("✅ [CRDTManager+Projects] Applied \(logFileCount) log files")
        } else {
            NSLog("⚠️ [CRDTManager+Projects] Logs directory not found: \(logsDir.path)")
        }

        // Extract projects using the bridge
        NSLog("🔍 [CRDTManager+Projects] Extracting projects from CRDT")
        guard let result = bridge.invokeMethod("extractProjects", withArguments: [sdId]) else {
            throw CRDTError.javaScriptError("Failed to extract projects")
        }

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            bridge.invokeMethod("closeProjectsDoc", withArguments: [sdId])
            throw CRDTError.javaScriptError(message)
        }

        // Parse the JSON result
        guard let dict = result.toDictionary() as? [String: Any],
              let projectsArray = dict["projects"] as? [[String: Any]] else {
            bridge.invokeMethod("closeProjectsDoc", withArguments: [sdId])
            throw CRDTError.javaScriptError("Failed to parse projects data")
        }

        // Convert to ProjectInfo objects
        let decoder = JSONDecoder()
        var projects: [ProjectInfo] = []

        for projectDict in projectsArray {
            do {
                let jsonData = try JSONSerialization.data(withJSONObject: projectDict)
                let projectInfo = try decoder.decode(ProjectInfo.self, from: jsonData)
                projects.append(projectInfo)
            } catch {
                print("[CRDTManager] Error decoding project: \(error)")
                continue
            }
        }

        // Close the ProjectsDoc to free memory
        bridge.invokeMethod("closeProjectsDoc", withArguments: [sdId])

        NSLog("✅ [CRDTManager+Projects] Successfully extracted \(projects.count) projects")
        for project in projects {
            NSLog("   📦 Project: \(project.name) (id: \(project.id), prefix: \(project.slugPrefix))")
        }

        return ProjectsInfo(projects: projects)
    }

    // MARK: - Projects Updates

    /// Save a CRDT update for ProjectsDoc to disk as a new log file
    /// - Parameters:
    ///   - sdId: The storage directory ID
    ///   - updateBase64: The Yjs update as base64 string
    /// - Throws: CRDTError if save fails
    func saveProjectsUpdate(sdId: String, updateBase64: String) throws {
        guard isInitialized, bridge != nil else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            throw CRDTError.fileNotFound("No active storage directory")
        }

        let logsDir = getProjectsLogsDirectory(sdURL: sdURL)

        // Create logs directory if needed
        try FileManager.default.createDirectory(at: logsDir, withIntermediateDirectories: true)

        // Get profile ID, instance ID, and timestamp
        let profileId = ProfileID.shared.id
        let instanceId = InstanceID.shared.id
        let timestamp = Int(Date().timeIntervalSince1970 * 1000)

        // Get sequence number
        let sequenceNumber = ActivityLogger.shared.getNextSequenceNumber(itemType: .project, itemId: sdId)

        // Try to find an existing appendable log file for this profile+instance
        if let appendableFile = try findAppendableLogFile(in: logsDir, profileId: profileId, instanceId: instanceId) {
            // Append to the existing file
            try appendToLogFile(
                at: appendableFile,
                updateBase64: updateBase64,
                timestamp: timestamp,
                sequence: sequenceNumber
            )
            print("[CRDTManager] Appended projects update to \(appendableFile.lastPathComponent), seq=\(sequenceNumber)")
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
            print("[CRDTManager] Created new projects log file, seq=\(sequenceNumber)")
        }

        // Record activity for sync
        ActivityLogger.shared.recordActivity(itemType: .project, itemId: sdId, sequenceNumber: sequenceNumber)
    }
}
