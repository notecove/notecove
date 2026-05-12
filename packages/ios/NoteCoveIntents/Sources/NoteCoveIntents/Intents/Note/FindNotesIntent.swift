import AppIntents

public struct FindNotesIntent: AppIntent {
    public static let title: LocalizedStringResource = "Find Notes"
    public static let description = IntentDescription("Search for notes in NoteCove.")

    @Parameter(title: "Search")
    public var searchQuery: String?

    @Parameter(title: "Folder")
    public var folder: FolderEntity?

    public static var parameterSummary: some ParameterSummary {
        Summary("Find notes matching \(\.$searchQuery)") {
            \.$folder
        }
    }

    public init() {}

    public func perform() async throws -> some ReturnsValue<[NoteEntity]> & IntentResult {
        guard let service = IntentDependencies.service else {
            throw IntentError.serviceUnavailable
        }
        let notes = try await service.findNotes(
            query: searchQuery,
            folderId: folder?.id,
            storageDirectoryId: folder?.storageDirectoryId
        )
        return .result(value: notes.map { NoteEntity(from: $0) })
    }
}
