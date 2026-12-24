import XCTest
import NoteCoveIntents
import Foundation

// MARK: - Mock Service

final class MockIntentService: IntentServiceProtocol, @unchecked Sendable {
    var notes: [NoteResult] = []
    var folders: [FolderResult] = []
    var storageDirectories: [StorageDirectoryResult] = []
    var tasks: [TaskResult] = []
    var projects: [ProjectResult] = []
    var comments: [CommentResult] = []

    func createNote(
        title: String, content: String?, contentFormat: ContentFormat,
        folderId: String?, storageDirectoryId: String?
    ) async throws -> NoteResult {
        let r = NoteResult(
            id: "new", title: title, folderId: folderId,
            storageDirectoryId: storageDirectoryId ?? "sd1",
            pinned: false, created: Date(), modified: Date()
        )
        notes.append(r)
        return r
    }

    func findNotes(query: String?, folderId: String?, storageDirectoryId: String?) async throws -> [NoteResult] {
        var results = notes
        if let q = query, !q.isEmpty {
            results = results.filter { $0.title.localizedCaseInsensitiveContains(q) }
        }
        if let f = folderId { results = results.filter { $0.folderId == f } }
        if let sd = storageDirectoryId { results = results.filter { $0.storageDirectoryId == sd } }
        return results
    }

    func findNotesByTitle(title: String, folderId: String?, storageDirectoryId: String?) async throws -> [NoteResult] {
        var results = notes.filter { $0.title.localizedCaseInsensitiveContains(title) }
        if let f = folderId { results = results.filter { $0.folderId == f } }
        if let sd = storageDirectoryId { results = results.filter { $0.storageDirectoryId == sd } }
        return results
    }

    func getNote(id: String) async throws -> NoteResult {
        guard let n = notes.first(where: { $0.id == id }) else { throw IntentError.serviceUnavailable }
        return n
    }

    func getNoteContent(id: String, format: ContentFormat) async throws -> String {
        _ = try await getNote(id: id)
        return ""
    }

    func appendToNote(id: String, text: String, format: ContentFormat) async throws -> NoteResult {
        return try await getNote(id: id)
    }

    func editNote(id: String, content: String, format: ContentFormat) async throws -> NoteResult {
        return try await getNote(id: id)
    }

    func deleteNote(id: String, storageDirectoryId: String) async throws {
        notes.removeAll { $0.id == id }
    }

    func moveNote(id: String, toFolderId: String, storageDirectoryId: String) async throws -> NoteResult {
        return try await getNote(id: id)
    }

    func setNotePinned(id: String, storageDirectoryId: String, pinned: Bool) async throws -> NoteResult {
        return try await getNote(id: id)
    }

    func createFolder(
        name: String, parentFolderId: String?, storageDirectoryId: String?
    ) async throws -> FolderResult {
        let r = FolderResult(id: "new-folder", name: name, parentId: parentFolderId,
                             storageDirectoryId: storageDirectoryId ?? "sd1")
        folders.append(r)
        return r
    }

    func findFolders(query: String?, storageDirectoryId: String?) async throws -> [FolderResult] {
        var results = folders
        if let q = query, !q.isEmpty {
            results = results.filter { $0.name.localizedCaseInsensitiveContains(q) }
        }
        if let sd = storageDirectoryId { results = results.filter { $0.storageDirectoryId == sd } }
        return results
    }

    func getFolder(id: String, storageDirectoryId: String) async throws -> FolderResult {
        guard let f = folders.first(where: { $0.id == id && $0.storageDirectoryId == storageDirectoryId }) else {
            throw IntentError.serviceUnavailable
        }
        return f
    }

    func renameFolder(id: String, storageDirectoryId: String, newName: String) async throws -> FolderResult {
        return try await getFolder(id: id, storageDirectoryId: storageDirectoryId)
    }

    func deleteFolder(id: String, storageDirectoryId: String) async throws {
        folders.removeAll { $0.id == id && $0.storageDirectoryId == storageDirectoryId }
    }

    func getStorageDirectories() async throws -> [StorageDirectoryResult] {
        return storageDirectories
    }

    // MARK: - Tasks

    func createTask(title: String, projectId: String, stateId: String?, priority: Int?,
                    folderId: String?, content: String?, contentFormat: ContentFormat) async throws -> TaskResult {
        let r = TaskResult(id: "new-task", title: title, projectId: projectId,
                           stateId: stateId ?? "todo", stateName: "To Do", isTerminalState: false,
                           priority: priority, folderId: folderId, storageDirectoryId: "sd1",
                           hasBlockers: false, created: Date(), modified: Date())
        tasks.append(r)
        return r
    }

