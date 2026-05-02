import AppIntents

public struct ShowNoteIntent: AppIntent {
    public static let title: LocalizedStringResource = "Show Note"
    public static let description = IntentDescription("Open a note in NoteCove.")
    public static let openAppWhenRun: Bool = true

    @Parameter(title: "Note")
    public var note: NoteEntity

    public init() {}

    public func perform() async throws -> some IntentResult {
        guard let service = IntentDependencies.service else {
            throw IntentError.serviceUnavailable
        }
        try await service.navigateToNote(id: note.id)
        return .result()
    }
}
