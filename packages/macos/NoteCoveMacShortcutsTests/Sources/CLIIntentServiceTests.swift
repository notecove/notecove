import XCTest
import NoteCoveIntents
@testable import NoteCoveMacShortcuts

// MARK: - CLIIntentServiceTests
//
// Tests that CLIIntentService correctly bridges IntentServiceProtocol calls
// to CLIAPIClient endpoint calls and maps responses to shared result types.

final class CLIIntentServiceTests: XCTestCase {
    private var transport: MockHTTPTransport!
    private var service: CLIIntentService!

    override func setUp() async throws {
        transport = MockHTTPTransport()
        let client = CLIAPIClient(transport: transport, bearerToken: "tok")
        service = CLIIntentService(client: client)
    }

    // MARK: - Notes

    func test_createNote_buildsContentWithTitleAsHeading() async throws {
        transport.reset(json: makeRawNote(id: "n1", title: "My Note"))
        let result = try await service.createNote(
            title: "My Note", content: "body text",
            contentFormat: .markdown, folderId: "f1", storageDirectoryId: "sd1"
        )
        XCTAssertEqual(result.id, "n1")
        XCTAssertEqual(result.title, "My Note")
        let req = transport.lastRequest!
        let content = req.bodyJSON?["content"] as? String ?? ""
        XCTAssertTrue(content.hasPrefix("# My Note"), "Expected heading in content: \(content)")
        XCTAssertTrue(content.contains("body text"))
    }

    func test_createNote_noBody_onlyHeading() async throws {
        transport.reset(json: makeRawNote(id: "n1", title: "T"))
        _ = try await service.createNote(title: "T", content: nil,
                                         contentFormat: .plainText, folderId: nil, storageDirectoryId: nil)
        let content = transport.lastRequest!.bodyJSON?["content"] as? String ?? ""
        XCTAssertEqual(content, "# T")
    }

    func test_findNotes_withQuery_usesTitleParam() async throws {
        transport.reset(json: ["notes": [makeRawNote()]])
        _ = try await service.findNotes(query: "search term", folderId: nil, storageDirectoryId: nil)
        let path = transport.lastRequest!.path
        XCTAssertTrue(path.contains("title=search"), "Expected title param in: \(path)")
    }

    func test_findNotes_withoutQuery_listsAll() async throws {
        transport.reset(json: ["notes": [makeRawNote()]])
        _ = try await service.findNotes(query: nil, folderId: nil, storageDirectoryId: nil)
        let path = transport.lastRequest!.path
        XCTAssertEqual(path, "/cli/notes")
    }

    func test_getNote_callsGetNoteEndpoint() async throws {
        transport.reset(json: makeRawNote(id: "n2"))
        let result = try await service.getNote(id: "n2")
        XCTAssertEqual(result.id, "n2")
        XCTAssertTrue(transport.lastRequest!.path.hasPrefix("/cli/notes/n2"))
    }

    func test_appendToNote_usesAppendContentField() async throws {
        transport.reset(json: makeRawNote())
        _ = try await service.appendToNote(id: "n1", text: "appended", format: .markdown)
        let body = transport.lastRequest!.bodyJSON
        XCTAssertEqual(body?["appendContent"] as? String, "appended")
        XCTAssertNil(body?["content"])
    }

    func test_editNote_usesContentWithReplace() async throws {
        transport.reset(json: makeRawNote())
        _ = try await service.editNote(id: "n1", content: "new content", format: .plainText)
        let body = transport.lastRequest!.bodyJSON
        XCTAssertEqual(body?["content"] as? String, "new content")
    }

    func test_deleteNote_deletesCorrectId() async throws {
        transport.reset(json: ["success": true])
        try await service.deleteNote(id: "n1", storageDirectoryId: "sd1")
        XCTAssertEqual(transport.lastRequest!.method, "DELETE")
        XCTAssertTrue(transport.lastRequest!.path.contains("n1"))
    }

    func test_setNotePinned_true_sendsPinnedTrue() async throws {
        transport.reset(json: makeRawNote())
        _ = try await service.setNotePinned(id: "n1", storageDirectoryId: "sd1", pinned: true)
        XCTAssertEqual(transport.lastRequest!.bodyJSON?["pinned"] as? Bool, true)
    }

