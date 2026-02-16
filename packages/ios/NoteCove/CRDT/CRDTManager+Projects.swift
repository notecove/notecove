import Foundation

/// State configuration for project creation
struct ProjectStateConfig {
    let id: String
    let name: String
    let color: String
    let isTerminal: Bool
    let order: Int
}

/// Type configuration for project creation
struct ProjectTypeConfig {
    let id: String
    let name: String
    let icon: String?
    let order: Int
}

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

extension CRDTManager {

    // MARK: - Project Creation

    /// Create a new project with default states and types
    @MainActor
    func createProject(
        sdId: String,
        name: String,
        slugPrefix: String,
        defaultFolderId: String? = nil,
        states: [ProjectStateConfig]? = nil,
        types: [ProjectTypeConfig]? = nil
    ) throws -> String {
        let logFile = URL(fileURLWithPath: "/tmp/crdt-manager-projects.log")
        func log(_ message: String) {
            let timestamped = "\(Date()): \(message)\n"
            if FileManager.default.fileExists(atPath: logFile.path) {
                if let handle = try? FileHandle(forWritingTo: logFile) {
                    handle.seekToEndOfFile()
                    if let data = timestamped.data(using: .utf8) {
                        handle.write(data)
                    }
                    handle.closeFile()
                }
            } else {
                try? timestamped.write(to: logFile, atomically: true, encoding: .utf8)
            }
        }

        log("createProject called for: \(name)")
        NSLog("[CRDTManager+Projects] createProject called for: \(name)")

        guard isInitialized, let bridge = bridge else {
            NSLog("[CRDTManager+Projects] ERROR: Bridge not initialized")
            throw CRDTError.bridgeNotInitialized
        }

        // Generate project ID using bridge
        NSLog("[CRDTManager+Projects] Generating project ID...")
        guard let idResult = bridge.invokeMethod("generateNoteId", withArguments: []),
              let projectId = idResult.toString(), !projectId.isEmpty else {
            NSLog("[CRDTManager+Projects] ERROR: Failed to generate project ID")
            throw CRDTError.javaScriptError("Failed to generate project ID")
        }
        NSLog("[CRDTManager+Projects] Generated project ID: \(projectId)")

        // Use provided states or defaults
        let statesList = states ?? [
            ProjectStateConfig(id: "todo", name: "To Do", color: "#6B7280", isTerminal: false, order: 0),
            ProjectStateConfig(id: "in-progress", name: "In Progress", color: "#3B82F6", isTerminal: false, order: 1),
            ProjectStateConfig(id: "done", name: "Done", color: "#10B981", isTerminal: true, order: 2)
        ]

        // Use provided types or defaults
        let typesList = types ?? [
            ProjectTypeConfig(id: "bug", name: "Bug", icon: "🐛", order: 0),
            ProjectTypeConfig(id: "feature", name: "Feature", icon: "✨", order: 1),
            ProjectTypeConfig(id: "task", name: "Task", icon: "📋", order: 2)
        ]

        // Convert states to array of dictionaries for JavaScript
        let statesArray = statesList.map { state in
            return [
                "id": state.id,
                "name": state.name,
                "color": state.color,
                "isTerminal": state.isTerminal,
                "order": state.order
            ] as [String: Any]
        }

        // Convert types to array of dictionaries for JavaScript
        let typesArray = typesList.map { type in
            var typeDict: [String: Any] = [
                "id": type.id,
                "name": type.name,
                "order": type.order
            ]
            if let icon = type.icon {
                typeDict["icon"] = icon
            } else {
                typeDict["icon"] = NSNull()
            }
            return typeDict
        }

        // Empty boards array (boards can be added later)
        let boardsArray: [[String: Any]] = []

        // Test if bridge works at all
        if let testResult = bridge.invokeMethod("generateNoteId", withArguments: []) {
            log("Bridge test - generateNoteId returned: \(testResult.toString() ?? "nil")")
        } else {
            log("Bridge test - generateNoteId returned nil")
        }

        // Call bridge method
        log("Calling bridge.createProject for sdId=\(sdId)")
        NSLog("[CRDTManager+Projects] Calling bridge.createProject")

        // Clear any previous exception
        jsContext?.exception = nil

        guard let result = bridge.invokeMethod(
            "createProject",
            withArguments: [
                sdId,
                projectId,
                name,
                slugPrefix,
                defaultFolderId as Any,
                statesArray,
                typesArray,
                boardsArray
            ]
        ) else {
            log("ERROR: bridge.invokeMethod returned nil")
            if let exception = jsContext?.exception {
                log("JS Exception after nil: \(exception.toString() ?? "unknown")")
            }
            throw CRDTError.parseError("createProject returned nil")
        }

        log("bridge.invokeMethod returned, checking exception...")
        if let exception = jsContext?.exception {
            let msg = exception.toString() ?? "unknown"
            log("JavaScript exception caught: \(msg)")
            NSLog("[CRDTManager+Projects] JavaScript exception: %@", msg)
            jsContext?.exception = nil
            throw CRDTError.javaScriptError(msg)
        }
        log("No exception found")

        let updateBase64Opt = result.toString()
        log("Result.toString() = \(String(describing: updateBase64Opt))")
        log("Result.isUndefined = \(result.isUndefined)")
        log("Result.isNull = \(result.isNull)")

        guard let updateBase64 = updateBase64Opt, !updateBase64.isEmpty, updateBase64 != "undefined" else {
            log("ERROR: Result.toString() returned nil/empty/undefined")
            throw CRDTError.parseError("createProject did not return valid string")
        }

        log("Got update from bridge, length: \(updateBase64.count)")
        log("Update first 200 chars: \(String(updateBase64.prefix(200)))")

        // Save the update
        NSLog("[CRDTManager+Projects] Saving project update...")
        try saveProjectUpdate(sdId: sdId, updateBase64: updateBase64)

        NSLog("[CRDTManager+Projects] ✅ Created project \(projectId): \(name)")
        return projectId
    }

