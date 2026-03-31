import Foundation

/// Bridge for project operations — Views call this instead of CRDTManager directly.
/// See ADR/architecture/data-flow.md: UI writes go through middle layer (bridges).
@MainActor
final class ProjectDataBridge {
    static let shared = ProjectDataBridge()
    private init() {}

    // MARK: - Initialization

    func initialize() async throws {
        try await CRDTManager.shared.initialize()
    }

    var isInitialized: Bool {
        CRDTManager.shared.isInitialized
    }

    // MARK: - Project CRUD

    @discardableResult
    func createProject(sdId: String, name: String, slugPrefix: String, description: String? = nil, defaultFolderId: String? = nil, states: [ProjectStateConfig]? = nil, types: [ProjectTypeConfig]? = nil) async throws -> String {
        try await CRDTManager.shared.createProject(sdId: sdId, name: name, slugPrefix: slugPrefix, description: description, defaultFolderId: defaultFolderId, states: states, types: types)
    }

    @discardableResult
    func createProjectWithBoard(sdId: String, name: String, slugPrefix: String, description: String? = nil, boardName: String, boardType: String, defaultFolderId: String? = nil, states: [ProjectStateConfig]? = nil, types: [ProjectTypeConfig]? = nil) async throws -> String {
        try await CRDTManager.shared.createProjectWithBoard(sdId: sdId, name: name, slugPrefix: slugPrefix, description: description, boardName: boardName, boardType: boardType, defaultFolderId: defaultFolderId, states: states, types: types)
    }

    func updateProject(sdId: String, projectId: String, name: String? = nil, slugPrefix: String? = nil, description: String? = nil, defaultFolderId: String? = nil) async throws {
        try await CRDTManager.shared.updateProject(sdId: sdId, projectId: projectId, name: name, slugPrefix: slugPrefix, description: description, defaultFolderId: defaultFolderId)
    }

    func archiveProject(sdId: String, projectId: String) async throws {
        try await CRDTManager.shared.archiveProject(sdId: sdId, projectId: projectId)
    }

    func restoreProject(sdId: String, projectId: String) async throws {
        try await CRDTManager.shared.restoreProject(sdId: sdId, projectId: projectId)
    }

    @discardableResult
    func purgeProject(sdId: String, projectId: String) async throws -> Int {
        try await CRDTManager.shared.purgeProject(sdId: sdId, projectId: projectId)
    }

    // MARK: - Project States

    func addProjectState(sdId: String, projectId: String, stateId: String, name: String, color: String, isTerminal: Bool, order: Int) async throws {
        try await CRDTManager.shared.addProjectState(sdId: sdId, projectId: projectId, stateId: stateId, name: name, color: color, isTerminal: isTerminal, order: order)
    }

    func updateProjectState(sdId: String, projectId: String, stateId: String, name: String? = nil, color: String? = nil, isTerminal: Bool? = nil, order: Int? = nil) async throws {
        try await CRDTManager.shared.updateProjectState(sdId: sdId, projectId: projectId, stateId: stateId, name: name, color: color, isTerminal: isTerminal, order: order)
    }

    func removeProjectState(sdId: String, projectId: String, stateId: String) async throws {
        try await CRDTManager.shared.removeProjectState(sdId: sdId, projectId: projectId, stateId: stateId)
    }

    // MARK: - Project Types

    func addProjectType(sdId: String, projectId: String, typeId: String, name: String, icon: String?, order: Int) async throws {
        try await CRDTManager.shared.addProjectType(sdId: sdId, projectId: projectId, typeId: typeId, name: name, icon: icon, order: order)
    }

    func updateProjectType(sdId: String, projectId: String, typeId: String, name: String? = nil, icon: String? = nil, order: Int? = nil) async throws {
        try await CRDTManager.shared.updateProjectType(sdId: sdId, projectId: projectId, typeId: typeId, name: name, icon: icon, order: order)
    }

    func removeProjectType(sdId: String, projectId: String, typeId: String) async throws {
        try await CRDTManager.shared.removeProjectType(sdId: sdId, projectId: projectId, typeId: typeId)
    }
}
