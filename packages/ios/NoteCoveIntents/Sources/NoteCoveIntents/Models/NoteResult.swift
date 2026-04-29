import Foundation

public struct NoteResult: Sendable {
    public let id: String
    public let title: String
    public let folderId: String?
    public let storageDirectoryId: String
    public let pinned: Bool
    public let created: Date
    public let modified: Date

    public init(
        id: String,
        title: String,
        folderId: String?,
        storageDirectoryId: String,
        pinned: Bool,
        created: Date,
        modified: Date
    ) {
        self.id = id
        self.title = title
        self.folderId = folderId
        self.storageDirectoryId = storageDirectoryId
        self.pinned = pinned
        self.created = created
        self.modified = modified
    }
}
