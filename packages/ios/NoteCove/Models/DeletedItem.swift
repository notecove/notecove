import Foundation

/// Unified model for items in Recently Deleted folder
/// Can represent either a deleted note or deleted task
enum DeletedItem: Identifiable, Hashable {
    case note(Note)
    case task(NCTask, project: Project?)

    var id: String {
        switch self {
        case .note(let note):
            return note.id
        case .task(let task, _):
            return task.id
        }
    }

    var modifiedAt: Date {
        switch self {
        case .note(let note):
            return note.modifiedAt
        case .task(let task, _):
            return task.modifiedAt
        }
    }

    var isTask: Bool {
        if case .task = self {
            return true
        }
        return false
    }

    var sdId: String {
        switch self {
        case .note(let note):
            return note.sdId
        case .task(let task, _):
            return task.sdId
        }
    }

    // MARK: - Hashable

    func hash(into hasher: inout Hasher) {
        hasher.combine(id)
    }

    static func == (lhs: DeletedItem, rhs: DeletedItem) -> Bool {
        lhs.id == rhs.id
    }
}
