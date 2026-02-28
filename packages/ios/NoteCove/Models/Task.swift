import Foundation
import SwiftUI

// MARK: - Task Priority

/// Task priority levels (matches shared task-types.ts)
/// 1 = Lowest, 5 = Highest
enum TaskPriority: Int, Codable, CaseIterable {
    case p1 = 1
    case p2 = 2
    case p3 = 3  // Default
    case p4 = 4
    case p5 = 5

    var displayName: String {
        "P\(rawValue)"
    }
}

// MARK: - CRDT Bridge Types

/// Task metadata from CRDT (matches TypeScript TaskInfo interface)
struct TaskInfo: Identifiable, Codable {
    // Note fields
    let id: String
    let title: String
    let preview: String
    let folderId: String?
    let created: Int64  // Unix timestamp in ms
    let modified: Int64  // Unix timestamp in ms
    let deleted: Bool
    let pinned: Bool

    // Task-specific CRDT fields
    let isTask: Bool
    let projectId: String?
    let stateId: String?
    let typeId: String?
    let priority: Int?  // 1-5
    let color: String?  // TaskColor: red, orange, yellow, green, teal, blue, purple, pink, gray
    let parentTaskId: String?

    // Computed slug fields
    let slug: TaskSlug

    // Relationship counts (computed from database)
    let childCount: Int
    let blockerCount: Int
    let discoveredFromCount: Int
}

/// Task slug structure
struct TaskSlug: Codable {
    let prefix: String
    let number: Int
    let short: String  // "ABC-123"
    let full: String   // "task/ABC/123"
}

// MARK: - Task Model

/// Represents a task in the database cache
/// Tasks extend notes with project management metadata
struct NCTask: Identifiable, Hashable, Equatable {
    // Note fields (tasks are notes)
    let id: String
    var sdId: String
    var title: String
    var folderId: String?

    // Task-specific fields
    var projectId: String
    var stateId: String
    var typeId: String?
    var priority: TaskPriority?
    var color: String?  // TaskColor: red, orange, yellow, green, teal, blue, purple, pink, gray
    var parentTaskId: String?

    // Slug information (computed from task ID + project slug prefix)
    var slugShort: String  // e.g., "TSK-abc"
    var slugFull: String   // e.g., "TSK-abc:defghijk..."

    // Relationship counts (denormalized for performance)
    var childCount: Int
    var blockerCount: Int
    var discoveredFromCount: Int

    // Timestamps
    var createdAt: Date
    var modifiedAt: Date

    // Soft delete status (synced from CRDT)
    var deleted: Bool

    // MARK: - Initialization

    /// Standard initializer
    init(
        id: String,
        sdId: String,
        title: String,
        folderId: String? = nil,
        projectId: String,
        stateId: String,
        typeId: String? = nil,
        priority: TaskPriority? = nil,
        color: String? = nil,
        parentTaskId: String? = nil,
        slugShort: String,
        slugFull: String,
        childCount: Int = 0,
        blockerCount: Int = 0,
        discoveredFromCount: Int = 0,
        createdAt: Date,
        modifiedAt: Date,
        deleted: Bool = false
    ) {
        self.id = id
        self.sdId = sdId
        self.title = title
        self.folderId = folderId
        self.projectId = projectId
        self.stateId = stateId
        self.typeId = typeId
        self.priority = priority
        self.color = color
        self.parentTaskId = parentTaskId
        self.slugShort = slugShort
        self.slugFull = slugFull
        self.childCount = childCount
        self.blockerCount = blockerCount
        self.discoveredFromCount = discoveredFromCount
        self.createdAt = createdAt
        self.modifiedAt = modifiedAt
        self.deleted = deleted
    }

    // MARK: - Hashable

    func hash(into hasher: inout Hasher) {
        hasher.combine(id)
    }

    static func == (lhs: NCTask, rhs: NCTask) -> Bool {
        lhs.id == rhs.id
    }
}

// MARK: - Database Row Conversion

