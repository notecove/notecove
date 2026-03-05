import SwiftUI

/// Compact task card for Kanban board columns
struct KanbanTaskCard: View {
    let task: NCTask
    let project: Project
    var onMoveToState: ((String) -> Void)?

    var state: StateConfig? {
        project.states.first { $0.id == task.stateId }
    }

    var type: TypeConfig? {
        guard let typeId = task.typeId else { return nil }
        return project.types.first { $0.id == typeId }
    }

    var body: some View {
        NavigationLink(destination: TaskDetailView(task: task, project: project)) {
            HStack(spacing: 0) {
                // Color accent bar
                if let taskColor = task.color {
                    Rectangle()
                        .fill(taskColorToSwiftUI(taskColor))
                        .frame(width: 4)
                }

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
                    Text(EmojiRenderer.render(task.title.isEmpty ? "Untitled Task" : task.title))
                        .font(.subheadline)
                        .lineLimit(2)
                        .foregroundStyle(.primary)

                    // Bottom row: type + badges
                    HStack(spacing: 8) {
                        if let type = type {
                            HStack(spacing: 2) {
                                Image(systemName: iconIdToSFSymbol(type.icon))
                                    .font(.caption2)
                                    .foregroundStyle(.tertiary)
                                Text(type.name)
                                    .font(.caption2)
                                    .foregroundStyle(.tertiary)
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
        case .p1: return .red
        case .p2: return .orange
        case .p3: return .blue
        case .p4: return .gray
        case .p5: return .gray.opacity(0.6)
        }
    }

    private func taskColorToSwiftUI(_ taskColor: String) -> Color {
        switch taskColor.lowercased() {
        case "red": return .red
        case "orange": return .orange
        case "yellow": return .yellow
        case "green": return .green
        case "teal": return .teal
        case "blue": return .blue
        case "purple": return .purple
        case "pink": return .pink
        case "gray": return .gray
        default: return .gray
        }
    }
}
