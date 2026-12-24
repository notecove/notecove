import AppIntents

public struct EditNoteIntent: AppIntent {
    public static let title: LocalizedStringResource = "Edit Note"
    public static let description = IntentDescription(
        "Replace the content of a note in NoteCove. Title editing is not supported in this intent."
    )

    @Parameter(title: "Note")
    public var note: NoteEntity

    @Parameter(title: "New Content")
    public var content: String

    @Parameter(title: "Format")
    public var format: ContentFormatAppEnum?

    public init() {}

    public func perform() async throws -> some ReturnsValue<NoteEntity> & IntentResult {
        let service = try await IntentDependencies.resolveService()
        let fmt = format?.contentFormat ?? .plainText
        let result = try await service.editNote(id: note.id, content: content, format: fmt)
        return .result(value: NoteEntity(from: result))
    }
}
