import AppIntents

public struct AppendToNoteIntent: AppIntent {
    public static let title: LocalizedStringResource = "Append to Note"
    public static let description = IntentDescription("Append text to an existing note in NoteCove.")

    @Parameter(title: "Note")
    public var note: NoteEntity

    @Parameter(title: "Text")
    public var text: String

    @Parameter(title: "Format")
    public var format: ContentFormatAppEnum?

    public init() {}

    public func perform() async throws -> some ReturnsValue<NoteEntity> & ProvidesDialog & IntentResult {
        guard let service = IntentDependencies.service else {
            throw IntentError.serviceUnavailable
        }
        let fmt = format?.contentFormat ?? .plainText
        let result = try await service.appendToNote(id: note.id, text: text, format: fmt)
        return .result(value: NoteEntity(from: result), dialog: "Appended to \"\(result.title)\".")
    }
}
