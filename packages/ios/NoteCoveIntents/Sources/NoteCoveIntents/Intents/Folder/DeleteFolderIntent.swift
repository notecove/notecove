import AppIntents

public struct DeleteFolderIntent: AppIntent {
    public static let title: LocalizedStringResource = "Delete Folder"
    public static let description = IntentDescription("Delete a folder from NoteCove.")

    @Parameter(title: "Folder")
    public var folder: FolderEntity

    public init() {}

    public func perform() async throws -> some IntentResult {
        let service = try await IntentDependencies.resolveService()
        try await service.deleteFolder(id: folder.id, storageDirectoryId: folder.storageDirectoryId)
        return .result()
    }
}
