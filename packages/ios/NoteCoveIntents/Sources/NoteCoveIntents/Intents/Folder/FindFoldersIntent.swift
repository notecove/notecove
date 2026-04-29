import AppIntents

public struct FindFoldersIntent: AppIntent {
    public static let title: LocalizedStringResource = "Find Folders"
    public static let description = IntentDescription("Search for folders in NoteCove.")

    @Parameter(title: "Search")
    public var searchQuery: String?

    public init() {}

    public func perform() async throws -> some ReturnsValue<[FolderEntity]> & IntentResult {
        guard let service = IntentDependencies.service else {
            throw IntentError.serviceUnavailable
        }
        let folders = try await service.findFolders(query: searchQuery, storageDirectoryId: nil)
        return .result(value: folders.map { FolderEntity(from: $0) })
    }
}
