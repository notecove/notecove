import Foundation
import SwiftUI

// MARK: - Task Priority

/// Task priority levels (matches shared task-types.ts)
/// 1 = Highest (most urgent), 5 = Lowest (least urgent)
enum TaskPriority: Int, Codable, CaseIterable {
    case highest = 1
    case high = 2
    case medium = 3  // Default
    case low = 4
    case lowest = 5

    var displayName: String {
        switch self {
        case .highest: return "Highest"
        case .high: return "High"
        case .medium: return "Medium"
        case .low: return "Low"
        case .lowest: return "Lowest"
        }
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
    let typeIds: [String]  // Multi-type support; derived from typeId if not set by bridge
    let priority: Int?  // 1-5
    let parentTaskId: String?
    let assigneeId: String?  // e.g. "@drew", "claude"

    // Computed slug fields
    let slug: TaskSlug

    // Relationship counts (computed from database)
    let childCount: Int
    let blockerCount: Int       // Uncompleted blocker count
    let totalBlockerCount: Int  // Total blocker count regardless of completion
    let discoveredFromCount: Int

    enum CodingKeys: String, CodingKey {
        case id, title, preview, folderId, created, modified, deleted, pinned
        case isTask, projectId, stateId, typeId, typeIds, priority
        case parentTaskId, assigneeId, slug
        case childCount, blockerCount, totalBlockerCount, discoveredFromCount
    }

    /// Custom decoder: typeIds may be absent in older bridge responses — derive from typeId.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        title = try c.decode(String.self, forKey: .title)
        preview = try c.decode(String.self, forKey: .preview)
        folderId = try c.decodeIfPresent(String.self, forKey: .folderId)
        created = try c.decode(Int64.self, forKey: .created)
        modified = try c.decode(Int64.self, forKey: .modified)
        deleted = try c.decode(Bool.self, forKey: .deleted)
        pinned = try c.decode(Bool.self, forKey: .pinned)
        isTask = try c.decode(Bool.self, forKey: .isTask)
        projectId = try c.decodeIfPresent(String.self, forKey: .projectId)
        stateId = try c.decodeIfPresent(String.self, forKey: .stateId)
        typeId = try c.decodeIfPresent(String.self, forKey: .typeId)
        let decoded = try c.decodeIfPresent([String].self, forKey: .typeIds)
        if let decoded, !decoded.isEmpty {
            typeIds = decoded
        } else if let t = typeId {
            typeIds = [t]
        } else {
            typeIds = []
        }
        priority = try c.decodeIfPresent(Int.self, forKey: .priority)
        parentTaskId = try c.decodeIfPresent(String.self, forKey: .parentTaskId)
        assigneeId = try c.decodeIfPresent(String.self, forKey: .assigneeId)
        slug = try c.decode(TaskSlug.self, forKey: .slug)
        childCount = try c.decode(Int.self, forKey: .childCount)
        blockerCount = try c.decode(Int.self, forKey: .blockerCount)
        totalBlockerCount = try c.decode(Int.self, forKey: .totalBlockerCount)
        discoveredFromCount = try c.decode(Int.self, forKey: .discoveredFromCount)
    }
}

extension TaskInfo {
    /// Memberwise init for test use (not decoded from JSON).
    init(id: String, title: String, preview: String, folderId: String?, created: Int64,
         modified: Int64, deleted: Bool, pinned: Bool, isTask: Bool, projectId: String?,
         stateId: String?, typeId: String?, typeIds: [String] = [], priority: Int?,
         parentTaskId: String?, assigneeId: String?, slug: TaskSlug, childCount: Int,
         blockerCount: Int, totalBlockerCount: Int, discoveredFromCount: Int) {
        self.id = id; self.title = title; self.preview = preview; self.folderId = folderId
        self.created = created; self.modified = modified; self.deleted = deleted
        self.pinned = pinned; self.isTask = isTask; self.projectId = projectId
        self.stateId = stateId; self.typeId = typeId
        if !typeIds.isEmpty { self.typeIds = typeIds }
        else if let t = typeId { self.typeIds = [t] }
        else { self.typeIds = [] }
        self.priority = priority; self.parentTaskId = parentTaskId; self.assigneeId = assigneeId
        self.slug = slug; self.childCount = childCount; self.blockerCount = blockerCount
        self.totalBlockerCount = totalBlockerCount; self.discoveredFromCount = discoveredFromCount
    }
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
    var typeIds: [String]  // Multi-type support (always non-nil)
    var priority: TaskPriority?
    var parentTaskId: String?

    // Slug information (computed from task ID + project slug prefix)
    var slugShort: String  // e.g., "TSK-abc"
    var slugFull: String   // e.g., "TSK-abc:defghijk..."

    // Assignee identifier (e.g. "@drew", "claude")
    var assigneeId: String?

