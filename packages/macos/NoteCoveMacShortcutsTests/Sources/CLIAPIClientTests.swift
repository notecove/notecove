import XCTest
@testable import NoteCoveMacShortcuts

// MARK: - Mock Transport

final class MockHTTPTransport: HTTPTransport, @unchecked Sendable {
    struct RecordedRequest {
        let method: String
        let path: String
        let headers: [String: String]
        let body: Data?

        var bodyJSON: [String: Any]? {
            guard let body else { return nil }
            return try? JSONSerialization.jsonObject(with: body) as? [String: Any]
        }
    }

    var requests: [RecordedRequest] = []
    var nextResponse: Result<HTTPTransportResponse, Error>
    /// Responses returned in order for successive calls; falls back to nextResponse when empty.
    var responseQueue: [Result<HTTPTransportResponse, Error>] = []

    init(status: Int = 200, json: Any = [String: Any]()) {
        let data = try! JSONSerialization.data(withJSONObject: json)
        nextResponse = .success(HTTPTransportResponse(statusCode: status, body: data))
    }

    func send(method: String, path: String, headers: [String: String], body: Data?) async throws -> HTTPTransportResponse {
        requests.append(RecordedRequest(method: method, path: path, headers: headers, body: body))
        if !responseQueue.isEmpty {
            return try responseQueue.removeFirst().get()
        }
        return try nextResponse.get()
    }

    var lastRequest: RecordedRequest? { requests.last }

    func reset(status: Int = 200, json: Any = [String: Any]()) {
        requests = []
        responseQueue = []
        let data = try! JSONSerialization.data(withJSONObject: json)
        nextResponse = .success(HTTPTransportResponse(statusCode: status, body: data))
    }

    func setRawResponse(status: Int, body: Data) {
        nextResponse = .success(HTTPTransportResponse(statusCode: status, body: body))
    }

    /// Queue multiple responses for multi-call service methods.
    func enqueue(json: Any) {
        let data = try! JSONSerialization.data(withJSONObject: json)
        responseQueue.append(.success(HTTPTransportResponse(statusCode: 200, body: data)))
    }
}

// MARK: - Helpers

private func makeNote(id: String = "n1", title: String = "Note",
                      sdId: String = "sd1", folderId: String? = nil) -> [String: Any] {
    var d: [String: Any] = ["id": id, "title": title, "sdId": sdId,
                             "created": 1_000_000, "modified": 2_000_000,
                             "deleted": false, "pinned": false]
    if let folderId { d["folderId"] = folderId }
    return d
}

private func makeTask(id: String = "t1", title: String = "Task",
                      projectId: String = "proj1") -> [String: Any] {
    ["id": id, "title": title, "projectId": projectId,
     "stateId": "todo", "sdId": "sd1",
     "created": 1_000_000, "modified": 2_000_000,
     "blockerCount": 0]
}

private func makeFolder(id: String = "f1", name: String = "Folder",
                        sdId: String = "sd1") -> [String: Any] {
    ["id": id, "name": name, "sdId": sdId]
}

// MARK: - CLIAPIClientTests

final class CLIAPIClientTests: XCTestCase {
    private var transport: MockHTTPTransport!
    private var client: CLIAPIClient!

    override func setUp() async throws {
        transport = MockHTTPTransport()
        client = CLIAPIClient(transport: transport, bearerToken: "test-secret")
    }

    // MARK: Auth header

    func test_authHeader_includedOnEveryRequest() async throws {
        transport.reset(json: makeNote())
        _ = try await client.getNote(id: "n1")
        let req = transport.lastRequest!
        XCTAssertEqual(req.headers["Authorization"], "Bearer test-secret")
    }

    // MARK: Notes

    func test_getNote_usesCorrectPath() async throws {
        transport.reset(json: makeNote(id: "abc"))
        _ = try await client.getNote(id: "abc")
        let req = transport.lastRequest!
        XCTAssertEqual(req.method, "GET")
        XCTAssertTrue(req.path.hasPrefix("/cli/notes/abc"))
    }

    func test_createNote_postsCorrectBody() async throws {
        transport.reset(json: makeNote())
        _ = try await client.createNote(folderId: "f1", sdId: "sd1",
                                        content: "# Title\n\nBody", contentFormat: "markdown")
        let req = transport.lastRequest!
        XCTAssertEqual(req.method, "POST")
        XCTAssertEqual(req.path, "/cli/notes")
        XCTAssertEqual(req.bodyJSON?["folderId"] as? String, "f1")
        XCTAssertEqual(req.bodyJSON?["sdId"] as? String, "sd1")
        XCTAssertEqual(req.bodyJSON?["content"] as? String, "# Title\n\nBody")
        XCTAssertEqual(req.bodyJSON?["contentFormat"] as? String, "markdown")
    }

