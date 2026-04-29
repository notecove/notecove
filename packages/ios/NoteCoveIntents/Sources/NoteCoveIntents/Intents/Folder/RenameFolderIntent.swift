import AppIntents

public struct RenameFolderIntent: AppIntent {
    public static let title: LocalizedStringResource = "Rename Folder"
    public static let description = IntentDescription("Rename a folder in NoteCove.")

    @Parameter(title: "Folder")
    public var folder: FolderEntity

    @Parameter(title: "New Name")
    public var newName: String

    public init() {}

    public func perform() async throws -> some ReturnsValue<FolderEntity> & ProvidesDialog & IntentResult {
        guard let service = IntentDependencies.service else {
            throw IntentError.serviceUnavailable
        }
        let result = try await service.renameFolder(
            id: folder.id,
            storageDirectoryId: folder.storageDirectoryId,
            newName: newName
        )
        return .result(value: FolderEntity(from: result), dialog: "Renamed folder to \"\(result.name)\".")
    }
}
