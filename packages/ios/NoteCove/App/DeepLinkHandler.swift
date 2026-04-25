import Foundation

/// Destination parsed from a notecove:// deep link URL.
enum DeepLinkDestination: Equatable {
    case note(id: String)
    case task(id: String)
    /// Open the new task creation form, optionally pre-selecting a project.
    case newTask(projectId: String?)
    case smartFolder(id: String)
}

/// Parses notecove:// URLs into typed deep link destinations.
///
/// Supported URLs:
///   notecove://note/{noteId}             → opens the note editor for the given note
///   notecove://task/{taskId}             → opens the task detail view for the given task
///   notecove://new-task                  → opens new task form (user picks project)
///   notecove://new-task/{projectId}      → opens new task form pre-populated with the given project
///   notecove://smart-folder/{folderId}   → opens the smart folder view for the given folder
enum DeepLinkHandler {
    static func parse(_ url: URL) -> DeepLinkDestination? {
        guard url.scheme == "notecove" else { return nil }
        let host = url.host ?? ""
        // pathComponents includes "/" as the first element; the actual id is at index 1
        let pathComponents = url.pathComponents.filter { $0 != "/" }
        let firstComponent = pathComponents.first
        switch host {
        case "note":
            guard let id = firstComponent, !id.isEmpty else { return nil }
            return .note(id: id)
        case "task":
            guard let id = firstComponent, !id.isEmpty else { return nil }
            return .task(id: id)
        case "new-task":
            let projectId = firstComponent.flatMap { $0.isEmpty ? nil : $0 }
            return .newTask(projectId: projectId)
        case "smart-folder":
            guard let id = firstComponent, !id.isEmpty else { return nil }
            return .smartFolder(id: id)
        default:
            return nil
        }
    }
}