    func test_createNote_omitsFolderIdWhenNil() async throws {
        transport.reset(json: makeNote())
        _ = try await client.createNote(folderId: nil, sdId: nil, content: nil, contentFormat: nil)
        let req = transport.lastRequest!
        XCTAssertNil(req.bodyJSON?["folderId"])
        XCTAssertNil(req.bodyJSON?["sdId"])
    }

    func test_updateNote_patchesCorrectPath() async throws {
        transport.reset(json: makeNote(id: "n2"))
        _ = try await client.updateNote(id: "n2", updates: CLINoteUpdateInput(
            title: nil, content: "new content", appendContent: nil,
            contentFormat: "text", pinned: nil, folderId: nil, replace: false
        ))
        let req = transport.lastRequest!
        XCTAssertEqual(req.method, "PATCH")
        XCTAssertEqual(req.path, "/cli/notes/n2")
        XCTAssertEqual(req.bodyJSON?["content"] as? String, "new content")
    }

    func test_updateNote_appendContent_setsAppendField() async throws {
        transport.reset(json: makeNote())
        _ = try await client.updateNote(id: "n1", updates: CLINoteUpdateInput(
            title: nil, content: nil, appendContent: "appended",
            contentFormat: "markdown", pinned: nil, folderId: nil, replace: false
        ))
        let req = transport.lastRequest!
        XCTAssertEqual(req.bodyJSON?["appendContent"] as? String, "appended")
        XCTAssertNil(req.bodyJSON?["content"])
    }

    func test_deleteNote_deletesCorrectPath() async throws {
        transport.reset(json: ["success": true])
        try await client.deleteNote(id: "n3")
        let req = transport.lastRequest!
        XCTAssertEqual(req.method, "DELETE")
        XCTAssertEqual(req.path, "/cli/notes/n3")
    }

    func test_openNote_postsToOpenEndpoint() async throws {
        transport.reset(json: ["success": true])
        try await client.openNote(id: "n1")
        let req = transport.lastRequest!
        XCTAssertEqual(req.method, "POST")
        XCTAssertEqual(req.path, "/cli/open")
        XCTAssertEqual(req.bodyJSON?["noteId"] as? String, "n1")
    }

    func test_getNotes_getRequest() async throws {
        transport.reset(json: ["notes": [makeNote()]])
        _ = try await client.getNotes(folderId: nil, sdId: nil)
        let req = transport.lastRequest!
        XCTAssertEqual(req.method, "GET")
        XCTAssertEqual(req.path, "/cli/notes")
    }

    func test_searchNotesByTitle_includesTitleParam() async throws {
        transport.reset(json: ["notes": [makeNote()]])
        _ = try await client.searchNotesByTitle(title: "hello", folderId: nil)
        let req = transport.lastRequest!
        XCTAssertEqual(req.method, "GET")
        XCTAssertTrue(req.path.contains("title=hello"),
                      "Expected title param in path: \(req.path)")
        XCTAssertTrue(req.path.contains("limit=10000"),
                      "Expected high limit in path: \(req.path)")
    }

    func test_setPinned_sendsCorrectBody() async throws {
        transport.reset(json: makeNote())
        _ = try await client.setNotePinned(id: "n1", pinned: true)
        let req = transport.lastRequest!
        XCTAssertEqual(req.method, "PATCH")
        XCTAssertEqual(req.path, "/cli/notes/n1")
        XCTAssertEqual(req.bodyJSON?["pinned"] as? Bool, true)
    }

    // MARK: Folders

    func test_createFolder_postsCorrectBody() async throws {
        transport.reset(json: makeFolder())
        _ = try await client.createFolder(name: "Archive", parentId: nil, sdId: "sd1")
        let req = transport.lastRequest!
        XCTAssertEqual(req.method, "POST")
        XCTAssertEqual(req.path, "/cli/folders")
        XCTAssertEqual(req.bodyJSON?["name"] as? String, "Archive")
        XCTAssertEqual(req.bodyJSON?["sdId"] as? String, "sd1")
    }

