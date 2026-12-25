import AppIntents
import CoreSpotlight
import UniformTypeIdentifiers

public struct NoteEntity: AppEntity, IndexedEntity, Sendable {
    public typealias DefaultQueryType = NoteQuery

    public static var defaultQuery = NoteQuery()
    public static var typeDisplayRepresentation: TypeDisplayRepresentation = "Note"

    public var id: String
    public var title: String
    public var folderId: String?
    public var storageDirectoryId: String

    public var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(title: LocalizedStringResource(stringLiteral: title.isEmpty ? id : title))
    }

    public var attributeSet: CSSearchableItemAttributeSet {
        let set = CSSearchableItemAttributeSet(contentType: .text)
        set.title = title.isEmpty ? id : title
        return set
    }

    public init(id: String, title: String, folderId: String? = nil, storageDirectoryId: String) {
        self.id = id
        self.title = title
        self.folderId = folderId
        self.storageDirectoryId = storageDirectoryId
    }

    public init(from result: NoteResult) {
        self.id = result.id
        self.title = result.title
        self.folderId = result.folderId
        self.storageDirectoryId = result.storageDirectoryId
    }
}
