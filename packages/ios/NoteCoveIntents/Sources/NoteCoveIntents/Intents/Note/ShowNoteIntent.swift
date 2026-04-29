import AppIntents
import UIKit

public struct ShowNoteIntent: AppIntent {
    public static let title: LocalizedStringResource = "Show Note"
    public static let description = IntentDescription("Open a note in NoteCove.")
    public static let openAppWhenRun: Bool = true

    @Parameter(title: "Note")
    public var note: NoteEntity

    public init() {}

    public func perform() async throws -> some IntentResult & ProvidesDialog {
        guard IntentDependencies.service != nil else {
            throw IntentError.serviceUnavailable
        }
        let noteId = note.id
        let noteTitle = note.title
        guard let url = URL(string: "notecove://note/\(noteId)") else {
            throw IntentError.operationFailed("Could not construct deep link for note.")
        }
        await MainActor.run {
            UIApplication.shared.open(url, options: [:], completionHandler: nil)
        }
        return .result(dialog: "Opening \"\(noteTitle)\".")
    }
}