extension NCTask {
    /// Initialize from database row (GRDB)
    init(row: [String: Any]) {
        self.id = row["note_id"] as? String ?? ""
        self.sdId = row["sd_id"] as? String ?? ""
        self.title = row["title"] as? String ?? ""
        self.folderId = row["folder_id"] as? String

        self.projectId = row["project_id"] as? String ?? ""
        self.stateId = row["state_id"] as? String ?? ""
        self.typeId = row["type_id"] as? String

        if let priorityValue = row["priority"] as? Int {
            self.priority = TaskPriority(rawValue: priorityValue)
        } else {
            self.priority = nil
        }

        self.color = row["color"] as? String
        self.parentTaskId = row["parent_task_id"] as? String
        self.slugShort = row["slug_short"] as? String ?? ""
        self.slugFull = row["slug_full"] as? String ?? ""
        self.childCount = row["child_count"] as? Int ?? 0
        self.blockerCount = row["blocker_count"] as? Int ?? 0
        self.discoveredFromCount = row["discovered_from_count"] as? Int ?? 0

        self.createdAt = Date(timeIntervalSince1970: TimeInterval(row["created"] as? Int64 ?? 0) / 1000)
        self.modifiedAt = Date(timeIntervalSince1970: TimeInterval(row["modified"] as? Int64 ?? 0) / 1000)
        self.deleted = (row["deleted"] as? Int ?? 0) != 0
    }
}

// MARK: - CRDT Conversion

extension NCTask {
    /// Initialize from CRDT TaskInfo
    init(from taskInfo: TaskInfo, sdId: String) {
        self.id = taskInfo.id
        self.sdId = sdId
        self.title = taskInfo.title
        self.folderId = taskInfo.folderId

        self.projectId = taskInfo.projectId ?? ""
        self.stateId = taskInfo.stateId ?? ""
        self.typeId = taskInfo.typeId

        if let priorityValue = taskInfo.priority {
            self.priority = TaskPriority(rawValue: priorityValue)
        } else {
            self.priority = nil
        }

        self.color = taskInfo.color
        self.parentTaskId = taskInfo.parentTaskId

        // Slug is computed separately - will be set by sync service
        self.slugShort = taskInfo.slug.short
        self.slugFull = taskInfo.slug.full

        // Relationship counts
        self.childCount = taskInfo.childCount
        self.blockerCount = taskInfo.blockerCount
        self.discoveredFromCount = taskInfo.discoveredFromCount

        self.createdAt = Date(timeIntervalSince1970: TimeInterval(taskInfo.created) / 1000)
        self.modifiedAt = Date(timeIntervalSince1970: TimeInterval(taskInfo.modified) / 1000)

        // Soft delete status
        self.deleted = taskInfo.deleted
    }
}

// MARK: - Database Record Conversion

extension NCTask {
    /// Initialize from database TaskRecord
    init(from record: TaskRecord) {
        self.id = record.id
        self.sdId = record.sdId
        self.title = record.title
        self.folderId = record.folderId
        self.projectId = record.projectId
        self.stateId = record.stateId
        self.typeId = record.typeId

        if let priorityValue = record.priority {
            self.priority = TaskPriority(rawValue: priorityValue)
        } else {
            self.priority = nil
        }

        self.color = record.color
        self.parentTaskId = record.parentTaskId
        self.slugShort = record.slugShort
        self.slugFull = record.slugFull
        self.childCount = record.childCount
        self.blockerCount = record.blockerCount
        self.discoveredFromCount = record.discoveredFromCount
        self.createdAt = Date(timeIntervalSince1970: TimeInterval(record.created) / 1000)
        self.modifiedAt = Date(timeIntervalSince1970: TimeInterval(record.modified) / 1000)
        self.deleted = false  // TaskRecord comes from query that filters deleted=0
    }
}

// MARK: - Task Board Position

/// Per-board task position for custom Kanban boards (matches shared TaskBoardPosition)
struct TaskBoardPosition: Codable, Hashable {
    let columnId: String
    let position: Double
}

// MARK: - Task Color

/// Task color options (matches shared task-types.ts)
enum TaskColor: String, CaseIterable {
    case red = "red"
    case orange = "orange"
    case yellow = "yellow"
    case green = "green"
    case teal = "teal"
    case blue = "blue"
    case purple = "purple"
    case pink = "pink"
    case gray = "gray"

    var displayName: String {
        rawValue.capitalized
    }

    var color: Color {
        switch self {
        case .red: return .red
        case .orange: return .orange
        case .yellow: return .yellow
        case .green: return .green
        case .teal: return .teal
        case .blue: return .blue
        case .purple: return .purple
        case .pink: return .pink
        case .gray: return .gray
        }
    }
}
