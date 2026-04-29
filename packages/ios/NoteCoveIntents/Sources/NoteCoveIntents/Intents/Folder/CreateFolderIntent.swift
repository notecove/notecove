import AppIntents

public struct CreateFolderIntent: AppIntent {
    public static let title: LocalizedStringResource = "Create Folder"
    public static let description = IntentDescription("Create a new folder in NoteCove.")

    @Parameter(title: "Name")
    public var name: String

    @Parameter(title: "Parent Folder")
    public var parentFolder: FolderEntity?

    public init() {}

    public func perform() async throws -> some ReturnsValue<FolderEntity> & ProvidesDialog & IntentResult {
        guard let service = IntentDependencies.service else {
            throw IntentError.serviceUnavailable
        }
        let result = try await service.createFolder(
            name: name,
            parentFolderId: parentFolder?.id,
            storageDirectoryId: parentFolder?.storageDirectoryId
        )
        return .result(value: FolderEntity(from: result), dialog: "Created folder \"\(result.name)\".")
    }
}
