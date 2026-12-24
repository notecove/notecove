import Foundation

public enum SearchTypeFilter: String, Sendable, CaseIterable {
    case all
    case notes
    case tasks
}

/// Plain data transfer object from the service layer for unified search results.
/// The intent layer converts this to SearchResultEntity for Shortcuts.
public struct SearchResultItem: Sendable {
    public enum ItemType: Sendable {
        case note(NoteResult)
        case task(TaskResult)
    }
    public let item: ItemType

    public init(note: NoteResult) {
        self.item = .note(note)
    }

    public init(task: TaskResult) {
        self.item = .task(task)
    }
}
