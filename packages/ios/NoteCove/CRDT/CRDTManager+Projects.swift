import Foundation

/// State configuration for project creation
struct ProjectStateConfig {
    let id: String
    let name: String
    let color: String
    let isTerminal: Bool
    let sortOrder: Int
}

/// Type configuration for project creation
struct ProjectTypeConfig {
    let id: String
    let name: String
    let icon: String?
    let sortOrder: Int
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

    func createProject(
        sdId: String,
        name: String,
        slugPrefix: String,
        description: String? = nil,
        defaultFolderId: String? = nil,
        states: [ProjectStateConfig]? = nil,
        types: [ProjectTypeConfig]? = nil
    ) async throws -> String {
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
            ProjectStateConfig(id: "todo", name: "To Do", color: "#6B7280", isTerminal: false, sortOrder: 0),
            ProjectStateConfig(id: "in-progress", name: "In Progress", color: "#3B82F6", isTerminal: false, sortOrder: 1),
            ProjectStateConfig(id: "done", name: "Done", color: "#10B981", isTerminal: true, sortOrder: 2)
        ]

        // Use provided types or defaults
        let typesList = types ?? [
            ProjectTypeConfig(id: "feature", name: "Feature", icon: "feature", sortOrder: 0),
            ProjectTypeConfig(id: "bug", name: "Bug", icon: "bug", sortOrder: 1),
            ProjectTypeConfig(id: "chore", name: "Chore", icon: "chore", sortOrder: 2)
        ]

        // Convert states to array of dictionaries for JavaScript
        let statesArray = statesList.map { state in
            return [
                "id": state.id,
                "name": state.name,
                "color": state.color,
                "isTerminal": state.isTerminal,
                "order": state.sortOrder
            ] as [String: Any]
        }

