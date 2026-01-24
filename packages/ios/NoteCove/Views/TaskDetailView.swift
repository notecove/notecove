import SwiftUI
import GRDB
import Combine

/// Detailed view of a task showing all metadata, content, relationships, and comments
struct TaskDetailView: View {
    let task: Task
    let project: Project

    @State private var contentPreview: String = ""
    @State private var parentTask: Task?
    @State private var childTasks: [Task] = []
    @State private var blockerTasks: [Task] = []
    @State private var discoveredFromTasks: [Task] = []
    @State private var comments: [Comment] = []
    @State private var isLoading = true

    @ObservedObject private var dbManager = DatabaseManager.shared

    var state: StateConfig? {
        project.states.first { $0.id == task.stateId }
    }

    var type: TypeConfig? {
        guard let typeId = task.typeId else { return nil }
        return project.types.first { $0.id == typeId }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                // Task header
                taskHeader

                Divider()

                // Metadata section
                metadataSection

                // Content/Description section
                if !contentPreview.isEmpty {
                    Divider()
                    contentSection
                }

                // Relationships section
                if parentTask != nil || !childTasks.isEmpty || !blockerTasks.isEmpty || !discoveredFromTasks.isEmpty {
                    Divider()
                    relationshipsSection
                }

                // Comments section
                if !comments.isEmpty {
                    Divider()
                    commentsSection
                }
            }
            .padding()
        }
        .navigationTitle("Task Details")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear {
            loadTaskDetails()
        }
    }

    private var taskHeader: some View {
        VStack(alignment: .leading, spacing: 12) {
            // Slug and state
            HStack {
                Text(task.slugShort)
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .fontDesign(.monospaced)

                Spacer()

                if let state = state {
                    HStack(spacing: 6) {
                        Circle()
                            .fill(colorFromHex(state.color))
                            .frame(width: 10, height: 10)
                        Text(state.name)
                            .font(.subheadline)
                    }
                    .padding(.horizontal, 10)
                    .padding(.vertical, 5)
                    .background(colorFromHex(state.color).opacity(0.1))
                    .cornerRadius(8)
                }
            }

            // Title
            Text(task.title.isEmpty ? "Untitled Task" : task.title)
                .font(.title2)
                .fontWeight(.semibold)
        }
    }

    private var metadataSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Metadata")
                .font(.headline)

            VStack(spacing: 0) {
                MetadataRow(label: "Project", value: project.name)

                if let state = state {
                    MetadataRow(label: "State", value: state.name)
                }

                if let type = type {
                    let typeDisplay = type.icon.map { "\($0) \(type.name)" } ?? type.name
                    MetadataRow(label: "Type", value: typeDisplay)
                }

                if let priority = task.priority {
                    MetadataRow(label: "Priority", value: priority.displayName)
                }

                if let color = task.color {
                    HStack {
                        Text("Color")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)

                        Spacer()

                        HStack(spacing: 6) {
                            Circle()
                                .fill(taskColorToSwiftUI(color))
                                .frame(width: 12, height: 12)
                            Text(color.capitalized)
                                .font(.subheadline)
                        }
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, 10)
                }

                MetadataRow(label: "Created", value: formatDate(task.createdAt))
                MetadataRow(label: "Modified", value: formatDate(task.modifiedAt))
            }
            .background(Color.secondary.opacity(0.05))
            .cornerRadius(10)
        }
    }

    private var contentSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Description")
                .font(.headline)

            Text(contentPreview)
                .font(.body)
                .padding(12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color.secondary.opacity(0.05))
                .cornerRadius(10)
        }
    }

    private var relationshipsSection: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("Relationships")
                .font(.headline)

            // Parent task
            if let parent = parentTask {
                RelationshipGroup(title: "Parent Task", count: 1) {
                    NavigationLink(destination: TaskDetailView(task: parent, project: project)) {
                        TaskLinkRow(task: parent, project: project)
                    }
                }
            }

            // Subtasks
            if !childTasks.isEmpty {
                RelationshipGroup(title: "Subtasks", count: childTasks.count) {
                    ForEach(childTasks) { child in
                        NavigationLink(destination: TaskDetailView(task: child, project: project)) {
                            TaskLinkRow(task: child, project: project)
                        }
                    }
                }
            }

            // Blocked by
            if !blockerTasks.isEmpty {
                RelationshipGroup(title: "Blocked By", count: blockerTasks.count) {
                    ForEach(blockerTasks) { blocker in
                        NavigationLink(destination: TaskDetailView(task: blocker, project: project)) {
                            TaskLinkRow(task: blocker, project: project)
                        }
                    }
                }
            }

            // Discovered from
            if !discoveredFromTasks.isEmpty {
                RelationshipGroup(title: "Discovered From", count: discoveredFromTasks.count) {
                    ForEach(discoveredFromTasks) { source in
                        NavigationLink(destination: TaskDetailView(task: source, project: project)) {
                            TaskLinkRow(task: source, project: project)
                        }
                    }
                }
            }
        }
    }

    private var commentsSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Discussion (\(comments.count))")
                .font(.headline)

            if comments.isEmpty {
                Text("No comments yet")
                    .font(.body)
                    .foregroundStyle(.secondary)
                    .padding(12)
                    .frame(maxWidth: .infinity, alignment: .center)
                    .background(Color.secondary.opacity(0.05))
                    .cornerRadius(10)
            } else {
                ForEach(comments) { comment in
                    CommentRow(comment: comment)
                }
            }
        }
    }

    private func loadTaskDetails() {
        isLoading = true

        // Load content preview
        if let noteRecord = try? DatabaseManager.shared.getNote(id: task.id) {
            contentPreview = noteRecord.contentPreview
        }

        // Load parent task
        if let parentId = task.parentTaskId {
            if let parentRecord = try? DatabaseManager.shared.getTask(id: parentId) {
                parentTask = Task(from: parentRecord)
            }
        }

        // Load child tasks
        if let children = try? DatabaseManager.shared.getChildTasks(parentId: task.id) {
            childTasks = children.map { Task(from: $0) }
        }

        // Load blocker tasks
        if let blockers = try? DatabaseManager.shared.getBlockerTasks(taskId: task.id) {
            blockerTasks = blockers.map { Task(from: $0) }
        }

        // Load discovered-from tasks
        if let discoveredFrom = try? DatabaseManager.shared.getDiscoveredFromTasks(taskId: task.id) {
            discoveredFromTasks = discoveredFrom.map { Task(from: $0) }
        }

        // Load comments
        if let commentRecords = try? DatabaseManager.shared.getComments(noteId: task.id) {
            comments = commentRecords.map { Comment(from: $0) }
        }

        isLoading = false
    }

    private func formatDate(_ date: Date) -> String {
        let formatter = DateFormatter()
        formatter.dateStyle = .medium
        formatter.timeStyle = .short
        return formatter.string(from: date)
    }

    private func colorFromHex(_ hex: String) -> Color {
        var hexSanitized = hex.trimmingCharacters(in: .whitespacesAndNewlines)
        hexSanitized = hexSanitized.replacingOccurrences(of: "#", with: "")

        var rgb: UInt64 = 0
        Scanner(string: hexSanitized).scanHexInt64(&rgb)

        let r = Double((rgb & 0xFF0000) >> 16) / 255.0
        let g = Double((rgb & 0x00FF00) >> 8) / 255.0
        let b = Double(rgb & 0x0000FF) / 255.0

        return Color(red: r, green: g, blue: b)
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

/// Group of related tasks with a title and count
struct RelationshipGroup<Content: View>: View {
    let title: String
    let count: Int
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(title)
                    .font(.subheadline)
                    .fontWeight(.semibold)
                    .foregroundStyle(.secondary)

                Text("(\(count))")
                    .font(.caption)
                    .foregroundStyle(.tertiary)
            }

            VStack(spacing: 0) {
                content()
            }
            .background(Color.secondary.opacity(0.05))
            .cornerRadius(8)
        }
    }
}

