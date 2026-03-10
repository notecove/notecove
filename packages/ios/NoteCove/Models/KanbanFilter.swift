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
    /// Tasks must have uncompleted blockers (true) or no blockers (false)
    var hasBlockers: Bool?
    /// Tasks must be terminal (true) or non-terminal (false)
    var isTerminal: Bool?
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
    static func matchesFilter(task: NCTask, filter: KanbanColumnFilter?, isTerminal: Bool) -> Bool {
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

        // hasBlockers: boolean match
        if let hasBlockers = filter.hasBlockers {
            let taskHasBlockers = task.blockerCount > 0
            if taskHasBlockers != hasBlockers {
                return false
            }
        }

        // isTerminal: boolean match
        if let filterIsTerminal = filter.isTerminal {
            if isTerminal != filterIsTerminal {
                return false
            }
        }

        return true
    }

    /// Count how many filter criteria match a task. Used for specificity scoring.
    /// - Returns: -1 if no match, 0 if empty/nil filter, 1-5 for number of matching criteria
    static func countMatchingCriteria(task: NCTask, filter: KanbanColumnFilter?, isTerminal: Bool) -> Int {
        guard let filter = filter else { return 0 }

        if isFilterEmpty(filter) {
            return 0
        }

        if !matchesFilter(task: task, filter: filter, isTerminal: isTerminal) {
            return -1
        }

        var count = 0
        if let stateIds = filter.stateIds, !stateIds.isEmpty { count += 1 }
        if let typeIds = filter.typeIds, !typeIds.isEmpty { count += 1 }
        if let priorities = filter.priorities, !priorities.isEmpty { count += 1 }
        if filter.hasBlockers != nil { count += 1 }
        if filter.isTerminal != nil { count += 1 }

        return count
    }

    /// Parse a JSON string into a KanbanColumnFilter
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

        filter.hasBlockers = dict["hasBlockers"] as? Bool
        filter.isTerminal = dict["isTerminal"] as? Bool

        return filter
    }

    /// Find the best matching column for a task using specificity scoring.
    /// Columns are evaluated in order; the one with the highest score wins.
    /// Ties are broken by column order (lower order wins).
    static func bestMatchingColumn(
        task: NCTask,
        columns: [KanbanColumnConfig],
        states: [StateConfig]
    ) -> KanbanColumnConfig? {
        let isTerminal = states.first(where: { $0.id == task.stateId })?.isTerminal ?? false
        let sortedColumns = columns.sorted(by: { $0.sortOrder < $1.sortOrder })

        var bestColumn: KanbanColumnConfig?
        var bestScore = -1

        for column in sortedColumns {
            let filter: KanbanColumnFilter? = column.filter.flatMap { parseFilter(json: $0) }
            let score = countMatchingCriteria(task: task, filter: filter, isTerminal: isTerminal)
            if score > bestScore {
                bestScore = score
                bestColumn = column
            }
        }

        return bestScore >= 0 ? bestColumn : nil
    }

    // MARK: - Private

    private static func isFilterEmpty(_ filter: KanbanColumnFilter) -> Bool {
        let noStates = filter.stateIds == nil || filter.stateIds!.isEmpty
        let noTypes = filter.typeIds == nil || filter.typeIds!.isEmpty
        let noPriorities = filter.priorities == nil || filter.priorities!.isEmpty
        let noBlockers = filter.hasBlockers == nil
        let noTerminal = filter.isTerminal == nil
        return noStates && noTypes && noPriorities && noBlockers && noTerminal
    }
}
