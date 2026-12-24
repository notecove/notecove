import Foundation

/// The states a kanban card can be moved to. Shared by the context menu and the VoiceOver custom
/// actions so both offer the same destinations (WCAG 2.5.7: a non-drag alternative to drag-and-drop).
enum KanbanMoveTargets {
    static func targets(from states: [StateConfig], excluding currentStateId: String) -> [StateConfig] {
        states
            .sorted { $0.sortOrder < $1.sortOrder }
            .filter { $0.id != currentStateId }
    }

    static func actionName(for state: StateConfig) -> String {
        "Move to \(state.name)"
    }
}
