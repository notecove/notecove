import SwiftUI

/// Row view for deleted tasks in Recently Deleted folder
/// Simplified version of TaskRowView adapted for deleted context
struct DeletedTaskRowView: View {
    let task: NCTask
    let project: Project?

    var state: StateConfig? {
        project?.resolveState(stateId: task.stateId)
    }

    var type: TypeConfig? {
        guard let typeId = task.typeId,
              let project = project else { return nil }
        return project.types.first { $0.id == typeId }
    }

    var body: some View {
        HStack(spacing: 0) {
            // Task type icon (checkmark circle)
            Image(systemName: "checkmark.circle")
                .font(.title3)
                .foregroundStyle(.blue)
                .frame(width: 44, height: 44)
                .padding(.trailing, 4)
                .accessibilityLabel("Task")
                .accessibilityHidden(true)

            VStack(alignment: .leading, spacing: 6) {
                // Header row: slug, priority, state
                HStack(spacing: 8) {
                    if project != nil {
                        Text(task.slugShort)
                            .font(.caption)
                            .foregroundStyle(.secondary)
                            .padding(.horizontal, 6)
                            .padding(.vertical, 2)
                            .background(Color.secondary.opacity(0.1))
                            .cornerRadius(4)
                    } else {
                        // Project was deleted
                        Text("(Project deleted)")
                            .font(.caption)
                            .foregroundStyle(.tertiary)
                            .italic()
                    }

                    if let priority = task.priority {
                        Text(priority.displayName)
                            .font(.caption)
                            .padding(.horizontal, 6)
                            .padding(.vertical, 2)
                            .background(priorityColor(priority).opacity(0.2))
                            .foregroundStyle(priorityColor(priority))
                            .cornerRadius(4)
                    }

                    Spacer()

                    if let state = state {
                        HStack(spacing: 4) {
                            Circle()
                                .fill(colorFromHex(state.color))
                                .frame(width: 8, height: 8)
                            Text(state.name)
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                    }
                }

                // Title
                Text(EmojiRenderer.render(task.title.isEmpty ? "Untitled Task" : task.title))
                    .font(.body)
                    .lineLimit(2)

                // Type icon
                if let type = type {
                    Label {
                        Text(type.name)
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    } icon: {
                        Text(type.icon ?? "📋")
                            .font(.caption)
                    }
                }
            }
            .padding(.vertical, 8)
        }
    }

    // MARK: - Helper Functions

    private func priorityColor(_ priority: TaskPriority) -> Color {
        switch priority {
        case .highest: return .red
        case .high: return .orange
        case .medium: return .yellow
        case .low: return .blue
        case .lowest: return .gray
        }
    }

    private func colorFromHex(_ hex: String) -> Color {
        let cleanHex = hex.trimmingCharacters(in: CharacterSet.alphanumerics.inverted)
        var rgb: UInt64 = 0
        Scanner(string: cleanHex).scanHexInt64(&rgb)

        let r = Double((rgb & 0xFF0000) >> 16) / 255.0
        let g = Double((rgb & 0x00FF00) >> 8) / 255.0
        let b = Double(rgb & 0x0000FF) / 255.0

        return Color(red: r, green: g, blue: b)
    }
}
