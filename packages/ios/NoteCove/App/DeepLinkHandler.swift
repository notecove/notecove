import Foundation

/// Destination parsed from a notecove:// deep link URL.
enum DeepLinkDestination: Equatable {
    case note(id: String)
    case task(id: String)
}

/// Parses notecove:// URLs into typed deep link destinations.
///
/// Supported URLs:
///   notecove://note/{noteId}  → opens the note editor for the given note
///   notecove://task/{taskId}  → opens the task detail view for the given task
enum DeepLinkHandler {
    static func parse(_ url: URL) -> DeepLinkDestination? {
        guard url.scheme == "notecove" else { return nil }
        let host = url.host ?? ""
        // pathComponents includes "/" as the first element; the actual id is at index 1
        let pathComponents = url.pathComponents.filter { $0 != "/" }
        guard let id = pathComponents.first, !id.isEmpty else { return nil }
        switch host {
        case "note": return .note(id: id)
        case "task": return .task(id: id)
        default: return nil
        }
    }
}
