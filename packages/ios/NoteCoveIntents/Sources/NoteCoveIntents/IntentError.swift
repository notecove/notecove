import Foundation

public enum IntentError: LocalizedError, Sendable {
    case serviceUnavailable
    case noteNotFound(id: String)
    case folderNotFound(id: String)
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
        case .crossSDMoveNotSupported:
            return "Moving a note to a folder in a different storage location is not supported."
        case .operationFailed(let msg):
            return msg
        }
    }
}
