import AppIntents

public struct MoveNoteToFolderIntent: AppIntent {
    public static let title: LocalizedStringResource = "Move Note to Folder"
    public static let description = IntentDescription(
        "Move a note to a different folder within the same storage location. Cross-location moves are not supported."
    )

    @Parameter(title: "Note")
    public var note: NoteEntity

    @Parameter(title: "Destination Folder")
    public var folder: FolderEntity

    public init() {}

    public func perform() async throws -> some ReturnsValue<NoteEntity> & ProvidesDialog & IntentResult {
        guard let service = IntentDependencies.service else {
            throw IntentError.serviceUnavailable
        }
        let result = try await service.moveNote(
            id: note.id,
            toFolderId: folder.id,
            storageDirectoryId: note.storageDirectoryId
        )
        return .result(value: NoteEntity(from: result), dialog: "Moved \"\(result.title)\" to \"\(folder.name)\".")
    }
}
