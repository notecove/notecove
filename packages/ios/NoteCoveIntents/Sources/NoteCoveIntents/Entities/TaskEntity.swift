import AppIntents
import CoreSpotlight
import UniformTypeIdentifiers

public struct TaskEntity: AppEntity, IndexedEntity, Sendable {
    public typealias DefaultQueryType = TaskQuery

    public static var defaultQuery = TaskQuery()
    public static var typeDisplayRepresentation: TypeDisplayRepresentation = "Task"

    public var id: String
    public var title: String
    public var projectId: String
    public var stateId: String
    public var storageDirectoryId: String

    public var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(title: LocalizedStringResource(stringLiteral: title.isEmpty ? id : title))
    }

    public var attributeSet: CSSearchableItemAttributeSet {
        let set = CSSearchableItemAttributeSet(contentType: .item)
        set.title = title.isEmpty ? id : title
        return set
    }

    public init(id: String, title: String, projectId: String, stateId: String, storageDirectoryId: String) {
        self.id = id
        self.title = title
        self.projectId = projectId
        self.stateId = stateId
        self.storageDirectoryId = storageDirectoryId
    }

    public init(from result: TaskResult) {
        self.id = result.id
        self.title = result.title
        self.projectId = result.projectId
        self.stateId = result.stateId
        self.storageDirectoryId = result.storageDirectoryId
    }
}