    func test_renameFolder_patchesCorrectPath() async throws {
        transport.reset(json: makeFolder(id: "f2"))
        _ = try await client.renameFolder(id: "f2", name: "Renamed")
        let req = transport.lastRequest!
        XCTAssertEqual(req.method, "PATCH")
        XCTAssertEqual(req.path, "/cli/folders/f2")
        XCTAssertEqual(req.bodyJSON?["name"] as? String, "Renamed")
    }

    func test_deleteFolder_deletesCorrectPath() async throws {
        transport.reset(json: ["success": true])
        try await client.deleteFolder(id: "f3")
        let req = transport.lastRequest!
        XCTAssertEqual(req.method, "DELETE")
        XCTAssertEqual(req.path, "/cli/folders/f3")
    }

    func test_openFolder_postsToOpenEndpoint() async throws {
        transport.reset(json: ["success": true])
        try await client.openFolder(id: "f1")
        let req = transport.lastRequest!
        XCTAssertEqual(req.method, "POST")
        XCTAssertEqual(req.path, "/cli/open")
        XCTAssertEqual(req.bodyJSON?["folderId"] as? String, "f1")
    }

    // MARK: Tasks

    func test_createTask_postsCorrectBody() async throws {
        transport.reset(json: makeTask())
        _ = try await client.createTask(title: "New Task", projectSlugPrefix: "PROJ",
                                        stateId: "todo", priority: 2,
                                        folderId: nil, content: nil, contentFormat: nil)
        let req = transport.lastRequest!
        XCTAssertEqual(req.method, "POST")
        XCTAssertEqual(req.path, "/cli/tasks")
        XCTAssertEqual(req.bodyJSON?["title"] as? String, "New Task")
        XCTAssertEqual(req.bodyJSON?["projectSlugPrefix"] as? String, "PROJ")
        XCTAssertEqual(req.bodyJSON?["stateId"] as? String, "todo")
        XCTAssertEqual(req.bodyJSON?["priority"] as? Int, 2)
    }

    func test_getTask_usesCorrectPath() async throws {
        transport.reset(json: makeTask(id: "t2"))
        _ = try await client.getTask(id: "t2")
        let req = transport.lastRequest!
        XCTAssertEqual(req.method, "GET")
        XCTAssertTrue(req.path.hasPrefix("/cli/tasks/t2"))
    }

    func test_updateTask_patchesCorrectPath() async throws {
        transport.reset(json: makeTask())
        _ = try await client.updateTask(id: "t1", updates: CLITaskUpdateInput(
            title: "Updated", stateId: "done", priority: 1
        ))
        let req = transport.lastRequest!
        XCTAssertEqual(req.method, "PATCH")
        XCTAssertEqual(req.path, "/cli/tasks/t1")
        XCTAssertEqual(req.bodyJSON?["title"] as? String, "Updated")
        XCTAssertEqual(req.bodyJSON?["stateId"] as? String, "done")
    }

    func test_updateTaskContent_putsToContentPath() async throws {
        transport.reset(json: ["success": true])
        try await client.updateTaskContent(id: "t1", content: "body", format: "markdown", replace: true)
        let req = transport.lastRequest!
        XCTAssertEqual(req.method, "PUT")
        XCTAssertEqual(req.path, "/cli/tasks/t1/content")
        XCTAssertEqual(req.bodyJSON?["content"] as? String, "body")
        XCTAssertEqual(req.bodyJSON?["replace"] as? Bool, true)
    }

    func test_deleteTask_deletesCorrectPath() async throws {
        transport.reset(json: ["success": true])
        try await client.deleteTask(id: "t1")
        let req = transport.lastRequest!
        XCTAssertEqual(req.method, "DELETE")
        XCTAssertEqual(req.path, "/cli/tasks/t1")
    }

    func test_openTask_postsToOpenEndpoint() async throws {
        transport.reset(json: ["success": true])
        try await client.openTask(id: "t1")
        let req = transport.lastRequest!
        XCTAssertEqual(req.method, "POST")
        XCTAssertEqual(req.path, "/cli/open")
        XCTAssertEqual(req.bodyJSON?["taskId"] as? String, "t1")
    }

    func test_getReadyTasks_usesReadyEndpoint() async throws {
        transport.reset(json: [makeTask()])
        _ = try await client.getReadyTasks(projectSlugPrefix: nil, priority: nil, limit: 10)
        let req = transport.lastRequest!
        XCTAssertEqual(req.method, "GET")
        XCTAssertTrue(req.path.hasPrefix("/cli/tasks/ready"))
    }