    func findTasks(query: String?, projectId: String?, stateId: String?,
                   folderId: String?, limit: Int) async throws -> [TaskResult] {
        var results = tasks
        if let q = query, !q.isEmpty {
            results = results.filter {
                $0.title.localizedCaseInsensitiveContains(q)
            }
        }
        if let p = projectId { results = results.filter { $0.projectId == p } }
        if let s = stateId { results = results.filter { $0.stateId == s } }
        if let f = folderId { results = results.filter { $0.folderId == f } }
        return Array(results.prefix(limit))
    }

    func getTask(id: String) async throws -> TaskResult {
        guard let t = tasks.first(where: { $0.id == id }) else {
            throw IntentError.taskNotFound(id: id)
        }
        return t
    }

    func getTaskContent(id: String, format: ContentFormat) async throws -> String {
        _ = try await getTask(id: id)
        return ""
    }

    func updateTask(id: String, title: String?, stateId: String?, priority: Int?,
                    content: String?, contentFormat: ContentFormat) async throws -> TaskResult {
        return try await getTask(id: id)
    }

    func deleteTask(id: String) async throws {
        tasks.removeAll { $0.id == id }
    }

    func getReadyTasks(projectId: String?, minPriority: Int?, limit: Int) async throws -> [TaskResult] {
        var results = tasks.filter { !$0.isTerminalState && !$0.hasBlockers }
        if let p = projectId { results = results.filter { $0.projectId == p } }
        if let minP = minPriority {
            results = results.filter { ($0.priority ?? Int.max) <= minP }
        }
        return Array(results.prefix(limit))
    }

    func addComment(taskId: String, content: String) async throws -> CommentResult {
        guard tasks.contains(where: { $0.id == taskId }) else {
            throw IntentError.taskNotFound(id: taskId)
        }
        let r = CommentResult(id: "new-comment", taskId: taskId, content: content, created: Date())
        comments.append(r)
        return r
    }

    func addBlocker(taskId: String, blockerTaskId: String) async throws {}

    func removeBlocker(taskId: String, blockerTaskId: String) async throws {}

    // MARK: - Navigation

    func navigateToNote(id: String) async throws {}
    func navigateToTask(id: String) async throws {}
    func navigateToFolder(id: String, sdId: String) async throws {}

    // MARK: - Projects

    func findProjects() async throws -> [ProjectResult] {
        return projects
    }

    func getProject(id: String) async throws -> ProjectResult {
        guard let p = projects.first(where: { $0.id == id }) else {
            throw IntentError.projectNotFound(id: id)
        }
        return p
    }

    // MARK: - Search

    func unifiedSearch(query: String, typeFilter: SearchTypeFilter,
                       folderId: String?, limit: Int) async throws -> [SearchResultItem] {
        var results: [SearchResultItem] = []
        if typeFilter == .all || typeFilter == .notes {
            results += notes.filter { $0.title.localizedCaseInsensitiveContains(query) }
                            .map { SearchResultItem(note: $0) }
        }
        if typeFilter == .all || typeFilter == .tasks {
            results += tasks.filter { $0.title.localizedCaseInsensitiveContains(query) }
                            .map { SearchResultItem(task: $0) }
        }
        return Array(results.prefix(limit))
    }
}

private func makeNote(id: String, title: String, sdId: String = "sd1", folderId: String? = nil) -> NoteResult {
    NoteResult(id: id, title: title, folderId: folderId, storageDirectoryId: sdId,
               pinned: false, created: Date(), modified: Date())
}

private func makeFolder(id: String, name: String, sdId: String = "sd1", parentId: String? = nil) -> FolderResult {
    FolderResult(id: id, name: name, parentId: parentId, storageDirectoryId: sdId)
}

// MARK: - 2.1 NoteEntity

final class NoteEntityTests: XCTestCase {
    func testInitFromResult_copiesAllFields() {
        let result = makeNote(id: "n1", title: "My Note", sdId: "sd2", folderId: "f1")
        let entity = NoteEntity(from: result)
        XCTAssertEqual(entity.id, "n1")
        XCTAssertEqual(entity.title, "My Note")
        XCTAssertEqual(entity.storageDirectoryId, "sd2")
        XCTAssertEqual(entity.folderId, "f1")
    }

    func testDisplayRepresentation_usesTitle() {
        let entity = NoteEntity(id: "n1", title: "My Note", storageDirectoryId: "sd1")
        let rep = entity.displayRepresentation
        XCTAssertEqual(String(localized: rep.title), "My Note")
    }

    func testDisplayRepresentation_fallsBackToId_whenTitleIsEmpty() {
        let entity = NoteEntity(id: "note-id-123", title: "", storageDirectoryId: "sd1")
        let rep = entity.displayRepresentation
        XCTAssertEqual(String(localized: rep.title), "note-id-123")
    }

