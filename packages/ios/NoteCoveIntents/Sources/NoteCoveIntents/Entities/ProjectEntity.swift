import AppIntents

public struct ProjectEntity: AppEntity, Sendable {
    public typealias DefaultQueryType = ProjectQuery

    public static var defaultQuery = ProjectQuery()
    public static var typeDisplayRepresentation: TypeDisplayRepresentation = "Project"

    public var id: String
    public var name: String
    public var slugPrefix: String

    public var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(title: LocalizedStringResource(stringLiteral: name.isEmpty ? id : name))
    }

    public init(id: String, name: String, slugPrefix: String) {
        self.id = id
        self.name = name
        self.slugPrefix = slugPrefix
    }

    public init(from result: ProjectResult) {
        self.id = result.id
        self.name = result.name
        self.slugPrefix = result.slugPrefix
    }
}
