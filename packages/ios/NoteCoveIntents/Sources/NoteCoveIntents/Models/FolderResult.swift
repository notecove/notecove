public struct FolderResult: Sendable {
    public let id: String
    public let name: String
    public let parentId: String?
    public let storageDirectoryId: String

    public init(id: String, name: String, parentId: String?, storageDirectoryId: String) {
        self.id = id
        self.name = name
        self.parentId = parentId
        self.storageDirectoryId = storageDirectoryId
    }
}