        // Convert types to array of dictionaries for JavaScript
        let typesArray = typesList.map { type in
            var typeDict: [String: Any] = [
                "id": type.id,
                "name": type.name,
                "order": type.sortOrder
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

        // Ensure the ProjectsDoc is open for this SD before calling createProject.
        // The JS createProject returns "ERROR:ProjectsDoc for SD xxx is not open"
        // if createProjectsDoc hasn't been called yet — calling it here is idempotent
        // (a no-op if already open) and prevents a silent data loss race condition
        // where the user creates a project before fullSync has initialized the doc.
        log("Ensuring ProjectsDoc is open for sdId=\(sdId)")
        bridge.invokeMethod("createProjectsDoc", withArguments: [sdId])
        if let exception = jsContext?.exception {
            log("createProjectsDoc exception (non-fatal): \(exception.toString() ?? "unknown")")
            jsContext?.exception = nil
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
                description as Any,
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

        // The JS bridge returns "ERROR:..." strings when it encounters an error condition
        // rather than throwing a JS exception. Detect these and surface them as Swift errors
        // so the caller sees a real failure instead of saving corrupt data to disk.
        if updateBase64.hasPrefix("ERROR:") {
            let msg = String(updateBase64.dropFirst("ERROR:".count))
            log("ERROR: JS returned error string: \(msg)")
            NSLog("[CRDTManager+Projects] JS createProject error: %@", msg)
            throw CRDTError.javaScriptError(msg)
        }

        log("Got update from bridge, length: \(updateBase64.count)")
        log("Update first 200 chars: \(String(updateBase64.prefix(200)))")

        // Save the update
        NSLog("[CRDTManager+Projects] Saving project update...")
        try await saveProjectUpdate(sdId: sdId, updateBase64: updateBase64)

        NSLog("[CRDTManager+Projects] ✅ Created project \(projectId): \(name)")
        return projectId
    }

    /// Create a project with a Kanban board (convenience for creating board at project creation time)

    func createProjectWithBoard(
        sdId: String,
        name: String,
        slugPrefix: String,
        description: String? = nil,
        boardName: String,
        boardType: String,
        defaultFolderId: String? = nil,
        states: [ProjectStateConfig]? = nil,
        types: [ProjectTypeConfig]? = nil
    ) async throws -> String {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        // Generate project ID
        guard let idResult = bridge.invokeMethod("generateNoteId", withArguments: []),
              let projectId = idResult.toString(), !projectId.isEmpty else {
            throw CRDTError.javaScriptError("Failed to generate project ID")
        }

        // Use provided states or defaults
        let statesList = states ?? [
            ProjectStateConfig(id: "todo", name: "To Do", color: "#6B7280", isTerminal: false, sortOrder: 0),
            ProjectStateConfig(id: "in-progress", name: "In Progress", color: "#3B82F6", isTerminal: false, sortOrder: 1),
            ProjectStateConfig(id: "done", name: "Done", color: "#10B981", isTerminal: true, sortOrder: 2)
        ]

        let typesList = types ?? [
            ProjectTypeConfig(id: "feature", name: "Feature", icon: "feature", sortOrder: 0),
            ProjectTypeConfig(id: "bug", name: "Bug", icon: "bug", sortOrder: 1),
            ProjectTypeConfig(id: "chore", name: "Chore", icon: "chore", sortOrder: 2)
        ]

        let statesArray = statesList.map { state in
            return [
                "id": state.id, "name": state.name, "color": state.color,
                "isTerminal": state.isTerminal, "order": state.sortOrder
            ] as [String: Any]
        }

        let typesArray = typesList.map { type in
            var typeDict: [String: Any] = ["id": type.id, "name": type.name, "order": type.sortOrder]
            typeDict["icon"] = type.icon ?? NSNull()
            return typeDict
        }

        // Generate board ID and build board with columns matching states
        guard let boardIdResult = bridge.invokeMethod("generateNoteId", withArguments: []),
              let boardId = boardIdResult.toString(), !boardId.isEmpty else {
            throw CRDTError.javaScriptError("Failed to generate board ID")
        }

        let columnsArray: [[String: Any]] = statesList.map { state in
            guard let colIdResult = bridge.invokeMethod("generateNoteId", withArguments: []),
                  let colId = colIdResult.toString(), !colId.isEmpty else {
                return [
                    "id": Base32IdGenerator.generate(), "name": state.name, "stateId": state.id,
                    "filter": NSNull(), "color": state.color, "order": state.sortOrder
                ] as [String: Any]
            }
            return [
                "id": colId, "name": state.name, "stateId": state.id,
                "filter": NSNull(), "color": state.color, "order": state.sortOrder
            ] as [String: Any]
        }

        let boardsArray: [[String: Any]] = [[
            "id": boardId,
            "name": boardName,
            "boardType": boardType,
            "columns": columnsArray
        ]]

        // Ensure the ProjectsDoc is open (idempotent — no-op if already open)
        bridge.invokeMethod("createProjectsDoc", withArguments: [sdId])
        jsContext?.exception = nil

        guard let result = bridge.invokeMethod(
            "createProject",
            withArguments: [sdId, projectId, name, slugPrefix, description as Any, defaultFolderId as Any, statesArray, typesArray, boardsArray]
        ) else {
            throw CRDTError.parseError("createProject returned nil")
        }

        if let exception = jsContext?.exception {
            let msg = exception.toString() ?? "unknown"
            jsContext?.exception = nil
            throw CRDTError.javaScriptError(msg)
        }

        guard let updateBase64 = result.toString(), !updateBase64.isEmpty, updateBase64 != "undefined" else {
            throw CRDTError.parseError("createProject did not return valid string")
        }

        if updateBase64.hasPrefix("ERROR:") {
            throw CRDTError.javaScriptError(String(updateBase64.dropFirst("ERROR:".count)))
        }

        try await saveProjectUpdate(sdId: sdId, updateBase64: updateBase64)
        NSLog("[CRDTManager+Projects] ✅ Created project with board \(projectId): \(name)")
        return projectId
    }

    // MARK: - Project Loading

    /// Load projects information from CRDT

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
        let purged = dict["purged"] as? Bool ?? false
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
            return StateConfig(id: stateId, name: stateName, color: color, isTerminal: isTerminal, sortOrder: order)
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
            return TypeConfig(id: typeId, name: typeName, icon: icon, sortOrder: order)
        }

        // Parse boards
        let boardsArray = (dict["boards"] as? [[String: Any]]) ?? []
        let boards = boardsArray.compactMap { boardDict -> KanbanBoardConfig? in
            guard let boardId = boardDict["id"] as? String,
                  let boardName = boardDict["name"] as? String else {
                return nil
            }
            let boardType = boardDict["boardType"] as? String ?? "state-based"

            let columnsArray = (boardDict["columns"] as? [[String: Any]]) ?? []
            let columns = columnsArray.compactMap { colDict -> KanbanColumnConfig? in
                guard let colId = colDict["id"] as? String,
                      let colName = colDict["name"] as? String,
                      let colOrder = colDict["order"] as? Int else {
                    return nil
                }
                return KanbanColumnConfig(
                    id: colId,
                    name: colName,
                    stateId: colDict["stateId"] as? String,
                    filter: colDict["filter"] as? String,
                    color: colDict["color"] as? String,
                    sortOrder: colOrder,
                    sort: colDict["sort"] as? String
                )
            }

            return KanbanBoardConfig(id: boardId, name: boardName, boardType: boardType, columns: columns)
        }

        let description = dict["description"] as? String

        let order = dict["order"] as? Int ?? 0

        return ProjectInfo(
            id: id,
            name: name,
            slugPrefix: slugPrefix,
            sdId: sdId,
            description: description,
            defaultFolderId: defaultFolderId,
            deleted: deleted,
            purged: purged,
            created: Int64(created),
            modified: Int64(modified),
            order: order,
            states: states,
            types: types,
            boards: boards
        )
    }

