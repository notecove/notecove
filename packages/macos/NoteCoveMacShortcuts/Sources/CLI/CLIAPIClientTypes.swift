import Foundation

// MARK: - Errors

public enum CLIAPIError: Error, Sendable {
    case httpError(statusCode: Int, message: String)
    case decodingError(underlying: Error)
    case transportError(underlying: Error)
}

// MARK: - Response types (mirrors Electron CLI JSON)

public struct CLINoteResponse: Decodable, Sendable {
    public let id: String
    public let title: String
    public let sdId: String
    public let folderId: String?
    public let created: Int64
    public let modified: Int64
    public let deleted: Bool
    public let pinned: Bool
}

public struct CLINotesListResponse: Decodable, Sendable {
    public let notes: [CLINoteResponse]
}

public struct CLIFolderResponse: Decodable, Sendable {
    public let id: String
    public let name: String
    public let sdId: String
    public let parentId: String?
}

public struct CLIFoldersListResponse: Decodable, Sendable {
    public let folders: [CLIFolderResponse]
}

public struct CLITaskResponse: Decodable, Sendable {
    public let id: String
    public let title: String
    public let projectId: String
    public let stateId: String
    public let stateName: String?
    public let priority: Int?
    public let folderId: String?
    public let sdId: String
    public let blockerCount: Int?
    public let created: Int64
    public let modified: Int64
}

public struct CLIProjectResponse: Decodable, Sendable {
    public let id: String
    public let name: String
    public let slugPrefix: String
    public let states: [CLIStateResponse]?
}

public struct CLIStateResponse: Decodable, Sendable {
    public let id: String
    public let name: String
    public let isTerminal: Bool
}

public struct CLIStorageDirResponse: Decodable, Sendable {
    public let id: String
    public let name: String
    public let path: String
    public let encrypted: Bool
    public let locked: Bool
}

public struct CLISpotlightIndexEncryptedSettingResponse: Decodable, Sendable {
    public let enabled: Bool
    public let forcedOff: Bool
}

public struct CLISuccessResponse: Decodable, Sendable {
    public let success: Bool
}

public struct CLISearchResultResponse: Decodable, Sendable {
    public let id: String
    public let type: String
    public let title: String
    public let sdId: String?
    public let projectId: String?
    public let folderId: String?
    public let score: Double?
}

public struct CLISearchResponse: Decodable, Sendable {
    public let results: [CLISearchResultResponse]
}

public struct CLICommentAuthorResponse: Decodable, Sendable {
    public let id: String
    public let name: String
    public let handle: String
}

public struct CLICommentThreadResponse: Decodable, Sendable {
    public let id: String
    public let content: String
    public let created: Int64
    public let author: CLICommentAuthorResponse
}

public struct CLICreateCommentResponse: Decodable, Sendable {
    public let success: Bool
    public let threadId: String
    public let thread: CLICommentThreadResponse
}

// MARK: - Input types

public struct CLINoteUpdateInput: Sendable {
    public let title: String?
    public let content: String?
    public let appendContent: String?
    public let contentFormat: String?
    public let pinned: Bool?
    public let folderId: String?
    public let replace: Bool

    public init(title: String?, content: String?, appendContent: String?,
                contentFormat: String?, pinned: Bool?, folderId: String?, replace: Bool) {
        self.title = title
        self.content = content
        self.appendContent = appendContent
        self.contentFormat = contentFormat
        self.pinned = pinned
        self.folderId = folderId
        self.replace = replace
    }

    var asJSON: [String: Any] {
        var d: [String: Any] = [:]
        if let v = title { d["title"] = v }
        if let v = content { d["content"] = v }
        if let v = appendContent { d["appendContent"] = v }
        if let v = contentFormat { d["contentFormat"] = v }
        if let v = pinned { d["pinned"] = v }
        if let v = folderId { d["folderId"] = v }
        return d
    }
}

public struct CLITaskUpdateInput: Sendable {
    public let title: String?
    public let stateId: String?
    public let priority: Int?

    public init(title: String?, stateId: String?, priority: Int?) {
        self.title = title
        self.stateId = stateId
        self.priority = priority
    }

    var asJSON: [String: Any] {
        var d: [String: Any] = [:]
        if let v = title { d["title"] = v }
        if let v = stateId { d["stateId"] = v }
        if let v = priority { d["priority"] = v }
        return d
    }
}
