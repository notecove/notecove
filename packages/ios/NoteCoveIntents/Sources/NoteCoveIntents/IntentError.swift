import Foundation

public enum IntentError: LocalizedError, Sendable {
    case serviceUnavailable
    case noteNotFound(id: String)
    case folderNotFound(id: String)
    case taskNotFound(id: String)
    case projectNotFound(id: String)
    case invalidState(name: String, validStates: [String])
    case crossSDMoveNotSupported
    case operationFailed(String)

    public var errorDescription: String? {
        switch self {
        case .serviceUnavailable:
            return "NoteCove service is not available. Please open NoteCove and try again."
        case .noteNotFound(let id):
            return "Note not found: \(id)"
        case .folderNotFound(let id):
            return "Folder not found: \(id)"
        case .taskNotFound(let id):
            return "Task not found: \(id)"
        case .projectNotFound(let id):
            return "Project not found: \(id)"
        case .invalidState(let name, let valid):
            return "Invalid state '\(name)'. Valid states: \(valid.joined(separator: ", "))"
        case .crossSDMoveNotSupported:
            return "Moving a note to a folder in a different storage location is not supported."
        case .operationFailed(let msg):
            return msg
        }
    }
}
