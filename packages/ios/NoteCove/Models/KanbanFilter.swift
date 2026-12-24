import Foundation

/// Filter criteria for a custom Kanban board column.
/// Matches the TypeScript `KanbanColumnFilter` interface in `shared/src/utils/kanban-filter.ts`.
/// Criteria are AND'ed between fields, OR'ed within arrays.
struct KanbanColumnFilter {
    /// Tasks must be in one of these states (OR)
    var stateIds: [String]?
    /// Tasks must be one of these types (OR)
    var typeIds: [String]?
    /// Tasks must have ALL of these hashtags (AND logic - each tag must be present)
    var tagIds: [String]?
    /// Tasks must have NONE of these hashtags
    var excludeTagIds: [String]?
    /// Tasks must have one of these priorities (OR)
    var priorities: [TaskPriority]?
    /// Blocker status filter: "none" | "all-completed" | "has-uncompleted" (OR within array)
    var blockerFilter: [String]?
    /// Tasks must be terminal (true) or non-terminal (false)
    var isTerminal: Bool?
    /// Tasks must match one of these depth filters (OR): "root" | "leaf" | "parent" |
    /// "has-parent" | "has-grandchildren" | "has-great-grandchildren"
    var depths: [String]?
    /// Tasks must be this task or one of its descendants
    var subtreeTaskId: String?
    /// Created at or after this time (ms since epoch, inclusive)
    var createdAfter: Int64?
    /// Created before this time (ms since epoch, exclusive)
    var createdBefore: Int64?
    /// Modified at or after this time (ms since epoch, inclusive)
    var modifiedAfter: Int64?
    /// Modified before this time (ms since epoch, exclusive)
    var modifiedBefore: Int64?
    /// Created within the last N days (rolling window, recomputed against the current time at match time)
    var createdWithinDays: Int?
    /// Modified within the last N days (rolling window, recomputed against the current time at match time)
    var modifiedWithinDays: Int?
}

/// Sentinel value for matching tasks with no type assigned.
/// Matches the TypeScript `KANBAN_NO_TYPE_SENTINEL` constant.
let kanbanNoTypeSentinel = "__no_type__"

/// A depth-based Kanban filter criterion. The single source of truth for the filter's string
/// keys (stored in filter JSON and matched in `KanbanFilterMatcher`) and their editor label, so
/// the two can't drift apart as they did before this type existed.
enum TaskDepthFilter: String, CaseIterable {
    case root
    case hasParent = "has-parent"
    case leaf, parent
    case hasGrandchildren = "has-grandchildren"
    case hasGreatGrandchildren = "has-great-grandchildren"

    var label: String {
        switch self {
        case .root: return "Top-level (no parent)"
        case .hasParent: return "Has parent"
        case .leaf: return "Leaf (no children)"
        case .parent: return "Has children"
        case .hasGrandchildren: return "Has grandchildren"
        case .hasGreatGrandchildren: return "Has great-grandchildren"
        }
    }
}

/// Pure functions for matching tasks against Kanban column filters.
enum KanbanFilterMatcher {

