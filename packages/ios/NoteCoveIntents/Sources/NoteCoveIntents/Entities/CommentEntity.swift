import AppIntents

public struct CommentEntity: AppEntity, Sendable {
    public typealias DefaultQueryType = CommentQuery

    public static var defaultQuery = CommentQuery()
    public static var typeDisplayRepresentation: TypeDisplayRepresentation = "Comment"

    public var id: String
    public var content: String

    public var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(title: LocalizedStringResource(stringLiteral: content.isEmpty ? id : content))
    }

    public init(id: String, content: String) {
        self.id = id
        self.content = content
    }

    public init(from result: CommentResult) {
        self.id = result.id
        self.content = result.content
    }
}