    // Relationship counts (denormalized for performance)
    var childCount: Int
    /// Uncompleted blocker count (blockers not in a terminal state)
    var blockerCount: Int
    /// Total blocker count regardless of completion state
    var totalBlockerCount: Int
    var discoveredFromCount: Int

    // Timestamps
    var createdAt: Date
    var modifiedAt: Date

    // Whether the task has a non-empty description body
    var hasDescription: Bool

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
        typeIds: [String] = [],
        priority: TaskPriority? = nil,
        parentTaskId: String? = nil,
        assigneeId: String? = nil,
        slugShort: String,
        slugFull: String,
        childCount: Int = 0,
        blockerCount: Int = 0,
        totalBlockerCount: Int = 0,
        discoveredFromCount: Int = 0,
        createdAt: Date,
        modifiedAt: Date,
        hasDescription: Bool = false,
        deleted: Bool = false
    ) {
        self.id = id
        self.sdId = sdId
        self.title = title
        self.folderId = folderId
        self.projectId = projectId
        self.stateId = stateId
        self.typeId = typeId
        self.typeIds = typeIds
        self.priority = priority
        self.parentTaskId = parentTaskId
        self.assigneeId = assigneeId
        self.slugShort = slugShort
        self.slugFull = slugFull
        self.childCount = childCount
        self.blockerCount = blockerCount
        self.totalBlockerCount = totalBlockerCount
        self.discoveredFromCount = discoveredFromCount
        self.createdAt = createdAt
        self.modifiedAt = modifiedAt
        self.hasDescription = hasDescription
        self.deleted = deleted
    }

    // MARK: - Hashable

    func hash(into hasher: inout Hasher) {
        hasher.combine(id)
    }

    static func == (lhs: NCTask, rhs: NCTask) -> Bool {
        lhs.id == rhs.id &&
        lhs.title == rhs.title &&
        lhs.slugShort == rhs.slugShort &&
        lhs.folderId == rhs.folderId &&
        lhs.stateId == rhs.stateId &&
        lhs.typeId == rhs.typeId &&
        lhs.typeIds == rhs.typeIds &&
        lhs.priority == rhs.priority &&
        lhs.parentTaskId == rhs.parentTaskId &&
        lhs.assigneeId == rhs.assigneeId &&
        lhs.childCount == rhs.childCount &&
        lhs.blockerCount == rhs.blockerCount &&
        lhs.hasDescription == rhs.hasDescription &&
        lhs.deleted == rhs.deleted
    }
}

// MARK: - Tree Helpers

extension NCTask {
    /// Returns the set of IDs of `focusId` and all its descendants (BFS).
    static func getDescendantIds(focusId: String, allTasks: [NCTask]) -> Set<String> {
        var childrenByParent: [String: [String]] = [:]
        for task in allTasks {
            if let parent = task.parentTaskId {
                childrenByParent[parent, default: []].append(task.id)
            }
        }
        var result = Set<String>()
        var queue = [focusId]
        while !queue.isEmpty {
            let id = queue.removeFirst()
            result.insert(id)
            if let kids = childrenByParent[id] {
                for kid in kids where !result.contains(kid) {
                    queue.append(kid)
                }
            }
        }
        return result
    }
}

extension NCTask {
    /// IDs of `taskId`'s ancestors, nearest first (excluding itself). Stops on parent cycles.
    static func ancestorIds(of taskId: String, parentById: [String: String]) -> [String] {
        var result: [String] = []
        var seen: Set<String> = [taskId]
        var current = parentById[taskId]
        while let id = current, !seen.contains(id) {
            result.append(id)
            seen.insert(id)
            current = parentById[id]
        }
        return result
    }

