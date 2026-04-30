import AppIntents

public struct UnifiedSearchIntent: AppIntent {
    public static let title: LocalizedStringResource = "Search NoteCove"
    public static let description = IntentDescription("Search across notes and tasks in NoteCove.")

    @Parameter(title: "Search")
    public var searchQuery: String

    @Parameter(title: "Type Filter")
    public var typeFilter: SearchTypeFilterAppEnum?

    @Parameter(title: "Folder")
    public var folder: FolderEntity?

    @Parameter(title: "Limit")
    public var limit: Int?

    public init() {}

    public func perform() async throws -> some ReturnsValue<[SearchResultEntity]> & IntentResult {
        guard let service = IntentDependencies.service else {
            throw IntentError.serviceUnavailable
        }
        let filter = typeFilter?.searchTypeFilter ?? .all
        let items = try await service.unifiedSearch(
            query: searchQuery,
            typeFilter: filter,
            folderId: folder?.id,
            limit: limit ?? 20
        )
        return .result(value: items.map { item in
            switch item.item {
            case .note(let note): return SearchResultEntity(from: note)
            case .task(let task): return SearchResultEntity(from: task)
            }
        })
    }
}
