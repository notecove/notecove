import Foundation

public struct TaskResult: Sendable {
    public let id: String
    public let title: String
    public let projectId: String
    public let stateId: String
    public let stateName: String
    public let isTerminalState: Bool
    public let priority: Int?
    public let folderId: String?
    public let storageDirectoryId: String
    public let hasBlockers: Bool
    public let created: Date
    public let modified: Date

    public init(
        id: String,
        title: String,
        projectId: String,
        stateId: String,
        stateName: String,
        isTerminalState: Bool,
        priority: Int?,
        folderId: String?,
        storageDirectoryId: String,
        hasBlockers: Bool,
        created: Date,
        modified: Date
    ) {
        self.id = id
        self.title = title
        self.projectId = projectId
        self.stateId = stateId
        self.stateName = stateName
        self.isTerminalState = isTerminalState
        self.priority = priority
        self.folderId = folderId
        self.storageDirectoryId = storageDirectoryId
        self.hasBlockers = hasBlockers
        self.created = created
        self.modified = modified
    }
}
