import Foundation

/// HTTP API client for the Electron CLI server, communicating over a Unix domain socket.
/// Stateless — callers are responsible for providing the correct transport and bearer token.
public struct CLIAPIClient: Sendable {
    let transport: any HTTPTransport
    let bearerToken: String

    public init(transport: any HTTPTransport, bearerToken: String) {
        self.transport = transport
        self.bearerToken = bearerToken
    }

    // MARK: - Core request

    private func request<T: Decodable>(method: String, path: String, body: [String: Any]? = nil) async throws -> T {
        var headers: [String: String] = ["Authorization": "Bearer \(bearerToken)"]
        var bodyData: Data?

        if let body {
            bodyData = try JSONSerialization.data(withJSONObject: body)
            headers["Content-Type"] = "application/json"
        }

        let response: HTTPTransportResponse
        do {
            response = try await transport.send(method: method, path: path, headers: headers, body: bodyData)
        } catch {
            throw CLIAPIError.transportError(underlying: error)
        }

        if response.statusCode < 200 || response.statusCode >= 300 {
            let message = (try? JSONDecoder().decode([String: String].self, from: response.body))?["error"]
                ?? String(data: response.body, encoding: .utf8)
                ?? "HTTP \(response.statusCode)"
            throw CLIAPIError.httpError(statusCode: response.statusCode, message: message)
        }

        do {
            return try JSONDecoder().decode(T.self, from: response.body)
        } catch {
            throw CLIAPIError.decodingError(underlying: error)
        }
    }

    // Void variant for endpoints that return { success: true }
    private func voidRequest(method: String, path: String, body: [String: Any]? = nil) async throws {
        let _: CLISuccessResponse = try await request(method: method, path: path, body: body)
    }

    // MARK: - Notes

    public func createNote(folderId: String?, sdId: String?,
                           content: String?, contentFormat: String?) async throws -> CLINoteResponse {
        var body: [String: Any] = [:]
        if let v = folderId { body["folderId"] = v }
        if let v = sdId { body["sdId"] = v }
        if let v = content { body["content"] = v }
        if let v = contentFormat { body["contentFormat"] = v }
        return try await request(method: "POST", path: "/cli/notes", body: body)
    }

    public func getNotes(folderId: String?, sdId: String?) async throws -> [CLINoteResponse] {
        var params: [String] = []
        if let v = folderId { params.append("folderId=\(v)") }
        if let v = sdId { params.append("sdId=\(v)") }
        let path = params.isEmpty ? "/cli/notes" : "/cli/notes?\(params.joined(separator: "&"))"
        let list: CLINotesListResponse = try await request(method: "GET", path: path)
        return list.notes
    }

    public func searchNotesByTitle(title: String, folderId: String?) async throws -> [CLINoteResponse] {
        var params = [
            "title=\(title.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? title)",
            "limit=10000"
        ]
        if let v = folderId { params.append("folderId=\(v)") }
        let path = "/cli/notes?\(params.joined(separator: "&"))"
        let list: CLINotesListResponse = try await request(method: "GET", path: path)
        return list.notes
    }

    public func getNote(id: String) async throws -> CLINoteResponse {
        return try await request(method: "GET", path: "/cli/notes/\(id)?format=markdown")
    }

    public func updateNote(id: String, updates: CLINoteUpdateInput) async throws -> CLINoteResponse {
        return try await request(method: "PATCH", path: "/cli/notes/\(id)", body: updates.asJSON)
    }

    public func deleteNote(id: String) async throws {
        try await voidRequest(method: "DELETE", path: "/cli/notes/\(id)")
    }

    public func setNotePinned(id: String, pinned: Bool) async throws -> CLINoteResponse {
        return try await request(method: "PATCH", path: "/cli/notes/\(id)", body: ["pinned": pinned])
    }

    public func openNote(id: String) async throws {
        try await voidRequest(method: "POST", path: "/cli/open", body: ["noteId": id])
    }

    // MARK: - Folders

    public func getFolders(sdId: String?) async throws -> [CLIFolderResponse] {
        var params: [String] = []
        if let v = sdId { params.append("sdId=\(v)") }
        let path = params.isEmpty ? "/cli/folders" : "/cli/folders?\(params.joined(separator: "&"))"
        let list: CLIFoldersListResponse = try await request(method: "GET", path: path)
        return list.folders
    }

    public func getFolder(id: String) async throws -> CLIFolderResponse {
        return try await request(method: "GET", path: "/cli/folders/\(id)")
    }

    public func createFolder(name: String, parentId: String?, sdId: String) async throws -> CLIFolderResponse {
        var body: [String: Any] = ["name": name, "sdId": sdId]
        if let v = parentId { body["parentId"] = v }
        return try await request(method: "POST", path: "/cli/folders", body: body)
    }

    public func renameFolder(id: String, name: String) async throws -> CLIFolderResponse {
        return try await request(method: "PATCH", path: "/cli/folders/\(id)", body: ["name": name])
    }

    public func deleteFolder(id: String) async throws {
        try await voidRequest(method: "DELETE", path: "/cli/folders/\(id)")
    }

    public func openFolder(id: String) async throws {
        try await voidRequest(method: "POST", path: "/cli/open", body: ["folderId": id])
    }

    // MARK: - Tasks

