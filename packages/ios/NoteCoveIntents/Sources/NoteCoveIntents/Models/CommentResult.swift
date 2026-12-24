import Foundation

public struct CommentResult: Sendable {
    public let id: String
    public let taskId: String
    public let content: String
    public let created: Date

    public init(id: String, taskId: String, content: String, created: Date) {
        self.id = id
        self.taskId = taskId
        self.content = content
        self.created = created
    }
}
