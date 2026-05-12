import AppIntents

public struct FindNoteByTitleIntent: AppIntent {
    public static let title: LocalizedStringResource = "Find Note by Title"
    public static let description = IntentDescription("Find notes in NoteCove whose title contains the given text.")

    @Parameter(title: "Title")
    public var title: String

    @Parameter(title: "Folder")
    public var folder: FolderEntity?

    public static var parameterSummary: some ParameterSummary {
        Summary("Find note matching \(\.$title)") {
            \.$folder
        }
    }

    public init() {}

    public func perform() async throws -> some ReturnsValue<[NoteEntity]> & IntentResult {
        guard let service = IntentDependencies.service else {
            throw IntentError.serviceUnavailable
        }
        let notes = try await service.findNotesByTitle(
            title: title,
            folderId: folder?.id,
            storageDirectoryId: folder?.storageDirectoryId
        )
        return .result(value: notes.map { NoteEntity(from: $0) })
    }
}