    public func createTask(title: String, projectSlugPrefix: String,
                           stateId: String?, priority: Int?, folderId: String?,
                           content: String?, contentFormat: String?) async throws -> CLITaskResponse {
        var body: [String: Any] = ["title": title, "projectSlugPrefix": projectSlugPrefix]
        if let v = stateId { body["stateId"] = v }
        if let v = priority { body["priority"] = v }
        if let v = folderId { body["folderId"] = v }
        if let v = content { body["content"] = v }
        if let v = contentFormat { body["contentFormat"] = v }
        return try await request(method: "POST", path: "/cli/tasks", body: body)
    }

    public func getTasks(projectSlugPrefix: String?, stateId: String?,
                         folderId: String?) async throws -> [CLITaskResponse] {
        var params: [String] = []
        if let v = projectSlugPrefix { params.append("projectSlugPrefix=\(v)") }
        if let v = stateId { params.append("state=\(v)") }
        if let v = folderId { params.append("folder=\(v)") }
        let path = params.isEmpty ? "/cli/tasks" : "/cli/tasks?\(params.joined(separator: "&"))"
        return try await request(method: "GET", path: path)
    }

    public func searchTasks(query: String, projectSlugPrefix: String?,
                            folderId: String?) async throws -> [CLITaskResponse] {
        var params = ["q=\(query.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? query)"]
        if let v = projectSlugPrefix { params.append("projectSlugPrefix=\(v)") }
        if let v = folderId { params.append("folder=\(v)") }
        return try await request(method: "GET",
                                 path: "/cli/tasks/search?\(params.joined(separator: "&"))")
    }

    public func getTask(id: String) async throws -> CLITaskResponse {
        return try await request(method: "GET", path: "/cli/tasks/\(id)?format=markdown")
    }

    public func updateTask(id: String, updates: CLITaskUpdateInput) async throws -> CLITaskResponse {
        return try await request(method: "PATCH", path: "/cli/tasks/\(id)", body: updates.asJSON)
    }

    public func updateTaskContent(id: String, content: String,
                                  format: String, replace: Bool) async throws {
        try await voidRequest(method: "PUT", path: "/cli/tasks/\(id)/content",
                              body: ["content": content, "format": format, "replace": replace])
    }

    public func deleteTask(id: String) async throws {
        try await voidRequest(method: "DELETE", path: "/cli/tasks/\(id)")
    }

    public func getReadyTasks(projectSlugPrefix: String?,
                              priority: Int?, limit: Int) async throws -> [CLITaskResponse] {
        var params: [String] = ["limit=\(limit)"]
        if let v = projectSlugPrefix { params.append("projectSlugPrefix=\(v)") }
        if let v = priority { params.append("priority=\(v)") }
        return try await request(method: "GET",
                                 path: "/cli/tasks/ready?\(params.joined(separator: "&"))")
    }

    public func addComment(taskId: String, content: String) async throws -> CLICreateCommentResponse {
        return try await request(method: "POST", path: "/cli/tasks/\(taskId)/comments",
                                 body: ["content": content])
    }

    public func addBlocker(taskId: String, blockerTaskId: String) async throws {
        try await voidRequest(method: "POST", path: "/cli/tasks/\(taskId)/blockers",
                              body: ["blockingTaskId": blockerTaskId])
    }

    public func removeBlocker(taskId: String, blockerTaskId: String) async throws {
        try await voidRequest(method: "DELETE",
                              path: "/cli/tasks/\(taskId)/blockers/\(blockerTaskId)")
    }

    public func openTask(id: String) async throws {
        try await voidRequest(method: "POST", path: "/cli/open", body: ["taskId": id])
    }

    // MARK: - Projects

    public func getProjects() async throws -> [CLIProjectResponse] {
        return try await request(method: "GET", path: "/cli/projects")
    }

    public func getProject(slugPrefix: String) async throws -> CLIProjectResponse {
        return try await request(method: "GET", path: "/cli/projects/\(slugPrefix)")
    }

    // MARK: - Storage dirs

    public func getStorageDirs() async throws -> [CLIStorageDirResponse] {
        return try await request(method: "GET", path: "/cli/storage-dirs")
    }

    // MARK: - Settings

    public func getSpotlightIndexEncryptedSetting() async throws -> CLISpotlightIndexEncryptedSettingResponse {
        return try await request(method: "GET", path: "/cli/settings/spotlight-index-encrypted")
    }

    // MARK: - Search

    public func search(query: String, type: String?, folderId: String?,
                       limit: Int) async throws -> [CLISearchResultResponse] {
        var params = [
            "q=\(query.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? query)",
            "limit=\(limit)"
        ]
        if let v = type { params.append("type=\(v)") }
        if let v = folderId { params.append("folderId=\(v)") }
        let result: CLISearchResponse = try await request(method: "GET",
                                                          path: "/cli/search?\(params.joined(separator: "&"))")
        return result.results
    }

    // MARK: - Auth

    public func requestAuth(scope: String) async throws -> String {
        struct AuthRequest: Encodable { let scope: String }
        struct AuthResponse: Decodable { let sharedSecret: String }
        let body: [String: Any] = ["scope": scope]
        let headers: [String: String] = ["Content-Type": "application/json"]
        let bodyData = try JSONSerialization.data(withJSONObject: body)
        let response = try await transport.send(method: "POST", path: "/cli/auth",
                                                headers: headers, body: bodyData)
        if response.statusCode < 200 || response.statusCode >= 300 {
            throw CLIAPIError.httpError(statusCode: response.statusCode, message: "Auth request failed")
        }
        do {
            let decoded = try JSONDecoder().decode(AuthResponse.self, from: response.body)
            return decoded.sharedSecret
        } catch {
            throw CLIAPIError.decodingError(underlying: error)
        }
    }
}
