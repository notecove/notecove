import Foundation

/// Filter criteria for a custom Kanban board column.
/// Matches the TypeScript `KanbanColumnFilter` interface in `shared/src/utils/kanban-filter.ts`.
/// Criteria are AND'ed between fields, OR'ed within arrays.
struct KanbanColumnFilter {
    /// Tasks must be in one of these states (OR)
    var stateIds: [String]?
    /// Tasks must be one of these types (OR)
    var typeIds: [String]?
    /// Tasks must have one of these priorities (OR)
    var priorities: [TaskPriority]?
    /// Blocker status filter: "none" | "all-completed" | "has-uncompleted" (OR within array)
    var blockerFilter: [String]?
    /// Tasks must be terminal (true) or non-terminal (false)
    var isTerminal: Bool?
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
}

/// Sentinel value for matching tasks with no type assigned.
/// Matches the TypeScript `KANBAN_NO_TYPE_SENTINEL` constant.
let kanbanNoTypeSentinel = "__no_type__"

/// Pure functions for matching tasks against Kanban column filters.
enum KanbanFilterMatcher {

    /// Check if a task matches a filter. Returns true if all specified criteria are met.
    /// - Parameters:
    ///   - task: The task to check
    ///   - filter: The filter to match against (nil = match all)
    ///   - isTerminal: Whether the task's current state is terminal
    ///   - ancestorIds: IDs of the task's ancestors (excluding itself); needed for `subtreeTaskId`
    static func matchesFilter(
        task: NCTask,
        filter: KanbanColumnFilter?,
        isTerminal: Bool,
        ancestorIds: [String] = []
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

        return true
    }

    /// Count how many filter criteria match a task. Used for specificity scoring.
    /// - Returns: -1 if no match, 0 if empty/nil filter, 1-5 for number of matching criteria
    static func countMatchingCriteria(
        task: NCTask,
        filter: KanbanColumnFilter?,
        isTerminal: Bool,
        ancestorIds: [String] = []
    ) -> Int {
        guard let filter = filter else { return 0 }

        if isFilterEmpty(filter) {
            return 0
        }

        if !matchesFilter(task: task, filter: filter, isTerminal: isTerminal, ancestorIds: ancestorIds) {
            return -1
        }

        var count = 0
        if let stateIds = filter.stateIds, !stateIds.isEmpty { count += 1 }
        if let typeIds = filter.typeIds, !typeIds.isEmpty { count += 1 }
        if let priorities = filter.priorities, !priorities.isEmpty { count += 1 }
        if let blockerFilter = filter.blockerFilter, !blockerFilter.isEmpty { count += 1 }
        if filter.isTerminal != nil { count += 1 }
        if let subtreeId = filter.subtreeTaskId, !subtreeId.isEmpty { count += 1 }
        for bound in [filter.createdAfter, filter.createdBefore, filter.modifiedAfter, filter.modifiedBefore]
        where bound != nil {
            count += 1
        }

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

        return filter
    }

    /// Find the best matching column for a task using specificity scoring.
    /// Columns are evaluated in order; the one with the highest score wins.
    /// Ties are broken by column order (lower order wins).
    static func bestMatchingColumn(
        task: NCTask,
        columns: [KanbanColumnConfig],
        states: [StateConfig],
        ancestorIds: [String] = []
    ) -> KanbanColumnConfig? {
        let isTerminal = states.first(where: { $0.id == task.stateId })?.isTerminal ?? false
        let sortedColumns = columns.sorted(by: { $0.sortOrder < $1.sortOrder })

        var bestColumn: KanbanColumnConfig?
        var bestScore = -1

        for column in sortedColumns {
            let filter: KanbanColumnFilter? = column.filter.flatMap { parseFilter(json: $0) }
            let score = countMatchingCriteria(
                task: task, filter: filter, isTerminal: isTerminal, ancestorIds: ancestorIds)
            if score > bestScore {
                bestScore = score
                bestColumn = column
            }
        }

        return bestScore >= 0 ? bestColumn : nil
    }

    /// Filter keys the iOS column editor can read AND write back. This is an allowlist on
    /// purpose: any other key in a column's filter JSON (tags, depths, subtree, dates, or a
    /// field added to desktop later) is "desktop-only", so editing on iOS can't silently drop it.
    static let iosEditableFilterKeys: Set<String> = [
        "stateIds", "typeIds", "priorities", "blockerFilter", "hasBlockers", "isTerminal",
    ]

    /// True if the filter JSON has any criterion the iOS editor cannot edit.
    static func hasDesktopOnlyCriteria(json: String?) -> Bool {
        guard let json = json,
              let data = json.data(using: .utf8),
              let dict = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            return false
        }
        return !Set(dict.keys).isSubset(of: iosEditableFilterKeys)
    }

    // MARK: - Private

    private static func epochMs(_ date: Date) -> Int64 {
        Int64((date.timeIntervalSince1970 * 1000).rounded())
    }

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
        let noPriorities = filter.priorities == nil || filter.priorities!.isEmpty
        let noBlockers = filter.blockerFilter == nil || filter.blockerFilter!.isEmpty
        let noTerminal = filter.isTerminal == nil
        let noSubtree = filter.subtreeTaskId == nil || filter.subtreeTaskId!.isEmpty
        let noDates = filter.createdAfter == nil && filter.createdBefore == nil
            && filter.modifiedAfter == nil && filter.modifiedBefore == nil
        return noStates && noTypes && noPriorities && noBlockers && noTerminal && noSubtree && noDates
    }
}
