import AppIntents
import CoreSpotlight
import UniformTypeIdentifiers

public struct FolderEntity: AppEntity, IndexedEntity, Sendable {
    public typealias DefaultQueryType = FolderQuery

    public static var defaultQuery = FolderQuery()
    public static var typeDisplayRepresentation: TypeDisplayRepresentation = "Folder"

    public var id: String
    public var name: String
    public var storageDirectoryId: String

    public var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(title: LocalizedStringResource(stringLiteral: name.isEmpty ? id : name))
    }

    public var attributeSet: CSSearchableItemAttributeSet {
        let set = CSSearchableItemAttributeSet(contentType: .folder)
        set.title = name.isEmpty ? id : name
        return set
    }

    public init(id: String, name: String, storageDirectoryId: String) {
        self.id = id
        self.name = name
        self.storageDirectoryId = storageDirectoryId
    }

    public init(from result: FolderResult) {
        self.id = result.id
        self.name = result.name
        self.storageDirectoryId = result.storageDirectoryId
    }
}