    // MARK: - Project Loading

    /// Load projects information from CRDT
    @MainActor
    func loadProjectsInfo(sdId: String) throws -> ProjectsInfo {
        NSLog("[loadProjectsInfo] Called for sdId: \(sdId)")

        guard isInitialized, let bridge = bridge else {
            NSLog("[loadProjectsInfo] ERROR: Bridge not initialized")
            throw CRDTError.bridgeNotInitialized
        }

        // First, ensure the ProjectsDoc is loaded from disk
        try loadProjectsDocFromDisk(sdId: sdId)

        // Call bridge to extract projects
        NSLog("[loadProjectsInfo] Calling extractProjects...")
        guard let result = bridge.invokeMethod("extractProjects", withArguments: [sdId]) else {
            NSLog("[loadProjectsInfo] ERROR: extractProjects returned nil")
            throw CRDTError.parseError("extractProjects returned nil")
        }

        // Check for JS exception
        if let exception = jsContext?.exception {
            NSLog("[loadProjectsInfo] JS Exception: \(exception)")
            jsContext?.exception = nil
        }

        guard let dict = result.toDictionary() as? [String: Any] else {
            NSLog("[loadProjectsInfo] ERROR: extractProjects did not return a dictionary. Result: \(result)")
            throw CRDTError.parseError("extractProjects did not return a dictionary")
        }

        NSLog("[loadProjectsInfo] Got dictionary with keys: \(dict.keys)")

        // Parse the result into ProjectsInfo
        guard let projects = dict["projects"] as? [[String: Any]] else {
            NSLog("[loadProjectsInfo] ERROR: extractProjects did not return projects array. Dict: \(dict)")
            throw CRDTError.parseError("extractProjects did not return projects array")
        }

        NSLog("[loadProjectsInfo] Found \(projects.count) raw projects")
        for (index, proj) in projects.enumerated() {
            NSLog("[loadProjectsInfo] Raw project \(index): id=\(proj["id"] ?? "nil"), name=\(proj["name"] ?? "nil")")
        }

        let projectsInfo = ProjectsInfo(
            projects: projects.compactMap { projectDict in
                parseProjectInfo(from: projectDict, sdId: sdId)
            }
        )

        NSLog("[loadProjectsInfo] Parsed \(projectsInfo.projects.count) projects")
        for proj in projectsInfo.projects {
            NSLog("[loadProjectsInfo] Parsed project: '\(proj.name)' (id: \(proj.id))")
        }

        return projectsInfo
    }

    /// Get the projects directory for a storage directory
    func getProjectsDirectory(sdURL: URL) -> URL {
        return sdURL.appendingPathComponent("projects")
    }

    // MARK: - Helper Methods