    func testInitDirectly_setsAllFields() {
        let entity = NoteEntity(id: "x", title: "T", folderId: "f", storageDirectoryId: "sd")
        XCTAssertEqual(entity.id, "x")
        XCTAssertEqual(entity.title, "T")
        XCTAssertEqual(entity.folderId, "f")
        XCTAssertEqual(entity.storageDirectoryId, "sd")
    }
}

// MARK: - 2.1 FolderEntity

final class FolderEntityTests: XCTestCase {
    func testInitFromResult_copiesAllFields() {
        let result = makeFolder(id: "f1", name: "Work", sdId: "sd2", parentId: "parent1")
        let entity = FolderEntity(from: result)
        XCTAssertEqual(entity.id, "f1")
        XCTAssertEqual(entity.name, "Work")
        XCTAssertEqual(entity.storageDirectoryId, "sd2")
    }

    func testDisplayRepresentation_usesName() {
        let entity = FolderEntity(id: "f1", name: "Projects", storageDirectoryId: "sd1")
        let rep = entity.displayRepresentation
        XCTAssertEqual(String(localized: rep.title), "Projects")
    }

    func testDisplayRepresentation_fallsBackToId_whenNameIsEmpty() {
        let entity = FolderEntity(id: "folder-id-abc", name: "", storageDirectoryId: "sd1")
        let rep = entity.displayRepresentation
        XCTAssertEqual(String(localized: rep.title), "folder-id-abc")
    }

    func testInitDirectly_setsAllFields() {
        let entity = FolderEntity(id: "f", name: "N", storageDirectoryId: "sd")
        XCTAssertEqual(entity.id, "f")
        XCTAssertEqual(entity.name, "N")
        XCTAssertEqual(entity.storageDirectoryId, "sd")
    }
}

// MARK: - 2.1 ContentFormat

final class ContentFormatTests: XCTestCase {
    func testAllCasesPresent() {
        XCTAssertTrue(ContentFormat.allCases.contains(.markdown))
        XCTAssertTrue(ContentFormat.allCases.contains(.plainText))
        XCTAssertEqual(ContentFormat.allCases.count, 2)
    }

    func testRawValues() {
        XCTAssertEqual(ContentFormat.markdown.rawValue, "markdown")
        XCTAssertEqual(ContentFormat.plainText.rawValue, "plainText")
    }
}

// MARK: - 2.2 NoteQuery

final class NoteQueryTests: XCTestCase {
    private let mock = MockIntentService()

    override func setUp() {
        super.setUp()
        mock.notes = [
            makeNote(id: "n1", title: "Shopping List"),
            makeNote(id: "n2", title: "Meeting Notes"),
            makeNote(id: "n3", title: "Ideas"),
        ]
        IntentDependencies.service = mock
    }

    override func tearDown() {
        IntentDependencies.service = nil
        super.tearDown()
    }

    func testEntitiesForIds_returnsMatchingEntities() async throws {
        let query = NoteQuery()
        let entities = try await query.entities(for: ["n1", "n3"])
        XCTAssertEqual(entities.count, 2)
        XCTAssertTrue(entities.contains { $0.id == "n1" })
        XCTAssertTrue(entities.contains { $0.id == "n3" })
    }

    func testEntitiesForIds_skipsUnknownIds() async throws {
        let query = NoteQuery()
        let entities = try await query.entities(for: ["n1", "does-not-exist"])
        XCTAssertEqual(entities.count, 1)
        XCTAssertEqual(entities.first?.id, "n1")
    }

    func testEntitiesForIds_withNoService_returnsEmpty() async throws {
        IntentDependencies.service = nil
        let query = NoteQuery()
        let entities = try await query.entities(for: ["n1"])
        XCTAssertTrue(entities.isEmpty)
    }

    func testSuggestedEntities_returnsAll_whenUnder20() async throws {
        let query = NoteQuery()
        let entities = try await query.suggestedEntities()
        XCTAssertEqual(entities.count, 3)
    }

    func testSuggestedEntities_capsAt20() async throws {
        mock.notes = (1...25).map { makeNote(id: "n\($0)", title: "Note \($0)") }
        let query = NoteQuery()
        let entities = try await query.suggestedEntities()
        XCTAssertEqual(entities.count, 20)
    }

    func testSuggestedEntities_withNoService_returnsEmpty() async throws {
        IntentDependencies.service = nil
        let query = NoteQuery()
        let entities = try await query.suggestedEntities()
        XCTAssertTrue(entities.isEmpty)
    }
}

// MARK: - 2.2 FolderQuery

final class FolderQueryTests: XCTestCase {
    private let mock = MockIntentService()

