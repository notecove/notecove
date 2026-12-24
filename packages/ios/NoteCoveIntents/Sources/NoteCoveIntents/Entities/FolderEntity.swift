import AppIntents

public struct FolderEntity: AppEntity, Sendable {
    public typealias DefaultQueryType = FolderQuery

    public static var defaultQuery = FolderQuery()
    public static var typeDisplayRepresentation: TypeDisplayRepresentation = "Folder"

    public var id: String
    public var name: String
    public var storageDirectoryId: String

    public var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(title: LocalizedStringResource(stringLiteral: name.isEmpty ? id : name))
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
