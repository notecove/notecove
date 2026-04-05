import Foundation

/// Testable value type that holds all filter-specific state for SmartFolderEditorView.
///
/// Extracted so that filter building/loading logic can be unit tested without
/// needing to interact with SwiftUI @State machinery.
struct SmartFolderEditorFilterState {

    // MARK: - Project / State / Type

    var selectedProjectIds: Set<String> = []

    /// Per-project state selections. Key = project ID, value = selected state IDs for that project.
    /// An empty set means "no state restriction for that project" (show all states).
    var selectedStatesByProject: [String: Set<String>] = [:]

    /// Per-project type selections. Key = project ID, value = selected type IDs for that project.
    var selectedTypesByProject: [String: Set<String>] = [:]

    // MARK: - Boolean relationship filters

    var hasParent: Bool?
    var hasChildren: Bool?
    var hasBlockers: Bool?
    var hasUncompletedBlockers: Bool?

    // MARK: - Existing task filters (delegated from view state)

    var taskTerminalFilter: String = "all"  // "all", "active", "completed"
    var minPriority: String = ""
    var maxPriority: String = ""

    // MARK: - Build task dict

    /// Builds a `[String: Any]` dictionary for the `task` key in the filter JSON.
    /// Returns nil when no task-specific filters are set.
    func buildTaskDict() -> [String: Any]? {
        var dict: [String: Any] = [:]

        if taskTerminalFilter == "active" {
            dict["isTerminal"] = false
        } else if taskTerminalFilter == "completed" {
            dict["isTerminal"] = true
        }

        if let min = Int(minPriority) { dict["minPriority"] = min }
        if let max = Int(maxPriority) { dict["maxPriority"] = max }

        // Per-project state/type filtering: emit statesByProject when any projects are selected.
        // Each project is a key; its value is the selected state IDs (or [] for "any state").
        if !selectedProjectIds.isEmpty {
            var statesByProject: [String: [String]] = [:]
            for projectId in selectedProjectIds {
                let stateIds = selectedStatesByProject[projectId] ?? []
                statesByProject[projectId] = Array(stateIds)
            }
            dict["statesByProject"] = statesByProject

            // typesByProject: only emit entries where types are actually selected
            let nonEmptyTypes = selectedTypesByProject.filter { !$0.value.isEmpty }
            if !nonEmptyTypes.isEmpty {
                var typesByProject: [String: [String]] = [:]
                for (projectId, typeIds) in nonEmptyTypes {
                    typesByProject[projectId] = Array(typeIds)
                }
                dict["typesByProject"] = typesByProject
            }
        }

        if let v = hasParent { dict["hasParent"] = v }
        if let v = hasChildren { dict["hasChildren"] = v }
        if let v = hasBlockers { dict["hasBlockers"] = v }
        if let v = hasUncompletedBlockers { dict["hasUncompletedBlockers"] = v }

        return dict.isEmpty ? nil : dict
    }

    // MARK: - Load from TaskFilterConfig

    /// Restores filter state from a decoded TaskFilterConfig.
    mutating func load(from taskFilter: TaskFilterConfig) {
        if let isTerminal = taskFilter.isTerminal {
            taskTerminalFilter = isTerminal ? "completed" : "active"
        } else {
            taskTerminalFilter = "all"
        }
        if let min = taskFilter.minPriority { minPriority = "\(min)" }
        if let max = taskFilter.maxPriority { maxPriority = "\(max)" }

        if let statesByProject = taskFilter.statesByProject {
            // New per-project format
            selectedProjectIds = Set(statesByProject.keys)
            selectedStatesByProject = statesByProject.mapValues { Set($0) }
        } else {
            // Legacy flat format: apply stateIds to all selected projects
            let projectIds = Set(taskFilter.projectIds ?? [])
            selectedProjectIds = projectIds
            if let stateIds = taskFilter.stateIds, !stateIds.isEmpty {
                let stateSet = Set(stateIds)
                for projectId in projectIds {
                    selectedStatesByProject[projectId] = stateSet
                }
            } else {
                selectedStatesByProject = [:]
            }
        }

        if let typesByProject = taskFilter.typesByProject {
            selectedTypesByProject = typesByProject.mapValues { Set($0) }
        } else {
            // Legacy flat format: apply typeIds to all selected projects
            if let typeIds = taskFilter.typeIds, !typeIds.isEmpty {
                let typeSet = Set(typeIds)
                for projectId in selectedProjectIds {
                    selectedTypesByProject[projectId] = typeSet
                }
            } else {
                selectedTypesByProject = [:]
            }
        }

        hasParent = taskFilter.hasParent
        hasChildren = taskFilter.hasChildren
        hasBlockers = taskFilter.hasBlockers
        hasUncompletedBlockers = taskFilter.hasUncompletedBlockers
    }
}
