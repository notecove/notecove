import AppIntents

public struct GetNoteContentIntent: AppIntent {
    public static let title: LocalizedStringResource = "Get Note Content"
    public static let description = IntentDescription("Retrieve the content of a note from NoteCove.")

    @Parameter(title: "Note")
    public var note: NoteEntity

    @Parameter(title: "Format")
    public var format: ContentFormatAppEnum?

    public init() {}

    public func perform() async throws -> some ReturnsValue<String> & IntentResult {
        let service = try await IntentDependencies.resolveService()
        let fmt = format?.contentFormat ?? .markdown
        let content = try await service.getNoteContent(id: note.id, format: fmt)
        return .result(value: content)
    }
}