    /// Parse project info from dictionary
    private func parseProjectInfo(from dict: [String: Any], sdId: String) -> ProjectInfo? {
        guard let id = dict["id"] as? String,
              let name = dict["name"] as? String,
              let slugPrefix = dict["slugPrefix"] as? String else {
            return nil
        }

        let defaultFolderId = dict["defaultFolderId"] as? String
        let deleted = dict["deleted"] as? Bool ?? false
        let created = dict["created"] as? Int ?? 0
        let modified = dict["modified"] as? Int ?? 0

        // Parse states
        let statesArray = (dict["states"] as? [[String: Any]]) ?? []
        let states = statesArray.compactMap { stateDict -> StateConfig? in
            guard let stateId = stateDict["id"] as? String,
                  let stateName = stateDict["name"] as? String,
                  let color = stateDict["color"] as? String,
                  let isTerminal = stateDict["isTerminal"] as? Bool,
                  let order = stateDict["order"] as? Int else {
                return nil
            }
            return StateConfig(id: stateId, name: stateName, color: color, isTerminal: isTerminal, order: order)
        }

        // Parse types
        let typesArray = (dict["types"] as? [[String: Any]]) ?? []
        let types = typesArray.compactMap { typeDict -> TypeConfig? in
            guard let typeId = typeDict["id"] as? String,
                  let typeName = typeDict["name"] as? String,
                  let order = typeDict["order"] as? Int else {
                return nil
            }
            let icon = typeDict["icon"] as? String
            return TypeConfig(id: typeId, name: typeName, icon: icon, order: order)
        }

        // Parse boards (empty for now)
        let boards: [KanbanBoardConfig] = []

        return ProjectInfo(
            id: id,
            name: name,
            slugPrefix: slugPrefix,
            sdId: sdId,
            defaultFolderId: defaultFolderId,
            deleted: deleted,
            created: Int64(created),
            modified: Int64(modified),
            states: states,
            types: types,
            boards: boards
        )
    }

    // MARK: - Project Update Operations

    /// Update project metadata (name, slugPrefix, defaultFolderId)
    @MainActor
    func updateProject(
        sdId: String,
        projectId: String,
        name: String? = nil,
        slugPrefix: String? = nil,
        defaultFolderId: String? = nil
    ) throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let result = bridge.invokeMethod(
            "updateProject",
            withArguments: [sdId, projectId, name as Any, slugPrefix as Any, defaultFolderId as Any]
        ), let updateBase64 = result.toString(), !updateBase64.isEmpty else {
            throw CRDTError.javaScriptError("updateProject returned nil or empty string")
        }

        if let exception = jsContext?.exception {
            let msg = exception.toString() ?? "unknown"
            jsContext?.exception = nil
            throw CRDTError.javaScriptError(msg)
        }