/// Clickable task link with slug, title, and state color
struct TaskLinkRow: View {
    let task: Task
    let project: Project

    var state: StateConfig? {
        project.states.first { $0.id == task.stateId }
    }

    var body: some View {
        HStack(spacing: 12) {
            // State color dot
            if let state = state {
                Circle()
                    .fill(colorFromHex(state.color))
                    .frame(width: 8, height: 8)
            }

            // Slug
            Text(task.slugShort)
                .font(.caption)
                .foregroundStyle(.secondary)
                .fontDesign(.monospaced)

            // Title
            Text(task.title.isEmpty ? "Untitled Task" : task.title)
                .font(.body)
                .foregroundStyle(.primary)
                .lineLimit(1)

            Spacer()

            Image(systemName: "chevron.right")
                .font(.caption)
                .foregroundStyle(.tertiary)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
        .background(Color.clear)
        .contentShape(Rectangle())
    }

    private func colorFromHex(_ hex: String) -> Color {
        var hexSanitized = hex.trimmingCharacters(in: .whitespacesAndNewlines)
        hexSanitized = hexSanitized.replacingOccurrences(of: "#", with: "")

        var rgb: UInt64 = 0
        Scanner(string: hexSanitized).scanHexInt64(&rgb)

        let r = Double((rgb & 0xFF0000) >> 16) / 255.0
        let g = Double((rgb & 0x00FF00) >> 8) / 255.0
        let b = Double(rgb & 0x0000FF) / 255.0

        return Color(red: r, green: g, blue: b)
    }
}

/// Row displaying a metadata key-value pair
struct MetadataRow: View {
    let label: String
    let value: String

    var body: some View {
        HStack {
            Text(label)
                .font(.subheadline)
                .foregroundStyle(.secondary)

            Spacer()

            Text(value)
                .font(.subheadline)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
    }
}

/// Simple comment model (minimal for display only)
struct Comment: Identifiable {
    let id: String
    let authorName: String
    let content: String
    let created: Date

    init(from record: CommentRecord) {
        self.id = record.id
        self.authorName = record.authorProfileId // Placeholder, would need profile lookup
        self.content = record.content
        self.created = Date(timeIntervalSince1970: TimeInterval(record.created) / 1000)
    }
}

/// Comment display row
struct CommentRow: View {
    let comment: Comment

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(comment.authorName)
                    .font(.subheadline)
                    .fontWeight(.semibold)

                Spacer()

                Text(formatRelativeTime(comment.created))
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }

            Text(comment.content)
                .font(.body)
        }
        .padding(12)
        .background(Color.secondary.opacity(0.05))
        .cornerRadius(8)
    }

    private func formatRelativeTime(_ date: Date) -> String {
        let now = Date()
        let diff = now.timeIntervalSince(date)
        let minutes = Int(diff / 60)
        let hours = Int(diff / 3600)
        let days = Int(diff / 86400)

        if minutes < 1 { return "Just now" }
        if minutes < 60 { return "\(minutes)m ago" }
        if hours < 24 { return "\(hours)h ago" }
        if days < 7 { return "\(days)d ago" }

        let formatter = DateFormatter()
        formatter.dateStyle = .medium
        return formatter.string(from: date)
    }
}
