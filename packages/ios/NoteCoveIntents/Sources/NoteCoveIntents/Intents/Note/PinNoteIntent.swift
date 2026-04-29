import AppIntents

public struct PinNoteIntent: AppIntent {
    public static let title: LocalizedStringResource = "Pin Note"
    public static let description = IntentDescription("Pin or unpin a note in NoteCove.")

    @Parameter(title: "Note")
    public var note: NoteEntity

    @Parameter(title: "Pinned", default: true)
    public var pinned: Bool

    public init() {}

    public func perform() async throws -> some ReturnsValue<NoteEntity> & ProvidesDialog & IntentResult {
        guard let service = IntentDependencies.service else {
            throw IntentError.serviceUnavailable
        }
        let result = try await service.setNotePinned(
            id: note.id,
            storageDirectoryId: note.storageDirectoryId,
            pinned: pinned
        )
        let action = pinned ? "Pinned" : "Unpinned"
        return .result(value: NoteEntity(from: result), dialog: "\(action) \"\(result.title)\".")
    }
}
