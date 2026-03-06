import Foundation

/// Unified model for items displayed in a folder view (notes and tasks interleaved)
enum FolderContentItem: Identifiable, Hashable {
    case note(Note)
    case task(NCTask, project: Project?)

    var id: String {
        switch self {
        case .note(let note): return "note-\(note.id)"
        case .task(let task, _): return "task-\(task.id)"
        }
    }

    var modifiedAt: Date {
        switch self {
        case .note(let note): return note.modifiedAt
        case .task(let task, _): return task.modifiedAt
        }
    }

    var isPinned: Bool {
        switch self {
        case .note(let note): return note.isPinned
        case .task: return false
        }
    }

    // MARK: - Hashable

    func hash(into hasher: inout Hasher) {
        hasher.combine(id)
    }

    static func == (lhs: FolderContentItem, rhs: FolderContentItem) -> Bool {
        lhs.id == rhs.id
    }
}
