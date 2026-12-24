import SwiftUI

/// Compact task card for Kanban board columns
struct KanbanTaskCard: View {
    let task: NCTask
    let project: Project
    var onMoveToState: ((String) -> Void)?
    var onFocusSubtree: (() -> Void)?

    @Environment(\.dynamicTypeSize) var dynamicTypeSize

    var state: StateConfig? {
        project.resolveState(stateId: task.stateId)
    }

    var types: [TypeConfig] {
        task.typeIds.compactMap { typeId in
            project.types.first { $0.id == typeId }
        }
    }

    var body: some View {
        NavigationLink(value: task.id) {
            HStack(spacing: 0) {
                VStack(alignment: .leading, spacing: 4) {
                    // Top row: slug + priority
                    HStack(spacing: 6) {
                        Text(task.slugShort)
                            .font(.caption2)
                            .foregroundStyle(.ncSecondary)
                            .padding(.horizontal, 4)
                            .padding(.vertical, 1)
                            .background(Color.secondary.opacity(0.1))
                            .cornerRadius(3)

                        if let priority = task.priority {
                            PriorityIndicator(priority: priority)
                        }

                        Spacer()
                    }

                    // Title
                    HStack(spacing: 2) {
                        Text(EmojiRenderer.render(task.title.isEmpty ? "Untitled Task" : task.title))
                            .font(.subheadline)
                            .lineLimit(dynamicTypeSize >= .accessibility1 ? nil : 2)
                            .foregroundStyle(.primary)

                        if task.hasDescription {
                            Text("*")
                                .font(.subheadline)
                                .foregroundStyle(.ncSecondary)
                        }
                    }

                    // Bottom row: types + badges
                    HStack(spacing: 8) {
                        ForEach(types) { type in
                            HStack(spacing: 2) {
                                Image(systemName: iconIdToSFSymbol(type.icon))
                                    .font(.caption2)
                                    .foregroundStyle(.ncSecondary)
                                Text(type.name)
                                    .font(.caption2)
                                    .foregroundStyle(.ncSecondary)
                            }
                        }

                        Spacer()

                        if task.childCount > 0 {
                            Label("\(task.childCount)", systemImage: "arrow.down.right")
                                .font(.caption2)
                                .foregroundStyle(.ncTertiary)
                        }

                        if task.blockerCount > 0 {
                            Label("\(task.blockerCount)", systemImage: "exclamationmark.triangle")
                                .font(.caption2)
                                .foregroundStyle(.orange)
                        }
                    }
                }
                .padding(.horizontal, 8)
                .padding(.vertical, 6)
            }
            .background(Color(.systemBackground))
            .cornerRadius(8)
            .shadow(color: .black.opacity(0.08), radius: 2, x: 0, y: 1)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(task.title.isEmpty ? "Untitled Task" : task.title)
        .accessibilityHint("Tap to view task details")
        .contextMenu {
            if let onFocus = onFocusSubtree {
                Button {
                    onFocus()
                } label: {
                    Label("Focus on subtree", systemImage: "arrow.down.right.and.arrow.up.left")
                }
            }
            if let onMove = onMoveToState {
                let otherStates = KanbanMoveTargets.targets(from: project.states, excluding: task.stateId)
                if !otherStates.isEmpty {
                    Section("Move to") {
                        ForEach(otherStates) { targetState in
                            Button {
                                onMove(targetState.id)
                            } label: {
                                Label(targetState.name, systemImage: "arrow.right.circle")
                            }
                        }
                    }
                }
            }
        }
        .modifier(KanbanMoveAccessibilityActions(
            targets: KanbanMoveTargets.targets(from: project.states, excluding: task.stateId),
            onMove: onMoveToState,
            onFocus: onFocusSubtree))
        .draggable(task.id)
    }

}


/// VoiceOver custom actions mirroring the context menu, so cards can be moved without dragging.
private struct KanbanMoveAccessibilityActions: ViewModifier {
    let targets: [StateConfig]
    let onMove: ((String) -> Void)?
    let onFocus: (() -> Void)?

    func body(content: Content) -> some View {
        content
            .accessibilityActions {
                if let onFocus {
                    Button("Focus on subtree") { onFocus() }
                }
                if let onMove {
                    ForEach(targets) { state in
                        Button(KanbanMoveTargets.actionName(for: state)) { onMove(state.id) }
                    }
                }
            }
    }
}
