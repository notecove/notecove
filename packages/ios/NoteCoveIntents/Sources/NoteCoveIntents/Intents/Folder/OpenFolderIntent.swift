import AppIntents

public struct OpenFolderIntent: AppIntent {
    public static let title: LocalizedStringResource = "Open Folder"
    public static let description = IntentDescription("Open a folder in NoteCove.")
    public static let openAppWhenRun: Bool = true

    @Parameter(title: "Folder")
    public var folder: FolderEntity

    public init() {}

    public func perform() async throws -> some IntentResult {
        let service = try await IntentDependencies.resolveService()
        try await service.navigateToFolder(id: folder.id, sdId: folder.storageDirectoryId)
        return .result()
    }
}
