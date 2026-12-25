import AppIntents
import CoreSpotlight
import UniformTypeIdentifiers

public struct ProjectEntity: AppEntity, IndexedEntity, Sendable {
    public typealias DefaultQueryType = ProjectQuery

    public static var defaultQuery = ProjectQuery()
    public static var typeDisplayRepresentation: TypeDisplayRepresentation = "Project"

    public var id: String
    public var name: String
    public var slugPrefix: String

    public var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(title: LocalizedStringResource(stringLiteral: name.isEmpty ? id : name))
    }

    public var attributeSet: CSSearchableItemAttributeSet {
        let set = CSSearchableItemAttributeSet(contentType: .folder)
        set.title = name.isEmpty ? id : name
        return set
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