    func test_setNotePinned_false_sendsPinnedFalse() async throws {
        transport.reset(json: makeRawNote())
        _ = try await service.setNotePinned(id: "n1", storageDirectoryId: "sd1", pinned: false)
        XCTAssertEqual(transport.lastRequest!.bodyJSON?["pinned"] as? Bool, false)
    }

    func test_navigateToNote_callsOpenEndpoint() async throws {
        transport.reset(json: ["success": true])
        try await service.navigateToNote(id: "n1")
        XCTAssertEqual(transport.lastRequest!.path, "/cli/open")
        XCTAssertEqual(transport.lastRequest!.bodyJSON?["noteId"] as? String, "n1")
    }

    // MARK: - Folders

    func test_createFolder_postsWithCorrectName() async throws {
        transport.reset(json: makeRawFolder(id: "f1", name: "Archive"))
        let result = try await service.createFolder(name: "Archive", parentFolderId: nil,
                                                    storageDirectoryId: "sd1")
        XCTAssertEqual(result.name, "Archive")
        XCTAssertEqual(transport.lastRequest!.bodyJSON?["name"] as? String, "Archive")
    }

    func test_findFolders_queriesAllFolders() async throws {
        transport.reset(json: ["folders": [makeRawFolder()]])
        _ = try await service.findFolders(query: nil, storageDirectoryId: nil)
        XCTAssertTrue(transport.lastRequest!.path.hasPrefix("/cli/folders"))
    }

    func test_renameFolder_sendsPatchWithNewName() async throws {
        transport.reset(json: makeRawFolder(id: "f1", name: "Renamed"))
        _ = try await service.renameFolder(id: "f1", storageDirectoryId: "sd1", newName: "Renamed")
        XCTAssertEqual(transport.lastRequest!.bodyJSON?["name"] as? String, "Renamed")
    }

    func test_deleteFolder_deletesCorrectId() async throws {
        transport.reset(json: ["success": true])
        try await service.deleteFolder(id: "f1", storageDirectoryId: "sd1")
        XCTAssertEqual(transport.lastRequest!.method, "DELETE")
        XCTAssertTrue(transport.lastRequest!.path.contains("f1"))
    }

    func test_navigateToFolder_callsOpenEndpoint() async throws {
        transport.reset(json: ["success": true])
        try await service.navigateToFolder(id: "f1", sdId: "sd1")
        XCTAssertEqual(transport.lastRequest!.path, "/cli/open")
        XCTAssertEqual(transport.lastRequest!.bodyJSON?["folderId"] as? String, "f1")
    }

    // MARK: - Tasks

    func test_createTask_postsWithCorrectFields() async throws {
        // createTask calls getProjects() first, then POST /cli/tasks
        transport.enqueue(json: [makeRawProject(id: "p1", name: "Test", slugPrefix: "TEST")])
        transport.enqueue(json: makeRawTask(id: "t1", projectId: "p1"))
        let result = try await service.createTask(
            title: "My Task", projectId: "p1",
            stateId: nil, priority: nil, folderId: nil,
            content: nil, contentFormat: .plainText
        )
        XCTAssertEqual(result.id, "t1")
        XCTAssertEqual(transport.lastRequest!.method, "POST")
        XCTAssertEqual(transport.lastRequest!.path, "/cli/tasks")
    }

    func test_findTasks_withQuery_usesSearchEndpoint() async throws {
        // findTasks calls searchTasks, then getProjects to resolve state names
        transport.enqueue(json: [makeRawTask()])
        transport.enqueue(json: [makeRawProject()])
        _ = try await service.findTasks(query: "bug", projectId: nil, stateId: nil,
                                        folderId: nil, limit: 10)
        // The first request is the search; verify it
        XCTAssertTrue(transport.requests.first.map { r in
            r.path.contains("/cli/tasks/search") || r.path.contains("q=bug")
        } ?? false,
                      "Expected search path or query param")
    }

    func test_getTask_returnsTaskResult() async throws {
        transport.reset(json: makeRawTask(id: "t2"))
        let result = try await service.getTask(id: "t2")
        XCTAssertEqual(result.id, "t2")
    }

    func test_deleteTask_deletesCorrectId() async throws {
        transport.reset(json: ["success": true])
        try await service.deleteTask(id: "t1")
        XCTAssertEqual(transport.lastRequest!.method, "DELETE")
        XCTAssertTrue(transport.lastRequest!.path.contains("t1"))
    }

