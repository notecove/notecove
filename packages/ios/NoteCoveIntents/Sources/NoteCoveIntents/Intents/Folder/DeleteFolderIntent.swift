import AppIntents

public struct DeleteFolderIntent: AppIntent {
    public static let title: LocalizedStringResource = "Delete Folder"
    public static let description = IntentDescription("Delete a folder from NoteCove.")

    @Parameter(title: "Folder")
    public var folder: FolderEntity

    public init() {}

    public func perform() async throws -> some ProvidesDialog & IntentResult {
        guard let service = IntentDependencies.service else {
            throw IntentError.serviceUnavailable
        }
        let folderName = folder.name
        try await service.deleteFolder(id: folder.id, storageDirectoryId: folder.storageDirectoryId)
        return .result(dialog: "Deleted folder \"\(folderName)\".")
    }
}
