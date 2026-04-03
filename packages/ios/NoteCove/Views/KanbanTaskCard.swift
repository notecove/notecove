import SwiftUI

/// Compact task card for Kanban board columns
struct KanbanTaskCard: View {
    let task: NCTask
    let project: Project
    var onMoveToState: ((String) -> Void)?

    @Environment(\.dynamicTypeSize) var dynamicTypeSize

    var state: StateConfig? {
        project.resolveState(stateId: task.stateId)
    }

    var type: TypeConfig? {
        guard let typeId = task.typeId else { return nil }
        return project.types.first { $0.id == typeId }
    }

    var body: some View {
        NavigationLink(value: task.id) {
            HStack(spacing: 0) {
                VStack(alignment: .leading, spacing: 4) {
                    // Top row: slug + priority
                    HStack(spacing: 6) {
                        Text(task.slugShort)
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                            .padding(.horizontal, 4)
                            .padding(.vertical, 1)
                            .background(Color.secondary.opacity(0.1))
                            .cornerRadius(3)

                        if let priority = task.priority {
                            Text(priority.displayName)
                                .font(.caption2)
                                .foregroundStyle(priorityColor(priority))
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
                                .foregroundStyle(.secondary)
                        }
                    }

                    // Bottom row: type + badges
                    HStack(spacing: 8) {
                        if let type = type {
                            HStack(spacing: 2) {
                                Image(systemName: iconIdToSFSymbol(type.icon))
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                                Text(type.name)
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                            }
                        }

                        Spacer()

                        if task.childCount > 0 {
                            Label("\(task.childCount)", systemImage: "arrow.down.right")
                                .font(.caption2)
                                .foregroundStyle(.tertiary)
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
            if let onMove = onMoveToState {
                let otherStates = project.states
                    .sorted(by: { $0.sortOrder < $1.sortOrder })
                    .filter { $0.id != task.stateId }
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
        .draggable(task.id)
    }

    private func priorityColor(_ priority: TaskPriority) -> Color {
        switch priority {
        case .highest: return .red
        case .high: return .orange
        case .medium: return .yellow
        case .low: return .blue
        case .lowest: return .gray
        }
    }

}
