import SwiftUI

/// A single column in the Kanban board
struct KanbanColumnView: View {
    let columnName: String
    let columnColor: Color?
    let tasks: [NCTask]
    let project: Project
    /// One-line description of the column's sort, nil when the column is not sorted (GH #54)
    var sortSummary: String?
    let onDrop: (String) -> Void
    var onMoveTaskToState: ((String, String) -> Void)?
    var onFocusSubtree: ((String) -> Void)?

    var body: some View {
        VStack(spacing: 0) {
            // Column header
            HStack(spacing: 8) {
                if let color = columnColor {
                    Circle()
                        .fill(color)
                        .frame(width: 10, height: 10)
                        .accessibilityHidden(true)
                }

                VStack(alignment: .leading, spacing: 2) {
                    Text(columnName)
                        .font(.headline)
                        .lineLimit(1)

                    if let sortSummary {
                        Text(sortSummary)
                            .font(.caption2)
                            .foregroundStyle(.ncSecondary)
                            .lineLimit(2)
                            .accessibilityIdentifier("column-sort-summary")
                    }
                }

                Text("\(tasks.count)")
                    .font(.caption)
                    .foregroundStyle(.ncSecondary)
                    .padding(.horizontal, 6)
                    .padding(.vertical, 2)
                    .background(Color.secondary.opacity(0.15))
                    .cornerRadius(10)
                    .accessibilityHidden(true)

                Spacer()
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .background(Color(.secondarySystemBackground))
            .accessibilityElement(children: .combine)
            .accessibilityLabel(
                "\(columnName) column, \(tasks.count) task" + (tasks.count == 1 ? "" : "s")
                    + (sortSummary.map { ", \($0)" } ?? "")
            )

            Divider()

            // Task cards
            ScrollView(.vertical, showsIndicators: false) {
                LazyVStack(spacing: 8) {
                    ForEach(tasks) { task in
                        KanbanTaskCard(
                            task: task,
                            project: project,
                            onMoveToState: { stateId in onMoveTaskToState?(task.id, stateId) },
                            onFocusSubtree: onFocusSubtree.map { cb in { cb(task.id) } }
                        )
                    }
                }
                .padding(8)
            }
        }
        .frame(width: 280)
        .background(Color(.secondarySystemGroupedBackground))
        .cornerRadius(12)
        .dropDestination(for: String.self) { droppedItems, _ in
            guard let taskId = droppedItems.first else { return false }
            onDrop(taskId)
            return true
        }
    }
}
