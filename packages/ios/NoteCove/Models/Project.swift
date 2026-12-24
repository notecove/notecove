import Foundation

// MARK: - CRDT Bridge Types

/// Collection of projects from CRDT
struct ProjectsInfo {
    let projects: [ProjectInfo]
}

/// Project metadata from CRDT (matches TypeScript ProjectsInfo interface)
struct ProjectInfo: Identifiable, Codable {
    let id: String
    let name: String
    let slugPrefix: String
    let sdId: String
    let description: String?
    let defaultFolderId: String?
    let deleted: Bool
    let purged: Bool
    let created: Int64  // Unix timestamp in ms
    let modified: Int64  // Unix timestamp in ms
    let order: Int
    let states: [StateConfig]
    let types: [TypeConfig]
    let boards: [KanbanBoardConfig]
}

/// State configuration for a project
struct StateConfig: Identifiable, Codable, Hashable {
    let id: String
    let name: String
    let color: String
    let isTerminal: Bool
    let sortOrder: Int
}

/// Task type configuration for a project
struct TypeConfig: Identifiable, Codable, Hashable {
    let id: String
    let name: String
    let icon: String?
    let sortOrder: Int
}

/// Kanban board configuration
struct KanbanBoardConfig: Identifiable, Codable, Hashable {
    let id: String
    let name: String
    let boardType: String
    let columns: [KanbanColumnConfig]
}

/// Kanban column configuration
struct KanbanColumnConfig: Identifiable, Codable, Hashable {
    let id: String
    let name: String
    let stateId: String?
    let filter: String?
    let color: String?
    let sortOrder: Int
    /// JSON column sort (GH #54): `{"criteria":[{key,direction,tagPrefix?,tagMode?}]}`; nil = manual order
    var sort: String? = nil
}

// MARK: - Project Model

/// Represents a project in the database cache
struct Project: Identifiable, Hashable, Equatable {
    let id: String
    var sdId: String
    var name: String
    var slugPrefix: String
    var description: String?
    var defaultFolderId: String?
    var deleted: Bool
    var purged: Bool
    var createdAt: Date
    var modifiedAt: Date

    /// Display order in the sidebar (lower = higher in list)
    var order: Int

    // Denormalized relationships for UI performance
    var states: [StateConfig]
    var types: [TypeConfig]
    var boards: [KanbanBoardConfig]

    // MARK: - Initialization

    /// Standard initializer
    init(
        id: String,
        sdId: String,
        name: String,
        slugPrefix: String,
        description: String? = nil,
        defaultFolderId: String? = nil,
        deleted: Bool = false,
        purged: Bool = false,
        createdAt: Date,
        modifiedAt: Date,
        order: Int = 0,
        states: [StateConfig] = [],
        types: [TypeConfig] = [],
        boards: [KanbanBoardConfig] = []
    ) {
        self.id = id
        self.sdId = sdId
        self.name = name
        self.slugPrefix = slugPrefix
        self.description = description
        self.defaultFolderId = defaultFolderId
        self.deleted = deleted
        self.purged = purged
        self.createdAt = createdAt
        self.modifiedAt = modifiedAt
        self.order = order
        self.states = states
        self.types = types
        self.boards = boards
    }

    // MARK: - Hashable

    func hash(into hasher: inout Hasher) {
        hasher.combine(id)
    }

    static func == (lhs: Project, rhs: Project) -> Bool {
        lhs.id == rhs.id
    }
}

// MARK: - Database Row Conversion

extension Project {
    /// Initialize from database row (GRDB)
    init(row: [String: Any]) {
        self.id = row["id"] as? String ?? ""
        self.sdId = row["sd_id"] as? String ?? ""
        self.name = row["name"] as? String ?? ""
        self.slugPrefix = row["slug_prefix"] as? String ?? ""
        self.description = row["description"] as? String
        self.defaultFolderId = row["default_folder_id"] as? String
        self.deleted = (row["deleted"] as? Bool) ?? (row["deleted"] as? Int64).map { $0 != 0 } ?? false
        self.purged = (row["purged"] as? Bool) ?? (row["purged"] as? Int64).map { $0 != 0 } ?? false
        self.createdAt = Date(timeIntervalSince1970: TimeInterval(row["created"] as? Int64 ?? 0) / 1000)
        self.modifiedAt = Date(timeIntervalSince1970: TimeInterval(row["modified"] as? Int64 ?? 0) / 1000)
        self.order = Int(row["sort_order"] as? Int64 ?? 0)

        // Denormalized data will be loaded separately
        self.states = []
        self.types = []
        self.boards = []
    }
}

// MARK: - CRDT Conversion

extension Project {
    /// Initialize from CRDT ProjectInfo
    init(from projectInfo: ProjectInfo, sdId: String) {
        self.id = projectInfo.id
        self.sdId = sdId
        self.name = projectInfo.name
        self.slugPrefix = projectInfo.slugPrefix
        self.description = projectInfo.description
        self.defaultFolderId = projectInfo.defaultFolderId
        self.deleted = projectInfo.deleted
        self.purged = projectInfo.purged
        self.createdAt = Date(timeIntervalSince1970: TimeInterval(projectInfo.created) / 1000)
        self.modifiedAt = Date(timeIntervalSince1970: TimeInterval(projectInfo.modified) / 1000)
        self.order = projectInfo.order
        self.states = projectInfo.states
        self.types = projectInfo.types
        self.boards = projectInfo.boards
    }
}

// MARK: - Database Record Conversion

extension Project {
    /// Initialize from database ProjectRecord
    init(from record: ProjectRecord) {
        self.id = record.id
        self.sdId = record.sdId
        self.name = record.name
        self.slugPrefix = record.slugPrefix
        self.description = record.description
        self.defaultFolderId = record.defaultFolderId
        self.deleted = record.deleted
        self.purged = record.purged
        self.createdAt = Date(timeIntervalSince1970: TimeInterval(record.created) / 1000)
        self.modifiedAt = Date(timeIntervalSince1970: TimeInterval(record.modified) / 1000)
        self.order = record.sortOrder

        // Denormalized data loaded separately via joins
        self.states = []
        self.types = []
        self.boards = []
    }
}

// MARK: - Helpers

extension Project {
    /// Get the default state for new tasks (first non-terminal state)
    var defaultState: StateConfig? {
        states.first { !$0.isTerminal } ?? states.first
    }

    /// Get state by ID
    func state(id: String) -> StateConfig? {
        states.first { $0.id == id }
    }

    /// Resolve state by ID, falling back to the first nonterminal state if unknown
    func resolveState(stateId: String) -> StateConfig? {
        state(id: stateId) ?? defaultState
    }

    /// Get type by ID
    func type(id: String) -> TypeConfig? {
        types.first { $0.id == id }
    }
}