    override func setUp() {
        super.setUp()
        mock.storageDirectories = [
            StorageDirectoryResult(id: "sd1", name: "Personal"),
            StorageDirectoryResult(id: "sd2", name: "Work"),
        ]
        mock.folders = [
            makeFolder(id: "f1", name: "Projects", sdId: "sd1"),
            makeFolder(id: "f2", name: "Inbox", sdId: "sd2"),
            makeFolder(id: "f3", name: "Archive", sdId: "sd1"),
        ]
        IntentDependencies.service = mock
    }

    override func tearDown() {
        IntentDependencies.service = nil
        super.tearDown()
    }

    func testEntitiesForIds_returnsMatchingEntity_acrossSDs() async throws {
        let query = FolderQuery()
        let entities = try await query.entities(for: ["f2"])
        XCTAssertEqual(entities.count, 1)
        XCTAssertEqual(entities.first?.id, "f2")
    }

    func testEntitiesForIds_skipsUnknownIds() async throws {
        let query = FolderQuery()
        let entities = try await query.entities(for: ["does-not-exist"])
        XCTAssertTrue(entities.isEmpty)
    }

    func testEntitiesForIds_withNoService_returnsEmpty() async throws {
        IntentDependencies.service = nil
        let query = FolderQuery()
        let entities = try await query.entities(for: ["f1"])
        XCTAssertTrue(entities.isEmpty)
    }

    func testSuggestedEntities_returnsAll_whenUnder20() async throws {
        let query = FolderQuery()
        let entities = try await query.suggestedEntities()
        XCTAssertEqual(entities.count, 3)
    }

    func testSuggestedEntities_capsAt20() async throws {
        mock.folders = (1...25).map { makeFolder(id: "f\($0)", name: "Folder \($0)") }
        let query = FolderQuery()
        let entities = try await query.suggestedEntities()
        XCTAssertEqual(entities.count, 20)
    }

    func testSuggestedEntities_withNoService_returnsEmpty() async throws {
        IntentDependencies.service = nil
        let query = FolderQuery()
        let entities = try await query.suggestedEntities()
        XCTAssertTrue(entities.isEmpty)
    }
}

// MARK: - 2.3 EntityStringQuery (NoteQuery)

final class NoteQueryStringTests: XCTestCase {
    private let mock = MockIntentService()

    override func setUp() {
        super.setUp()
        mock.notes = [
            makeNote(id: "n1", title: "Shopping List"),
            makeNote(id: "n2", title: "Meeting Notes"),
            makeNote(id: "n3", title: "shopping ideas"),
        ]
        IntentDependencies.service = mock
    }

    override func tearDown() {
        IntentDependencies.service = nil
        super.tearDown()
    }

    func testEntitiesMatchingString_returnsFilteredNotes() async throws {
        let query = NoteQuery()
        let entities = try await query.entities(matching: "shopping")
        XCTAssertEqual(entities.count, 2)
        XCTAssertTrue(entities.contains { $0.id == "n1" })
        XCTAssertTrue(entities.contains { $0.id == "n3" })
    }

    func testEntitiesMatchingString_noMatch_returnsEmpty() async throws {
        let query = NoteQuery()
        let entities = try await query.entities(matching: "xyz-no-match")
        XCTAssertTrue(entities.isEmpty)
    }

    func testEntitiesMatchingString_withNoService_returnsEmpty() async throws {
        IntentDependencies.service = nil
        let query = NoteQuery()
        let entities = try await query.entities(matching: "shopping")
        XCTAssertTrue(entities.isEmpty)
    }
}

// MARK: - 2.3 EntityStringQuery (FolderQuery)

final class FolderQueryStringTests: XCTestCase {
    private let mock = MockIntentService()

    override func setUp() {
        super.setUp()
        mock.folders = [
            makeFolder(id: "f1", name: "Projects"),
            makeFolder(id: "f2", name: "Project Alpha"),
            makeFolder(id: "f3", name: "Archive"),
        ]
        IntentDependencies.service = mock
    }

    override func tearDown() {
        IntentDependencies.service = nil
        super.tearDown()
    }

    func testEntitiesMatchingString_returnsFilteredFolders() async throws {
        let query = FolderQuery()
        let entities = try await query.entities(matching: "project")
        XCTAssertEqual(entities.count, 2)
        XCTAssertTrue(entities.contains { $0.id == "f1" })
        XCTAssertTrue(entities.contains { $0.id == "f2" })
    }

    func testEntitiesMatchingString_noMatch_returnsEmpty() async throws {
        let query = FolderQuery()
        let entities = try await query.entities(matching: "xyz-no-match")
        XCTAssertTrue(entities.isEmpty)
    }

    func testEntitiesMatchingString_withNoService_returnsEmpty() async throws {
        IntentDependencies.service = nil
        let query = FolderQuery()
        let entities = try await query.entities(matching: "project")
        XCTAssertTrue(entities.isEmpty)
    }
}