    func test_addComment_postsToCommentsEndpoint() async throws {
        transport.reset(json: ["success": true, "threadId": "c1",
                                     "thread": ["id": "c1", "content": "hello", "created": 0,
                                                "author": ["id": "a1", "name": "User", "handle": "u"]]])
        _ = try await client.addComment(taskId: "t1", content: "hello")
        let req = transport.lastRequest!
        XCTAssertEqual(req.method, "POST")
        XCTAssertEqual(req.path, "/cli/tasks/t1/comments")
        XCTAssertEqual(req.bodyJSON?["content"] as? String, "hello")
    }

    func test_addBlocker_postsToBlockersEndpoint() async throws {
        transport.reset(json: ["success": true])
        try await client.addBlocker(taskId: "t1", blockerTaskId: "t2")
        let req = transport.lastRequest!
        XCTAssertEqual(req.method, "POST")
        XCTAssertEqual(req.path, "/cli/tasks/t1/blockers")
        XCTAssertEqual(req.bodyJSON?["blockingTaskId"] as? String, "t2")
    }

    func test_removeBlocker_deletesFromBlockersEndpoint() async throws {
        transport.reset(json: ["success": true])
        try await client.removeBlocker(taskId: "t1", blockerTaskId: "t2")
        let req = transport.lastRequest!
        XCTAssertEqual(req.method, "DELETE")
        XCTAssertEqual(req.path, "/cli/tasks/t1/blockers/t2")
    }

    // MARK: Projects

    func test_getProjects_usesCorrectPath() async throws {
        transport.reset(json: [["id": "p1", "name": "Proj", "slugPrefix": "PROJ"]])
        _ = try await client.getProjects()
        let req = transport.lastRequest!
        XCTAssertEqual(req.method, "GET")
        XCTAssertEqual(req.path, "/cli/projects")
    }

    func test_getProject_usesSlugPrefixInPath() async throws {
        transport.reset(json: ["id": "p1", "name": "Proj", "slugPrefix": "PROJ"])
        _ = try await client.getProject(slugPrefix: "PROJ")
        let req = transport.lastRequest!
        XCTAssertEqual(req.method, "GET")
        XCTAssertEqual(req.path, "/cli/projects/PROJ")
    }

    // MARK: Storage dirs

    func test_getStorageDirs_usesCorrectPath() async throws {
        transport.reset(json: [["id": "sd1", "name": "iCloud", "path": "/some/path",
                                 "encrypted": false, "locked": false]])
        _ = try await client.getStorageDirs()
        let req = transport.lastRequest!
        XCTAssertEqual(req.method, "GET")
        XCTAssertEqual(req.path, "/cli/storage-dirs")
    }

    // MARK: Search

    func test_search_usesQueryParam() async throws {
        transport.reset(json: ["results": [[String: Any]]()])
        _ = try await client.search(query: "foo", type: nil, folderId: nil, limit: 20)
        let req = transport.lastRequest!
        XCTAssertEqual(req.method, "GET")
        XCTAssertTrue(req.path.hasPrefix("/cli/search"), "Expected /cli/search, got \(req.path)")
        XCTAssertTrue(req.path.contains("q=foo"))
    }

    // MARK: Error handling

    func test_httpError_throws_whenStatusIs4xx() async throws {
        transport.reset(status: 404, json: ["error": "not found"])
        do {
            _ = try await client.getNote(id: "missing")
            XCTFail("Expected throw")
        } catch let CLIAPIError.httpError(statusCode, _) {
            XCTAssertEqual(statusCode, 404)
        }
    }

    func test_httpError_throws_whenStatusIs5xx() async throws {
        transport.reset(status: 500, json: ["error": "server error"])
        do {
            _ = try await client.getNote(id: "n1")
            XCTFail("Expected throw")
        } catch let CLIAPIError.httpError(statusCode, _) {
            XCTAssertEqual(statusCode, 500)
        }
    }

    func test_decodingError_throws_forInvalidJSON() async throws {
        transport.setRawResponse(status: 200, body: Data("not json".utf8))
        do {
            _ = try await client.getNote(id: "n1")
            XCTFail("Expected throw")
        } catch CLIAPIError.decodingError {
            // expected
        }
    }