    /// Check if a task matches a filter. Returns true if all specified criteria are met.
    /// - Parameters:
    ///   - task: The task to check
    ///   - filter: The filter to match against (nil = match all)
    ///   - isTerminal: Whether the task's current state is terminal
    ///   - ancestorIds: IDs of the task's ancestors (excluding itself); needed for `subtreeTaskId`
    ///   - hashtags: Lowercase hashtag names on the task (no "#"); needed for `tagIds`/`excludeTagIds`
    ///   - hasGrandchildren: Whether any child of the task has children; needed for `depths`
    ///   - hasGreatGrandchildren: Whether any grandchild of the task has children; needed for `depths`
    static func matchesFilter(
        task: NCTask,
        filter: KanbanColumnFilter?,
        isTerminal: Bool,
        ancestorIds: [String] = [],
        hashtags: [String] = [],
        hasGrandchildren: Bool = false,
        hasGreatGrandchildren: Bool = false,
        now: Date = Date()
    ) -> Bool {
        guard let filter = filter else { return true }

        // stateIds: OR within array
        if let stateIds = filter.stateIds, !stateIds.isEmpty {
            if !stateIds.contains(task.stateId) {
                return false
            }
        }

        // typeIds: OR within array - supports __no_type__ sentinel for tasks with nil typeId
        if let typeIds = filter.typeIds, !typeIds.isEmpty {
            if let typeId = task.typeId {
                if !typeIds.contains(typeId) {
                    return false
                }
            } else {
                if !typeIds.contains(kanbanNoTypeSentinel) {
                    return false
                }
            }
        }

        // tagIds: AND within array - task must have every listed hashtag
        if let tagIds = filter.tagIds, !tagIds.isEmpty {
            if !tagIds.allSatisfy({ hashtags.contains($0) }) {
                return false
            }
        }

        // excludeTagIds: task must have none of the listed hashtags
        if let excludeTagIds = filter.excludeTagIds, !excludeTagIds.isEmpty {
            if excludeTagIds.contains(where: { hashtags.contains($0) }) {
                return false
            }
        }

        // priorities: OR within array
        if let priorities = filter.priorities, !priorities.isEmpty {
            guard let priority = task.priority, priorities.contains(priority) else {
                return false
            }
        }

        // blockerFilter: OR within array
        // "none"           = totalBlockerCount == 0
        // "all-completed"  = totalBlockerCount > 0 && blockerCount == 0
        // "has-uncompleted"= blockerCount > 0
        if let blockerFilter = filter.blockerFilter, !blockerFilter.isEmpty {
            let taskBlockerStatus = blockerStatus(task: task)
            if !blockerFilter.contains(taskBlockerStatus) {
                return false
            }
        }

        // isTerminal: boolean match
        if let filterIsTerminal = filter.isTerminal {
            if isTerminal != filterIsTerminal {
                return false
            }
        }

        // depths: OR within array
        if let depths = filter.depths, !depths.isEmpty {
            let matchesAnyDepth = depths.contains { depth in
                switch TaskDepthFilter(rawValue: depth) {
                case .root: return task.parentTaskId == nil
                case .leaf: return task.childCount == 0
                case .parent: return task.childCount > 0
                case .hasParent: return task.parentTaskId != nil
                case .hasGrandchildren: return hasGrandchildren
                case .hasGreatGrandchildren: return hasGreatGrandchildren
                case nil: return false
                }
            }
            if !matchesAnyDepth {
                return false
            }
        }

        // subtreeTaskId: the task itself or any descendant
        if let subtreeId = filter.subtreeTaskId, !subtreeId.isEmpty {
            if task.id != subtreeId && !ancestorIds.contains(subtreeId) {
                return false
            }
        }

        // Date ranges: after = inclusive, before = exclusive (epoch ms)
        let createdMs = Self.epochMs(task.createdAt)
        let modifiedMs = Self.epochMs(task.modifiedAt)
        if let after = filter.createdAfter, createdMs < after { return false }
        if let before = filter.createdBefore, createdMs >= before { return false }
        if let after = filter.modifiedAfter, modifiedMs < after { return false }
        if let before = filter.modifiedBefore, modifiedMs >= before { return false }

        // Rolling-window relative-date checks: recomputed against `now` at match time,
        // never stored as an absolute cutoff.
        if let days = filter.createdWithinDays {
            let cutoff = Self.epochMs(now) - Int64(days) * Self.msPerDay
            if createdMs < cutoff { return false }
        }
        if let days = filter.modifiedWithinDays {
            let cutoff = Self.epochMs(now) - Int64(days) * Self.msPerDay
            if modifiedMs < cutoff { return false }
        }

        return true
    }

    /// Count how many filter criteria match a task. Used for specificity scoring.
    /// - Returns: -1 if no match, 0 if empty/nil filter, 1-5 for number of matching criteria
    static func countMatchingCriteria(
        task: NCTask,
        filter: KanbanColumnFilter?,
        isTerminal: Bool,
        ancestorIds: [String] = [],
        hashtags: [String] = [],
        hasGrandchildren: Bool = false,
        hasGreatGrandchildren: Bool = false,
        now: Date = Date()
    ) -> Int {
        guard let filter = filter else { return 0 }

        if isFilterEmpty(filter) {
            return 0
        }

        if !matchesFilter(
            task: task, filter: filter, isTerminal: isTerminal, ancestorIds: ancestorIds,
            hashtags: hashtags, hasGrandchildren: hasGrandchildren,
            hasGreatGrandchildren: hasGreatGrandchildren, now: now) {
            return -1
        }

        var count = 0
        if let stateIds = filter.stateIds, !stateIds.isEmpty { count += 1 }
        if let typeIds = filter.typeIds, !typeIds.isEmpty { count += 1 }
        if let tagIds = filter.tagIds, !tagIds.isEmpty { count += 1 }
        if let excludeTagIds = filter.excludeTagIds, !excludeTagIds.isEmpty { count += 1 }
        if let priorities = filter.priorities, !priorities.isEmpty { count += 1 }
        if let blockerFilter = filter.blockerFilter, !blockerFilter.isEmpty { count += 1 }
        if filter.isTerminal != nil { count += 1 }
        if let depths = filter.depths, !depths.isEmpty { count += 1 }
        if let subtreeId = filter.subtreeTaskId, !subtreeId.isEmpty { count += 1 }
        for bound in [filter.createdAfter, filter.createdBefore, filter.modifiedAfter, filter.modifiedBefore]
        where bound != nil {
            count += 1
        }
        if filter.createdWithinDays != nil { count += 1 }
        if filter.modifiedWithinDays != nil { count += 1 }

        return count
    }

