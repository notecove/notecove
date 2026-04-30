import AppIntents

public enum SearchResultType: String, Sendable, CaseIterable {
    case note
    case task
}

public struct SearchResultEntity: AppEntity, Sendable {
    public typealias DefaultQueryType = SearchResultQuery

    public static var defaultQuery = SearchResultQuery()
    public static var typeDisplayRepresentation: TypeDisplayRepresentation = "Search Result"

    /// Composite ID: "note:<id>" or "task:<id>" to avoid collisions.
    public var id: String
    /// The underlying item ID (note or task).
    public var underlyingId: String
    public var title: String
    public var resultType: SearchResultType
    public var storageDirectoryId: String

    public var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(title: LocalizedStringResource(stringLiteral: title.isEmpty ? underlyingId : title))
    }

    public init(from note: NoteResult) {
        self.id = "note:\(note.id)"
        self.underlyingId = note.id
        self.title = note.title
        self.resultType = .note
        self.storageDirectoryId = note.storageDirectoryId
    }

    public init(from task: TaskResult) {
        self.id = "task:\(task.id)"
        self.underlyingId = task.id
        self.title = task.title
        self.resultType = .task
        self.storageDirectoryId = task.storageDirectoryId
    }
}