    /// Whether `taskId` has any grandchildren / great-grandchildren, for the Kanban filter
    /// "has-grandchildren" / "has-great-grandchildren" depth criteria.
    /// - Parameter childrenByParent: maps a task ID to its immediate children's IDs.
    static func descendantDepthFlags(
        of taskId: String, childrenByParent: [String: [String]]
    ) -> (hasGrandchildren: Bool, hasGreatGrandchildren: Bool) {
        let children = childrenByParent[taskId] ?? []
        let grandchildren = children.flatMap { childrenByParent[$0] ?? [] }
        let hasGrandchildren = !grandchildren.isEmpty
        let hasGreatGrandchildren = grandchildren.contains { !(childrenByParent[$0] ?? []).isEmpty }
        return (hasGrandchildren, hasGreatGrandchildren)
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
        if let typeIdsJson = row["type_ids_json"] as? String,
           let data = typeIdsJson.data(using: .utf8),
           let parsed = try? JSONDecoder().decode([String].self, from: data) {
            self.typeIds = parsed
        } else if let typeId = row["type_id"] as? String {
            self.typeIds = [typeId]
        } else {
            self.typeIds = []
        }

        if let priorityValue = row["priority"] as? Int {
            self.priority = TaskPriority(rawValue: priorityValue)
        } else {
            self.priority = nil
        }

        self.parentTaskId = row["parent_task_id"] as? String
        self.assigneeId = row["assignee_id"] as? String
        self.slugShort = row["slug_short"] as? String ?? ""
        self.slugFull = row["slug_full"] as? String ?? ""
        self.childCount = row["child_count"] as? Int ?? 0
        self.blockerCount = row["blocker_count"] as? Int ?? 0
        self.totalBlockerCount = row["total_blocker_count"] as? Int ?? 0
        self.discoveredFromCount = row["discovered_from_count"] as? Int ?? 0

        self.createdAt = Date(timeIntervalSince1970: TimeInterval(row["created"] as? Int64 ?? 0) / 1000)
        self.modifiedAt = Date(timeIntervalSince1970: TimeInterval(row["modified"] as? Int64 ?? 0) / 1000)
        let contentPreview = row["content_preview"] as? String ?? ""
        self.hasDescription = !contentPreview.trimmingCharacters(in: .whitespaces).isEmpty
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
        self.typeIds = taskInfo.typeIds

        if let priorityValue = taskInfo.priority {
            self.priority = TaskPriority(rawValue: priorityValue)
        } else {
            self.priority = nil
        }

        self.parentTaskId = taskInfo.parentTaskId
        self.assigneeId = taskInfo.assigneeId

        // Slug is computed separately - will be set by sync service
        self.slugShort = taskInfo.slug.short
        self.slugFull = taskInfo.slug.full

        // Relationship counts
        self.childCount = taskInfo.childCount
        self.blockerCount = taskInfo.blockerCount
        self.totalBlockerCount = taskInfo.totalBlockerCount
        self.discoveredFromCount = taskInfo.discoveredFromCount

        self.createdAt = Date(timeIntervalSince1970: TimeInterval(taskInfo.created) / 1000)
        self.modifiedAt = Date(timeIntervalSince1970: TimeInterval(taskInfo.modified) / 1000)

        // Description indicator: TaskInfo has preview field
        self.hasDescription = !taskInfo.preview.trimmingCharacters(in: .whitespaces).isEmpty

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
        if let typeIdsJson = record.typeIdsJson,
           let data = typeIdsJson.data(using: .utf8),
           let parsed = try? JSONDecoder().decode([String].self, from: data) {
            self.typeIds = parsed
        } else if let typeId = record.typeId {
            self.typeIds = [typeId]
        } else {
            self.typeIds = []
        }

        if let priorityValue = record.priority {
            self.priority = TaskPriority(rawValue: priorityValue)
        } else {
            self.priority = nil
        }

        self.parentTaskId = record.parentTaskId
        self.assigneeId = record.assigneeId
        self.slugShort = record.slugShort
        self.slugFull = record.slugFull
        self.childCount = record.childCount
        self.blockerCount = record.blockerCount
        self.totalBlockerCount = record.totalBlockerCount
        self.discoveredFromCount = record.discoveredFromCount
        self.createdAt = Date(timeIntervalSince1970: TimeInterval(record.created) / 1000)
        self.modifiedAt = Date(timeIntervalSince1970: TimeInterval(record.modified) / 1000)
        self.hasDescription = record.hasDescription
        self.deleted = false  // TaskRecord comes from query that filters deleted=0
    }
}

// MARK: - Task Board Position

/// Per-board task position for custom Kanban boards (matches shared TaskBoardPosition)
struct TaskBoardPosition: Codable, Hashable {
    let columnId: String
    let position: Double
}

// MARK: - Pending Field Changes

/// Optimistic field values for a task that has been edited but whose CRDT write
/// hasn't yet propagated through to the SQLite cache.  Applied on top of GRDB
/// results in list views so the user sees their change immediately after navigating
/// back — without writing SQL before the CRDT (which would violate the
/// CRDT→ActivityLog→SQL invariant in object-creation-lifecycle.md).
struct TaskPendingChange {
    var stateId: String?
    var priority: Int??      // .some(nil) = pending clear; .none = no pending change
    var typeId: String??     // Legacy single-type sentinel (kept for backward compat)
    var typeIds: [String]??  // Multi-type sentinel; .some(nil) = pending clear; .none = no pending change

    var isEmpty: Bool {
        stateId == nil && priority == nil && typeId == nil && typeIds == nil
    }
}

extension Notification.Name {
    /// Posted by TaskDetailView immediately before dispatching the async CRDT Task,
    /// carrying the new field values so list views can apply them optimistically.
    /// userInfo keys: "taskId" (String), plus any of "stateId" (String),
    /// "priority" (Int?), "typeIds" ([String]).
    static let taskPendingFieldChange = Notification.Name("NoteCove.taskPendingFieldChange")
}