        try saveProjectUpdate(sdId: sdId, updateBase64: updateBase64)
        NSLog("[CRDTManager+Projects] Updated project \(projectId)")
    }

    /// Add a state to a project
    @MainActor
    func addProjectState(
        sdId: String,
        projectId: String,
        stateId: String,
        name: String,
        color: String,
        isTerminal: Bool,
        order: Int
    ) throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let result = bridge.invokeMethod(
            "addProjectState",
            withArguments: [sdId, projectId, stateId, name, color, isTerminal, order]
        ), let updateBase64 = result.toString(), !updateBase64.isEmpty else {
            throw CRDTError.javaScriptError("addProjectState returned nil or empty string")
        }

        if let exception = jsContext?.exception {
            let msg = exception.toString() ?? "unknown"
            jsContext?.exception = nil
            throw CRDTError.javaScriptError(msg)
        }

        try saveProjectUpdate(sdId: sdId, updateBase64: updateBase64)
        NSLog("[CRDTManager+Projects] Added state \(stateId) to project \(projectId)")
    }

    /// Update a state in a project
    @MainActor
    func updateProjectState(
        sdId: String,
        projectId: String,
        stateId: String,
        name: String? = nil,
        color: String? = nil,
        isTerminal: Bool? = nil,
        order: Int? = nil
    ) throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let result = bridge.invokeMethod(
            "updateProjectState",
            withArguments: [sdId, projectId, stateId, name as Any, color as Any, isTerminal as Any, order as Any]
        ), let updateBase64 = result.toString(), !updateBase64.isEmpty else {
            throw CRDTError.javaScriptError("updateProjectState returned nil or empty string")
        }

        if let exception = jsContext?.exception {
            let msg = exception.toString() ?? "unknown"
            jsContext?.exception = nil
            throw CRDTError.javaScriptError(msg)
        }

        try saveProjectUpdate(sdId: sdId, updateBase64: updateBase64)
        NSLog("[CRDTManager+Projects] Updated state \(stateId) in project \(projectId)")
    }

    /// Remove a state from a project
    @MainActor
    func removeProjectState(sdId: String, projectId: String, stateId: String) throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let result = bridge.invokeMethod(
            "removeProjectState",
            withArguments: [sdId, projectId, stateId]
        ), let updateBase64 = result.toString(), !updateBase64.isEmpty else {
            throw CRDTError.javaScriptError("removeProjectState returned nil or empty string")
        }

        if let exception = jsContext?.exception {
            let msg = exception.toString() ?? "unknown"
            jsContext?.exception = nil
            throw CRDTError.javaScriptError(msg)
        }

        try saveProjectUpdate(sdId: sdId, updateBase64: updateBase64)
        NSLog("[CRDTManager+Projects] Removed state \(stateId) from project \(projectId)")
    }

    /// Add a type to a project
    @MainActor
    func addProjectType(
        sdId: String,
        projectId: String,
        typeId: String,
        name: String,
        icon: String?,
        order: Int
    ) throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let result = bridge.invokeMethod(
            "addProjectType",
            withArguments: [sdId, projectId, typeId, name, icon as Any, order]
        ), let updateBase64 = result.toString(), !updateBase64.isEmpty else {
            throw CRDTError.javaScriptError("addProjectType returned nil or empty string")
        }

        if let exception = jsContext?.exception {
            let msg = exception.toString() ?? "unknown"
            jsContext?.exception = nil
            throw CRDTError.javaScriptError(msg)
        }

        try saveProjectUpdate(sdId: sdId, updateBase64: updateBase64)
        NSLog("[CRDTManager+Projects] Added type \(typeId) to project \(projectId)")
    }

    /// Update a type in a project
    @MainActor
    func updateProjectType(
        sdId: String,
        projectId: String,
        typeId: String,
        name: String? = nil,
        icon: String? = nil,
        order: Int? = nil
    ) throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let result = bridge.invokeMethod(
            "updateProjectType",
            withArguments: [sdId, projectId, typeId, name as Any, icon as Any, order as Any]
        ), let updateBase64 = result.toString(), !updateBase64.isEmpty else {
            throw CRDTError.javaScriptError("updateProjectType returned nil or empty string")
        }

        if let exception = jsContext?.exception {
            let msg = exception.toString() ?? "unknown"
            jsContext?.exception = nil
            throw CRDTError.javaScriptError(msg)
        }

        try saveProjectUpdate(sdId: sdId, updateBase64: updateBase64)
        NSLog("[CRDTManager+Projects] Updated type \(typeId) in project \(projectId)")
    }

    /// Remove a type from a project
    @MainActor
    func removeProjectType(sdId: String, projectId: String, typeId: String) throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let result = bridge.invokeMethod(
            "removeProjectType",
            withArguments: [sdId, projectId, typeId]
        ), let updateBase64 = result.toString(), !updateBase64.isEmpty else {
            throw CRDTError.javaScriptError("removeProjectType returned nil or empty string")
        }

        if let exception = jsContext?.exception {
            let msg = exception.toString() ?? "unknown"
            jsContext?.exception = nil
            throw CRDTError.javaScriptError(msg)
        }

        try saveProjectUpdate(sdId: sdId, updateBase64: updateBase64)
        NSLog("[CRDTManager+Projects] Removed type \(typeId) from project \(projectId)")
    }

    /// Archive (soft delete) a project
    @MainActor
    func archiveProject(sdId: String, projectId: String) throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let result = bridge.invokeMethod(
            "deleteProject",
            withArguments: [sdId, projectId]
        ), let updateBase64 = result.toString(), !updateBase64.isEmpty else {
            throw CRDTError.javaScriptError("deleteProject returned nil or empty string")
        }

        if let exception = jsContext?.exception {
            let msg = exception.toString() ?? "unknown"
            jsContext?.exception = nil
            throw CRDTError.javaScriptError(msg)
        }

        try saveProjectUpdate(sdId: sdId, updateBase64: updateBase64)
        NSLog("[CRDTManager+Projects] Archived project \(projectId)")
    }

    /// Restore an archived project
    @MainActor
    func restoreProject(sdId: String, projectId: String) throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let result = bridge.invokeMethod(
            "restoreProject",
            withArguments: [sdId, projectId]
        ), let updateBase64 = result.toString(), !updateBase64.isEmpty else {
            throw CRDTError.javaScriptError("restoreProject returned nil or empty string")
        }

        if let exception = jsContext?.exception {
            let msg = exception.toString() ?? "unknown"
            jsContext?.exception = nil
            throw CRDTError.javaScriptError(msg)
        }

        try saveProjectUpdate(sdId: sdId, updateBase64: updateBase64)
        NSLog("[CRDTManager+Projects] Restored project \(projectId)")
    }

    // MARK: - ProjectsDoc Loading

    /// Load ProjectsDoc from disk if not already loaded
    /// Creates the doc and applies all log file updates from projects/logs/ directory
    @MainActor
    private func loadProjectsDocFromDisk(sdId: String) throws {
        guard let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        // Get storage directory URL
        guard let sd = storageManager.getDirectory(id: sdId),
              let sdURL = sd.url else {
            throw CRDTError.fileNotFound("Storage directory not found: \(sdId)")
        }

        NSLog("[loadProjectsDocFromDisk] Loading ProjectsDoc for SD: \(sdId)")

        // Create the ProjectsDoc first (this is idempotent - returns existing if already open)
        bridge.invokeMethod("createProjectsDoc", withArguments: [sdId])

        if let exception = jsContext?.exception {
            NSLog("[loadProjectsDocFromDisk] createProjectsDoc exception: \(exception)")
            jsContext?.exception = nil
        }

        // Projects logs are stored in {SD}/projects/logs/
        // with filenames like: {profileId}.{instanceId}.{timestamp}.crdtlog
        let logsDir = sdURL.appendingPathComponent("projects").appendingPathComponent("logs")

        NSLog("[loadProjectsDocFromDisk] Looking for log files in: \(logsDir.path)")

        guard FileManager.default.fileExists(atPath: logsDir.path) else {
            NSLog("[loadProjectsDocFromDisk] No projects/logs directory exists yet (new SD)")
            return
        }

        // List all .crdtlog and .crdtlog.zst files in the directory
        let contents = try FileManager.default.contentsOfDirectory(atPath: logsDir.path)
        let logFiles = contents.filter { $0.hasSuffix(".crdtlog") || $0.hasSuffix(".crdtlog.zst") }
            .sorted() // Sort to ensure consistent order

        NSLog("[loadProjectsDocFromDisk] Found \(logFiles.count) log files")

        guard !logFiles.isEmpty else {
            NSLog("[loadProjectsDocFromDisk] No projects log files found")
            return
        }

        // Apply each log file
        var totalRecords = 0
        for filename in logFiles {
            let logFile = logsDir.appendingPathComponent(filename)
            NSLog("[loadProjectsDocFromDisk] Processing: \(filename)")

            do {
                var logData = try Data(contentsOf: logFile)

                // Check if it's zstd compressed
                if ZstdCompression.isZstdCompressed(logData) {
                    logData = try ZstdCompression.decompress(logData)
                    NSLog("[loadProjectsDocFromDisk] Decompressed \(filename)")
                }

                let logBase64 = logData.base64EncodedString()

                // Apply the log file
                let result = bridge.invokeMethod("applyProjectsLogFile", withArguments: [sdId, logBase64])

                if let exception = jsContext?.exception {
                    NSLog("[loadProjectsDocFromDisk] applyProjectsLogFile exception for \(filename): \(exception)")
                    jsContext?.exception = nil
                }

                if let count = result?.toInt32() {
                    totalRecords += Int(count)
                    NSLog("[loadProjectsDocFromDisk] Applied \(count) records from \(filename)")
                }
            } catch {
                NSLog("[loadProjectsDocFromDisk] Error reading \(filename): \(error)")
                // Continue with other files
            }
        }

        NSLog("[loadProjectsDocFromDisk] Successfully loaded ProjectsDoc from disk (\(totalRecords) total records)")
    }

    // MARK: - Private Helpers

    /// Save a project update to the log file
    /// Uses the desktop-compatible format: projects/logs/{profileId}.{instanceId}.{timestamp}.crdtlog
    private func saveProjectUpdate(sdId: String, updateBase64: String) throws {
        NSLog("[CRDTManager+Projects] saveProjectUpdate called for SD: \(sdId)")

        guard let activeDir = storageManager.activeDirectory,
              let storageURL = activeDir.url else {
            NSLog("[CRDTManager+Projects] ERROR: No active storage directory")
            throw CRDTError.parseError("No active storage directory")
        }

        // Get profile and instance IDs for filename
        let profileId = ProfileID.shared.id
        let instanceId = InstanceID.shared.id

        // Create logs directory if needed
        let logsDir = storageURL.appendingPathComponent("projects").appendingPathComponent("logs")
        if !FileManager.default.fileExists(atPath: logsDir.path) {
            try FileManager.default.createDirectory(at: logsDir, withIntermediateDirectories: true)
        }

        // Find or create current log file using desktop format: {profileId}.{instanceId}.{timestamp}.crdtlog
        let logFile = try getOrCreateProjectsLogFile(in: logsDir, profileId: profileId, instanceId: instanceId)
        NSLog("[CRDTManager+Projects] Log file path: \(logFile.path)")

        // Decode base64
        guard let updateData = Data(base64Encoded: updateBase64) else {
            NSLog("[CRDTManager+Projects] ERROR: Invalid base64")
            throw CRDTError.invalidBase64
        }
        NSLog("[CRDTManager+Projects] Decoded update data: \(updateData.count) bytes")

        // Generate sequence number
        NSLog("[CRDTManager+Projects] Getting sequence number...")
        let sequence = ActivityLogger.shared.getNextSequenceNumber(itemType: .project, itemId: sdId)
        NSLog("[CRDTManager+Projects] Sequence number: \(sequence)")

        // Open file for appending (getOrCreateProjectsLogFile handles header creation)
        let fileHandle = try FileHandle(forUpdating: logFile)
        try fileHandle.seekToEnd()

        // Build record
        var record = Data()

        let timestamp = UInt64(Date().timeIntervalSince1970 * 1000)
        var timestampBigEndian = timestamp.bigEndian

        var payload = Data()
        payload.append(Data(bytes: &timestampBigEndian, count: 8))

        // Encode sequence as varint
        var seq: UInt = UInt(sequence)
        repeat {
            var byte = UInt8(seq & 0x7F)
            seq >>= 7
            if seq != 0 {
                byte |= 0x80
            }
            payload.append(byte)
        } while seq != 0

        payload.append(updateData)

        // Encode payload length as varint
        var length: UInt = UInt(payload.count)
        repeat {
            var byte = UInt8(length & 0x7F)
            length >>= 7
            if length != 0 {
                byte |= 0x80
            }
            record.append(byte)
        } while length != 0

        record.append(payload)

        NSLog("[CRDTManager+Projects] Writing record (\(record.count) bytes)...")
        try fileHandle.write(contentsOf: record)
        try fileHandle.close()
        NSLog("[CRDTManager+Projects] Wrote and closed log file")

        // Record activity
        ActivityLogger.shared.recordActivity(itemType: .project, itemId: sdId, sequenceNumber: sequence)

        NSLog("[CRDTManager+Projects] ✅ Saved project update to log file (sequence: \(sequence))")
    }

    /// Get or create a log file for projects using desktop-compatible format
    /// Returns existing log file for this instance or creates new one
    private func getOrCreateProjectsLogFile(in logsDir: URL, profileId: String, instanceId: String) throws -> URL {
        // Look for existing log file from this instance
        let prefix = "\(profileId).\(instanceId)."
        let contents = try FileManager.default.contentsOfDirectory(atPath: logsDir.path)
        let existingFile = contents
            .filter { $0.hasPrefix(prefix) && $0.hasSuffix(".crdtlog") }
            .sorted()
            .last

        if let existingFile = existingFile {
            return logsDir.appendingPathComponent(existingFile)
        }

        // Create new log file with timestamp
        let timestamp = Int64(Date().timeIntervalSince1970 * 1000)
        let filename = "\(profileId).\(instanceId).\(timestamp).crdtlog"
        let logFile = logsDir.appendingPathComponent(filename)

        // Create file with header
        FileManager.default.createFile(atPath: logFile.path, contents: nil)
        let fileHandle = try FileHandle(forWritingTo: logFile)

        var header = Data()
        let magic: UInt32 = 0x4E434C47 // "NCLG"
        var magicBigEndian = magic.bigEndian
        header.append(Data(bytes: &magicBigEndian, count: 4))
        header.append(0x01) // version
        try fileHandle.write(contentsOf: header)
        try fileHandle.close()

        NSLog("[CRDTManager+Projects] Created new log file: \(filename)")
        return logFile
    }

}
