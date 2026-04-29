import AppIntents

public struct CreateNoteIntent: AppIntent {
    public static let title: LocalizedStringResource = "Create Note"
    public static let description = IntentDescription("Create a new note in NoteCove.")

    @Parameter(title: "Title")
    public var noteTitle: String

    @Parameter(title: "Content")
    public var content: String?

    @Parameter(title: "Content Format")
    public var contentFormat: ContentFormatAppEnum?

    @Parameter(title: "Folder")
    public var folder: FolderEntity?

    public init() {}

    public func perform() async throws -> some ReturnsValue<NoteEntity> & ProvidesDialog & IntentResult {
        guard let service = IntentDependencies.service else {
            throw IntentError.serviceUnavailable
        }
        let fmt = contentFormat?.contentFormat ?? .plainText
        let result = try await service.createNote(
            title: noteTitle,
            content: content,
            contentFormat: fmt,
            folderId: folder?.id,
            storageDirectoryId: folder?.storageDirectoryId
        )
        return .result(value: NoteEntity(from: result), dialog: "Created \"\(result.title)\".")
    }
}