    func test_contentTypeHeader_includedWhenBodyPresent() async throws {
        transport.reset(json: makeNote())
        _ = try await client.createNote(folderId: nil, sdId: nil, content: "test", contentFormat: nil)
        let req = transport.lastRequest!
        XCTAssertEqual(req.headers["Content-Type"], "application/json")
    }
}

// MARK: - InstanceDiscoveryTests

final class InstanceDiscoveryTests: XCTestCase {
    private var tempDir: URL!

    override func setUp() async throws {
        tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("NCInstanceTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: tempDir)
    }

    private func writeInstance(_ info: [String: Any], filename: String) throws {
        let data = try JSONSerialization.data(withJSONObject: info)
        let url = tempDir.appendingPathComponent(filename)
        try data.write(to: url)
    }

    func test_findInstances_returnsAllValidRegistryEntries() throws {
        let pid = Int(ProcessInfo.processInfo.processIdentifier)  // live PID
        try writeInstance([
            "instanceId": "i1", "profileId": "p1", "pid": pid,
            "socketPath": "/tmp/test.sock", "startedAt": 0, "version": "1.0",
            "profileName": "Test"
        ], filename: "i1.json")

        let discovery = InstanceDiscovery(registryDirectory: tempDir)
        let instances = try discovery.findInstances()
        XCTAssertEqual(instances.count, 1)
        XCTAssertEqual(instances.first?.instanceId, "i1")
    }

    func test_findInstances_skipsNonJsonFiles() throws {
        try "not json".write(to: tempDir.appendingPathComponent("readme.txt"),
                             atomically: true, encoding: .utf8)
        let discovery = InstanceDiscovery(registryDirectory: tempDir)
        let instances = try discovery.findInstances()
        XCTAssertEqual(instances.count, 0)
    }

    func test_findInstances_returnsEmptyForEmptyDirectory() throws {
        let discovery = InstanceDiscovery(registryDirectory: tempDir)
        let instances = try discovery.findInstances()
        XCTAssertTrue(instances.isEmpty)
    }

    func test_isAlive_returnsTrueForCurrentProcess() {
        let pid = Int(ProcessInfo.processInfo.processIdentifier)
        let info = InstanceInfo(instanceId: "i1", profileId: "p1", profileName: "T",
                                pid: pid, socketPath: "/tmp/test.sock",
                                startedAt: 0, version: "1.0")
        XCTAssertTrue(InstanceDiscovery.isAlive(info))
    }

    func test_isAlive_returnsFalseForDeadPID() {
        let info = InstanceInfo(instanceId: "i1", profileId: "p1", profileName: "T",
                                pid: 999_999_999, socketPath: "/tmp/test.sock",
                                startedAt: 0, version: "1.0")
        XCTAssertFalse(InstanceDiscovery.isAlive(info))
    }

    func test_findLiveInstance_returnsMatchingProfile() throws {
        let pid = Int(ProcessInfo.processInfo.processIdentifier)
        try writeInstance([
            "instanceId": "i1", "profileId": "profile-abc", "pid": pid,
            "socketPath": "/tmp/test.sock", "startedAt": 0, "version": "1.0",
            "profileName": "Test"
        ], filename: "i1.json")

        let discovery = InstanceDiscovery(registryDirectory: tempDir)
        let found = try discovery.findLiveInstance(profileId: "profile-abc")
        XCTAssertEqual(found?.instanceId, "i1")
    }

    func test_findLiveInstance_returnsNilForDeadInstance() throws {
        try writeInstance([
            "instanceId": "i1", "profileId": "p1", "pid": 999_999_999,
            "socketPath": "/tmp/test.sock", "startedAt": 0, "version": "1.0",
            "profileName": "Test"
        ], filename: "i1.json")

        let discovery = InstanceDiscovery(registryDirectory: tempDir)
        let found = try discovery.findLiveInstance(profileId: "p1")
        XCTAssertNil(found)
    }

    func test_findLiveInstance_returnsNilForMismatchedProfile() throws {
        let pid = Int(ProcessInfo.processInfo.processIdentifier)
        try writeInstance([
            "instanceId": "i1", "profileId": "p1", "pid": pid,
            "socketPath": "/tmp/test.sock", "startedAt": 0, "version": "1.0",
            "profileName": "Test"
        ], filename: "i1.json")

        let discovery = InstanceDiscovery(registryDirectory: tempDir)
        let found = try discovery.findLiveInstance(profileId: "p2")
        XCTAssertNil(found)
    }
}