    func test_navigateToTask_callsOpenEndpoint() async throws {
        transport.reset(json: ["success": true])
        try await service.navigateToTask(id: "t1")
        XCTAssertEqual(transport.lastRequest!.path, "/cli/open")
        XCTAssertEqual(transport.lastRequest!.bodyJSON?["taskId"] as? String, "t1")
    }

    func test_getReadyTasks_usesReadyEndpoint() async throws {
        // getReadyTasks calls /cli/tasks/ready, then getProjects to resolve state names
        transport.enqueue(json: [makeRawTask()])
        transport.enqueue(json: [makeRawProject()])
        _ = try await service.getReadyTasks(projectId: nil, minPriority: nil, limit: 5)
        XCTAssertTrue(transport.requests.first.map { $0.path.contains("/cli/tasks/ready") } ?? false)
    }

    func test_addComment_returnsCommentResult() async throws {
        transport.reset(json: [
            "success": true, "threadId": "c1",
            "thread": ["id": "c1", "content": "hello", "created": 0,
                       "author": ["id": "a1", "name": "User", "handle": "u"]]
        ])
        let result = try await service.addComment(taskId: "t1", content: "hello")
        XCTAssertEqual(result.id, "c1")
        XCTAssertEqual(result.taskId, "t1")
    }

    func test_addBlocker_callsBlockersEndpoint() async throws {
        transport.reset(json: ["success": true])
        try await service.addBlocker(taskId: "t1", blockerTaskId: "t2")
        XCTAssertEqual(transport.lastRequest!.path, "/cli/tasks/t1/blockers")
    }

    func test_removeBlocker_callsDeleteBlockerEndpoint() async throws {
        transport.reset(json: ["success": true])
        try await service.removeBlocker(taskId: "t1", blockerTaskId: "t2")
        XCTAssertEqual(transport.lastRequest!.path, "/cli/tasks/t1/blockers/t2")
    }

    // MARK: - Projects

    func test_findProjects_callsProjectsEndpoint() async throws {
        transport.reset(json: [makeRawProject()])
        let results = try await service.findProjects()
        XCTAssertFalse(results.isEmpty)
        XCTAssertEqual(transport.lastRequest!.path, "/cli/projects")
    }

    func test_getProject_callsCorrectEndpoint() async throws {
        // getProject calls getProjects() internally and filters by id
        transport.reset(json: [makeRawProject(id: "p1", name: "Proj", slugPrefix: "PROJ")])
        _ = try await service.getProject(id: "p1")
        XCTAssertTrue(transport.lastRequest!.path.hasPrefix("/cli/projects"))
    }

    // MARK: - Search

    func test_unifiedSearch_allTypes_callsSearchEndpoint() async throws {
        transport.reset(json: ["results": [[String: Any]]()])
        _ = try await service.unifiedSearch(query: "keyword", typeFilter: .all,
                                            folderId: nil, limit: 20)
        XCTAssertTrue(transport.lastRequest!.path.hasPrefix("/cli/search"))
        XCTAssertTrue(transport.lastRequest!.path.contains("q=keyword"))
    }
}

// MARK: - Test data builders

private func makeRawNote(id: String = "n1", title: String = "Note",
                         sdId: String = "sd1", folderId: String? = nil) -> [String: Any] {
    var d: [String: Any] = ["id": id, "title": title, "sdId": sdId,
                             "created": 1_000_000, "modified": 2_000_000,
                             "deleted": false, "pinned": false]
    if let folderId { d["folderId"] = folderId }
    return d
}

private func makeRawFolder(id: String = "f1", name: String = "Folder",
                           sdId: String = "sd1") -> [String: Any] {
    ["id": id, "name": name, "sdId": sdId]
}

private func makeRawTask(id: String = "t1", title: String = "Task",
                         projectId: String = "p1") -> [String: Any] {
    ["id": id, "title": title, "projectId": projectId,
     "stateId": "todo", "sdId": "sd1",
     "created": 1_000_000, "modified": 2_000_000,
     "blockerCount": 0]
}

private func makeRawProject(id: String = "p1", name: String = "Proj",
                            slugPrefix: String = "PROJ") -> [String: Any] {
    ["id": id, "name": name, "slugPrefix": slugPrefix,
     "states": [["id": "todo", "name": "To Do", "isTerminal": false]]]
}