    // MARK: - Project Update Operations

    /// Update project metadata (name, slugPrefix, description, defaultFolderId)
    ///
    /// Note: Due to JSCore limitations (no way to pass `undefined`), all parameters
    /// are sent to the bridge. The bridge uses `!== undefined` for description/defaultFolderId,
    /// so `null` will be treated as a value to set. Pass the current value to avoid clearing fields.

    func updateProject(
        sdId: String,
        projectId: String,
        name: String? = nil,
        slugPrefix: String? = nil,
        description: String? = nil,
        defaultFolderId: String? = nil
    ) async throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let result = bridge.invokeMethod(
            "updateProject",
            withArguments: [sdId, projectId, name as Any, slugPrefix as Any, description as Any, defaultFolderId as Any]
        ), let updateBase64 = result.toString(), !updateBase64.isEmpty else {
            throw CRDTError.javaScriptError("updateProject returned nil or empty string")
        }

        if let exception = jsContext?.exception {
            let msg = exception.toString() ?? "unknown"
            jsContext?.exception = nil
            throw CRDTError.javaScriptError(msg)
        }

        try await saveProjectUpdate(sdId: sdId, updateBase64: updateBase64)
        NSLog("[CRDTManager+Projects] Updated project \(projectId)")
    }

    /// Add a state to a project

    func addProjectState(
        sdId: String,
        projectId: String,
        stateId: String,
        name: String,
        color: String,
        isTerminal: Bool,
        order: Int
    ) async throws {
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

        try await saveProjectUpdate(sdId: sdId, updateBase64: updateBase64)
        NSLog("[CRDTManager+Projects] Added state \(stateId) to project \(projectId)")
    }

    /// Update a state in a project

    func updateProjectState(
        sdId: String,
        projectId: String,
        stateId: String,
        name: String? = nil,
        color: String? = nil,
        isTerminal: Bool? = nil,
        order: Int? = nil
    ) async throws {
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

        try await saveProjectUpdate(sdId: sdId, updateBase64: updateBase64)
        NSLog("[CRDTManager+Projects] Updated state \(stateId) in project \(projectId)")
    }

    /// Remove a state from a project

    func removeProjectState(sdId: String, projectId: String, stateId: String) async throws {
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

        try await saveProjectUpdate(sdId: sdId, updateBase64: updateBase64)
        NSLog("[CRDTManager+Projects] Removed state \(stateId) from project \(projectId)")
    }

    /// Add a type to a project

    func addProjectType(
        sdId: String,
        projectId: String,
        typeId: String,
        name: String,
        icon: String?,
        order: Int
    ) async throws {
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

        try await saveProjectUpdate(sdId: sdId, updateBase64: updateBase64)
        NSLog("[CRDTManager+Projects] Added type \(typeId) to project \(projectId)")
    }

    /// Update a type in a project

    func updateProjectType(
        sdId: String,
        projectId: String,
        typeId: String,
        name: String? = nil,
        icon: String? = nil,
        order: Int? = nil
    ) async throws {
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

        try await saveProjectUpdate(sdId: sdId, updateBase64: updateBase64)
        NSLog("[CRDTManager+Projects] Updated type \(typeId) in project \(projectId)")
    }

    /// Remove a type from a project

    func removeProjectType(sdId: String, projectId: String, typeId: String) async throws {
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

        try await saveProjectUpdate(sdId: sdId, updateBase64: updateBase64)
        NSLog("[CRDTManager+Projects] Removed type \(typeId) from project \(projectId)")
    }

    // MARK: - Board CRUD Operations

    /// Add a board to a project

    func addBoard(
        sdId: String,
        projectId: String,
        board: KanbanBoardConfig
    ) async throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        let boardDict: [String: Any] = [
            "id": board.id,
            "name": board.name,
            "boardType": board.boardType,
            "columns": board.columns.map { col in
                var colDict: [String: Any] = [
                    "id": col.id,
                    "name": col.name,
                    "order": col.sortOrder
                ]
                if let stateId = col.stateId { colDict["stateId"] = stateId }
                if let filter = col.filter { colDict["filter"] = filter }
                if let color = col.color { colDict["color"] = color }
                if let sort = col.sort { colDict["sort"] = sort }
                return colDict
            }
        ]

        guard let result = bridge.invokeMethod(
            "addBoard",
            withArguments: [sdId, projectId, boardDict]
        ), let updateBase64 = result.toString(), !updateBase64.isEmpty else {
            throw CRDTError.javaScriptError("addBoard returned nil or empty string")
        }

        if let exception = jsContext?.exception {
            let msg = exception.toString() ?? "unknown"
            jsContext?.exception = nil
            throw CRDTError.javaScriptError(msg)
        }

        try await saveProjectUpdate(sdId: sdId, updateBase64: updateBase64)
        NSLog("[CRDTManager+Projects] Added board \(board.id) to project \(projectId)")
    }

    /// Update a board's metadata (name, boardType)

    func updateBoard(
        sdId: String,
        projectId: String,
        boardId: String,
        name: String? = nil,
        boardType: String? = nil
    ) async throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        var updates: [String: Any] = [:]
        if let name = name { updates["name"] = name }
        if let boardType = boardType { updates["boardType"] = boardType }

        guard let result = bridge.invokeMethod(
            "updateBoard",
            withArguments: [sdId, projectId, boardId, updates]
        ), let updateBase64 = result.toString(), !updateBase64.isEmpty else {
            throw CRDTError.javaScriptError("updateBoard returned nil or empty string")
        }

        if let exception = jsContext?.exception {
            let msg = exception.toString() ?? "unknown"
            jsContext?.exception = nil
            throw CRDTError.javaScriptError(msg)
        }

        try await saveProjectUpdate(sdId: sdId, updateBase64: updateBase64)
        NSLog("[CRDTManager+Projects] Updated board \(boardId) in project \(projectId)")
    }

    /// Remove a board from a project

    func removeBoard(sdId: String, projectId: String, boardId: String) async throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let result = bridge.invokeMethod(
            "removeBoard",
            withArguments: [sdId, projectId, boardId]
        ), let updateBase64 = result.toString(), !updateBase64.isEmpty else {
            throw CRDTError.javaScriptError("removeBoard returned nil or empty string")
        }

        if let exception = jsContext?.exception {
            let msg = exception.toString() ?? "unknown"
            jsContext?.exception = nil
            throw CRDTError.javaScriptError(msg)
        }

        try await saveProjectUpdate(sdId: sdId, updateBase64: updateBase64)
        NSLog("[CRDTManager+Projects] Removed board \(boardId) from project \(projectId)")
    }

    // MARK: - Column CRUD Operations

    /// Add a column to a board

    func addBoardColumn(
        sdId: String,
        projectId: String,
        boardId: String,
        column: KanbanColumnConfig
    ) async throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        var colDict: [String: Any] = [
            "id": column.id,
            "name": column.name,
            "order": column.sortOrder
        ]
        if let stateId = column.stateId { colDict["stateId"] = stateId }
        if let filter = column.filter { colDict["filter"] = filter }
        if let color = column.color { colDict["color"] = color }
        if let sort = column.sort { colDict["sort"] = sort }

        guard let result = bridge.invokeMethod(
            "addBoardColumn",
            withArguments: [sdId, projectId, boardId, colDict]
        ), let updateBase64 = result.toString(), !updateBase64.isEmpty else {
            throw CRDTError.javaScriptError("addBoardColumn returned nil or empty string")
        }

        if let exception = jsContext?.exception {
            let msg = exception.toString() ?? "unknown"
            jsContext?.exception = nil
            throw CRDTError.javaScriptError(msg)
        }

        try await saveProjectUpdate(sdId: sdId, updateBase64: updateBase64)
        NSLog("[CRDTManager+Projects] Added column \(column.id) to board \(boardId)")
    }

    /// Update a column in a board

    func updateBoardColumn(
        sdId: String,
        projectId: String,
        boardId: String,
        columnId: String,
        name: String? = nil,
        stateId: String? = nil,
        filter: String? = nil,
        color: String? = nil,
        order: Int? = nil,
        sort: String? = nil
    ) async throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        var updates: [String: Any] = [:]
        if let name = name { updates["name"] = name }
        if let stateId = stateId { updates["stateId"] = stateId }
        if let filter = filter { updates["filter"] = filter }
        if let color = color { updates["color"] = color }
        if let order = order { updates["order"] = order }
        // "" clears the sort; nil leaves it alone
        if let sort = sort { updates["sort"] = sort }

        guard let result = bridge.invokeMethod(
            "updateBoardColumn",
            withArguments: [sdId, projectId, boardId, columnId, updates]
        ), let updateBase64 = result.toString(), !updateBase64.isEmpty else {
            throw CRDTError.javaScriptError("updateBoardColumn returned nil or empty string")
        }

        if let exception = jsContext?.exception {
            let msg = exception.toString() ?? "unknown"
            jsContext?.exception = nil
            throw CRDTError.javaScriptError(msg)
        }

        try await saveProjectUpdate(sdId: sdId, updateBase64: updateBase64)
        NSLog("[CRDTManager+Projects] Updated column \(columnId) in board \(boardId)")
    }

    /// Remove a column from a board

    func removeBoardColumn(sdId: String, projectId: String, boardId: String, columnId: String) async throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let result = bridge.invokeMethod(
            "removeBoardColumn",
            withArguments: [sdId, projectId, boardId, columnId]
        ), let updateBase64 = result.toString(), !updateBase64.isEmpty else {
            throw CRDTError.javaScriptError("removeBoardColumn returned nil or empty string")
        }

        if let exception = jsContext?.exception {
            let msg = exception.toString() ?? "unknown"
            jsContext?.exception = nil
            throw CRDTError.javaScriptError(msg)
        }

        try await saveProjectUpdate(sdId: sdId, updateBase64: updateBase64)
        NSLog("[CRDTManager+Projects] Removed column \(columnId) from board \(boardId)")
    }

    /// Reorder columns in a board

    func reorderBoardColumns(sdId: String, projectId: String, boardId: String, columnIds: [String]) async throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let result = bridge.invokeMethod(
            "reorderBoardColumns",
            withArguments: [sdId, projectId, boardId, columnIds]
        ), let updateBase64 = result.toString(), !updateBase64.isEmpty else {
            throw CRDTError.javaScriptError("reorderBoardColumns returned nil or empty string")
        }

        if let exception = jsContext?.exception {
            let msg = exception.toString() ?? "unknown"
            jsContext?.exception = nil
            throw CRDTError.javaScriptError(msg)
        }

        try await saveProjectUpdate(sdId: sdId, updateBase64: updateBase64)
        NSLog("[CRDTManager+Projects] Reordered columns in board \(boardId)")
    }

    /// Archive (soft delete) a project

    func archiveProject(sdId: String, projectId: String) async throws {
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

        try await saveProjectUpdate(sdId: sdId, updateBase64: updateBase64)
        NSLog("[CRDTManager+Projects] Archived project \(projectId)")
    }

    /// Restore an archived project

    func restoreProject(sdId: String, projectId: String) async throws {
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

        try await saveProjectUpdate(sdId: sdId, updateBase64: updateBase64)
        NSLog("[CRDTManager+Projects] Restored project \(projectId)")
    }

    /// Purge a project: permanently delete all its tasks and mark project as purged in CRDT

    func purgeProject(sdId: String, projectId: String) async throws -> Int {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        let taskIds = try await MainActor.run { try DatabaseManager.shared.getTaskIdsForProject(projectId: projectId) }
        NSLog("[CRDTManager+Projects] Purging project \(projectId): \(taskIds.count) tasks to permanently delete")

        for taskId in taskIds {
            do {
                try await permanentlyDeleteTask(taskId: taskId, sdId: sdId)
            } catch {
                NSLog("[CRDTManager+Projects] Failed to permanently delete task \(taskId) during purge: \(error)")
            }
        }

        guard let result = bridge.invokeMethod(
            "purgeProject",
            withArguments: [sdId, projectId]
        ), let updateBase64 = result.toString(), !updateBase64.isEmpty else {
            throw CRDTError.javaScriptError("purgeProject returned nil or empty string")
        }

        if let exception = jsContext?.exception {
            let msg = exception.toString() ?? "unknown"
            jsContext?.exception = nil
            throw CRDTError.javaScriptError(msg)
        }

        try await saveProjectUpdate(sdId: sdId, updateBase64: updateBase64)
        try await MainActor.run { try DatabaseManager.shared.hardDeleteProject(id: projectId) }

        NSLog("[CRDTManager+Projects] Purged project \(projectId): \(taskIds.count) tasks permanently deleted")
        return taskIds.count
    }

    // MARK: - Vector Clock and State

    /// Get the vector clock for the projects document
    /// - Parameter sdId: The storage directory ID
    /// - Returns: Vector clock JSON string, or nil if not tracked
    func getProjectsVectorClock(sdId: String) -> String? {
        guard isInitialized, let bridge = bridge else { return nil }
        guard let result = bridge.invokeMethod("getProjectsVectorClock", withArguments: [sdId]),
              let clockJson = result.toString(),
              clockJson != "{}" else {
            return nil
        }
        return clockJson
    }

    /// Get the projects state as base64
    /// - Parameter sdId: The storage directory ID
    /// - Returns: Base64-encoded projects state, or nil if not open
    func getProjectsStateBase64(sdId: String) -> String? {
        guard isInitialized, let bridge = bridge else { return nil }
        guard let result = bridge.invokeMethod("getProjectsState", withArguments: [sdId]),
              let stateBase64 = result.toString(),
              !stateBase64.isEmpty,
              stateBase64 != "undefined" else {
            return nil
        }
        return stateBase64
    }

    // MARK: - ProjectsDoc Loading

    /// Load ProjectsDoc from disk if not already loaded
    /// Creates the doc and applies all log file updates from projects/logs/ directory

    private func loadProjectsDocFromDisk(sdId: String) throws {
        guard let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        // Get storage directory URL
        guard let sd = storageManager.getConcurrentDirectory(id: sdId),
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

                guard !logData.isEmpty else {
                    NSLog("[loadProjectsDocFromDisk] Skipping empty log file: \(filename)")
                    continue
                }

                let logBase64 = logData.base64EncodedString()

                // Apply the log file (pass filename for vector clock tracking)
                let result = bridge.invokeMethod("applyProjectsLogFile", withArguments: [sdId, logBase64, filename])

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

    /// Save a project update to the log file using the JS bridge for binary format encoding.
    /// Uses the same appendToLogFile/createNewLogFile path as folders, notes, and tasks.
    /// Directory format: projects/logs/{profileId}.{instanceId}.{timestamp}.crdtlog
    private func saveProjectUpdate(sdId: String, updateBase64: String) async throws {
        NSLog("[CRDTManager+Projects] saveProjectUpdate called for SD: \(sdId)")

        guard isInitialized, bridge != nil else {
            throw CRDTError.bridgeNotInitialized
        }

        // Guard: JS bridge functions return "ERROR:..." strings on failure instead of throwing.
        // Catch early here so the error context includes the SD ID.
        if updateBase64.hasPrefix("ERROR:") {
            throw CRDTError.javaScriptError(String(updateBase64.dropFirst("ERROR:".count)))
        }

        guard let storageURL = resolveSDURL(sdId: sdId) else {
            NSLog("[CRDTManager+Projects] ERROR: Storage directory not found: \(sdId)")
            throw CRDTError.fileNotFound("Storage directory not found: \(sdId)")
        }

        let profileId = ProfileID.sharedForCRDT!.id
        let instanceId = InstanceID.sharedForCRDT!.id
        let timestamp = Int(Date().timeIntervalSince1970 * 1000)

        // Create logs directory if needed
        let logsDir = storageURL.appendingPathComponent("projects").appendingPathComponent("logs")
        try FileManager.default.createDirectory(at: logsDir, withIntermediateDirectories: true)

        // Generate sequence number on @MainActor (ActivityLogger is @MainActor)
        let sequence = await MainActor.run { ActivityLogger.shared.getNextSequenceNumber(itemType: .project, itemId: "0") }
        NSLog("[CRDTManager+Projects] Sequence number: \(sequence)")

        // Try to find an existing appendable log file, or create a new one
        if let appendableFile = try findAppendableLogFile(in: logsDir, profileId: profileId, instanceId: instanceId) {
            try appendToLogFile(
                at: appendableFile,
                updateBase64: updateBase64,
                timestamp: timestamp,
                sequence: sequence
            )
        } else {
            try createNewLogFile(
                in: logsDir,
                profileId: profileId,
                instanceId: instanceId,
                timestamp: timestamp,
                updateBase64: updateBase64,
                sequence: sequence
            )

            // Compress any finished log files (rotation)
            compressFinishedLogFiles(in: logsDir, profileId: profileId, instanceId: instanceId)
        }

        // Record activity — fire-and-forget on @MainActor
        let capturedSequence = sequence
        Task { @MainActor in
            ActivityLogger.shared.recordActivity(itemType: .project, itemId: "0", sequenceNumber: capturedSequence)
        }

        NSLog("[CRDTManager+Projects] ✅ Saved project update to log file (sequence: \(sequence))")
    }

}
