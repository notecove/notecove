import AppIntents

public struct DeleteNoteIntent: AppIntent {
    public static let title: LocalizedStringResource = "Delete Note"
    public static let description = IntentDescription("Delete a note from NoteCove.")

    @Parameter(title: "Note")
    public var note: NoteEntity

    public init() {}

    public func perform() async throws -> some IntentResult {
        let service = try await IntentDependencies.resolveService()
        try await service.deleteNote(id: note.id, storageDirectoryId: note.storageDirectoryId)
        return .result()
    }
}