    /// Parse a JSON string into a KanbanColumnFilter.
    /// Handles backward-compatible migration from old `hasBlockers: Bool` format.
    static func parseFilter(json: String) -> KanbanColumnFilter? {
        guard let data = json.data(using: .utf8),
              let dict = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            return nil
        }

        var filter = KanbanColumnFilter()
        filter.stateIds = dict["stateIds"] as? [String]
        filter.typeIds = dict["typeIds"] as? [String]
        filter.tagIds = dict["tagIds"] as? [String]
        filter.excludeTagIds = dict["excludeTagIds"] as? [String]
        filter.depths = dict["depths"] as? [String]

        if let priorityInts = dict["priorities"] as? [Int] {
            filter.priorities = priorityInts.compactMap { TaskPriority(rawValue: $0) }
        }

        // New format: blockerFilter array
        if let blockerFilter = dict["blockerFilter"] as? [String] {
            filter.blockerFilter = blockerFilter
        } else if let hasBlockers = dict["hasBlockers"] as? Bool {
            // Backward-compat migration: old boolean → new enum array
            filter.blockerFilter = hasBlockers ? ["has-uncompleted"] : ["none", "all-completed"]
        }

        filter.isTerminal = dict["isTerminal"] as? Bool
        filter.subtreeTaskId = dict["subtreeTaskId"] as? String
        filter.createdAfter = (dict["createdAfter"] as? NSNumber)?.int64Value
        filter.createdBefore = (dict["createdBefore"] as? NSNumber)?.int64Value
        filter.modifiedAfter = (dict["modifiedAfter"] as? NSNumber)?.int64Value
        filter.modifiedBefore = (dict["modifiedBefore"] as? NSNumber)?.int64Value
        filter.createdWithinDays = (dict["createdWithinDays"] as? NSNumber)?.intValue
        filter.modifiedWithinDays = (dict["modifiedWithinDays"] as? NSNumber)?.intValue

        return filter
    }

    /// Find the best matching column for a task using specificity scoring.
    /// Columns are evaluated in order; the one with the highest score wins.
    /// Ties are broken by column order (lower order wins).
    static func bestMatchingColumn(
        task: NCTask,
        columns: [KanbanColumnConfig],
        states: [StateConfig],
        ancestorIds: [String] = [],
        hashtags: [String] = [],
        hasGrandchildren: Bool = false,
        hasGreatGrandchildren: Bool = false
    ) -> KanbanColumnConfig? {
        let isTerminal = states.first(where: { $0.id == task.stateId })?.isTerminal ?? false
        let sortedColumns = columns.sorted(by: { $0.sortOrder < $1.sortOrder })

        var bestColumn: KanbanColumnConfig?
        var bestScore = -1

        for column in sortedColumns {
            let filter: KanbanColumnFilter? = column.filter.flatMap { parseFilter(json: $0) }
            let score = countMatchingCriteria(
                task: task, filter: filter, isTerminal: isTerminal, ancestorIds: ancestorIds,
                hashtags: hashtags, hasGrandchildren: hasGrandchildren,
                hasGreatGrandchildren: hasGreatGrandchildren)
            if score > bestScore {
                bestScore = score
                bestColumn = column
            }
        }

        return bestScore >= 0 ? bestColumn : nil
    }

    // MARK: - Private

    private static func epochMs(_ date: Date) -> Int64 {
        Int64((date.timeIntervalSince1970 * 1000).rounded())
    }

    private static let msPerDay: Int64 = 24 * 60 * 60 * 1000

    /// Determine a task's blocker status string for filter matching.
    private static func blockerStatus(task: NCTask) -> String {
        if task.totalBlockerCount == 0 {
            return "none"
        } else if task.blockerCount == 0 {
            return "all-completed"
        } else {
            return "has-uncompleted"
        }
    }

    private static func isFilterEmpty(_ filter: KanbanColumnFilter) -> Bool {
        let noStates = filter.stateIds == nil || filter.stateIds!.isEmpty
        let noTypes = filter.typeIds == nil || filter.typeIds!.isEmpty
        let noTagIds = filter.tagIds == nil || filter.tagIds!.isEmpty
        let noExcludeTagIds = filter.excludeTagIds == nil || filter.excludeTagIds!.isEmpty
        let noPriorities = filter.priorities == nil || filter.priorities!.isEmpty
        let noBlockers = filter.blockerFilter == nil || filter.blockerFilter!.isEmpty
        let noTerminal = filter.isTerminal == nil
        let noDepths = filter.depths == nil || filter.depths!.isEmpty
        let noSubtree = filter.subtreeTaskId == nil || filter.subtreeTaskId!.isEmpty
        let noDates = filter.createdAfter == nil && filter.createdBefore == nil
            && filter.modifiedAfter == nil && filter.modifiedBefore == nil
            && filter.createdWithinDays == nil && filter.modifiedWithinDays == nil
        return noStates && noTypes && noTagIds && noExcludeTagIds && noPriorities && noBlockers
            && noTerminal && noDepths && noSubtree && noDates
    }
}
