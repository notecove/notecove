import XCTest
import NoteCoveIntents
import Foundation

// MARK: - Helpers

private func makeTask(
    id: String,
    title: String,
    projectId: String = "proj1",
    stateId: String = "state1",
    isTerminalState: Bool = false,
    hasBlockers: Bool = false,
    sdId: String = "sd1",
    folderId: String? = nil
) -> TaskResult {
    TaskResult(
        id: id,
        title: title,
        projectId: projectId,
        stateId: stateId,
        stateName: "To Do",
        isTerminalState: isTerminalState,
        priority: nil,
        folderId: folderId,
        storageDirectoryId: sdId,
        hasBlockers: hasBlockers,
        created: Date(),
        modified: Date()
    )
}

private func makeProject(id: String, name: String, slugPrefix: String = "TEST") -> ProjectResult {
    ProjectResult(
        id: id,
        name: name,
        slugPrefix: slugPrefix,
        states: [
            StateResult(id: "state1", name: "To Do", isTerminal: false),
            StateResult(id: "done", name: "Done", isTerminal: true),
        ]
    )
}

private func makeComment(id: String, taskId: String, content: String) -> CommentResult {
    CommentResult(id: id, taskId: taskId, content: content, created: Date())
}

private func makeNote(id: String, title: String, sdId: String = "sd1") -> NoteResult {
    NoteResult(id: id, title: title, folderId: nil, storageDirectoryId: sdId,
               pinned: false, created: Date(), modified: Date())
}

// MARK: - 7.1 TaskEntity

final class TaskEntityTests: XCTestCase {
    func testInitFromResult_copiesAllFields() {
        let result = makeTask(id: "t1", title: "Fix bug", projectId: "p1", stateId: "s1", sdId: "sd2")
        let entity = TaskEntity(from: result)
        XCTAssertEqual(entity.id, "t1")
        XCTAssertEqual(entity.title, "Fix bug")
        XCTAssertEqual(entity.projectId, "p1")
        XCTAssertEqual(entity.stateId, "s1")
        XCTAssertEqual(entity.storageDirectoryId, "sd2")
    }

    func testDisplayRepresentation_usesTitle() {
        let entity = TaskEntity(id: "t1", title: "My Task", projectId: "p1", stateId: "s1", storageDirectoryId: "sd1")
        let rep = entity.displayRepresentation
        XCTAssertEqual(String(localized: rep.title), "My Task")
    }

    func testDisplayRepresentation_fallsBackToId_whenTitleEmpty() {
        let entity = TaskEntity(id: "task-id-abc", title: "", projectId: "p1", stateId: "s1", storageDirectoryId: "sd1")
        let rep = entity.displayRepresentation
        XCTAssertEqual(String(localized: rep.title), "task-id-abc")
    }

    func testInitDirectly_setsAllFields() {
        let entity = TaskEntity(id: "x", title: "T", projectId: "p", stateId: "s", storageDirectoryId: "sd")
        XCTAssertEqual(entity.id, "x")
        XCTAssertEqual(entity.title, "T")
        XCTAssertEqual(entity.projectId, "p")
        XCTAssertEqual(entity.stateId, "s")
        XCTAssertEqual(entity.storageDirectoryId, "sd")
    }
}

// MARK: - 7.2 ProjectEntity

final class ProjectEntityTests: XCTestCase {
    func testInitFromResult_copiesAllFields() {
        let result = makeProject(id: "proj1", name: "Engineering", slugPrefix: "ENG")
        let entity = ProjectEntity(from: result)
        XCTAssertEqual(entity.id, "proj1")
        XCTAssertEqual(entity.name, "Engineering")
        XCTAssertEqual(entity.slugPrefix, "ENG")
    }

    func testDisplayRepresentation_usesName() {
        let entity = ProjectEntity(id: "p1", name: "My Project", slugPrefix: "MP")
        let rep = entity.displayRepresentation
        XCTAssertEqual(String(localized: rep.title), "My Project")
    }

    func testDisplayRepresentation_fallsBackToId_whenNameEmpty() {
        let entity = ProjectEntity(id: "project-id-xyz", name: "", slugPrefix: "X")
        let rep = entity.displayRepresentation
        XCTAssertEqual(String(localized: rep.title), "project-id-xyz")
    }
}

// MARK: - 7.3 CommentEntity

final class CommentEntityTests: XCTestCase {
    func testInitFromResult_copiesAllFields() {
        let result = makeComment(id: "c1", taskId: "t1", content: "Looks good")
        let entity = CommentEntity(from: result)
        XCTAssertEqual(entity.id, "c1")
        XCTAssertEqual(entity.content, "Looks good")
    }

    func testDisplayRepresentation_usesContent() {
        let entity = CommentEntity(id: "c1", content: "Nice work")
        let rep = entity.displayRepresentation
        XCTAssertEqual(String(localized: rep.title), "Nice work")
    }

    func testDisplayRepresentation_fallsBackToId_whenContentEmpty() {
        let entity = CommentEntity(id: "comment-abc", content: "")
        let rep = entity.displayRepresentation
        XCTAssertEqual(String(localized: rep.title), "comment-abc")
    }
}

// MARK: - 7.4 SearchResultEntity

final class SearchResultEntityTests: XCTestCase {
    func testInitFromNote_setsTypeAndId() {
        let note = makeNote(id: "n1", title: "My Note")
        let entity = SearchResultEntity(from: note)
        XCTAssertEqual(entity.resultType, .note)
        XCTAssertEqual(entity.title, "My Note")
        XCTAssertEqual(entity.underlyingId, "n1")
    }

    func testInitFromTask_setsTypeAndId() {
        let task = makeTask(id: "t1", title: "My Task")
        let entity = SearchResultEntity(from: task)
        XCTAssertEqual(entity.resultType, .task)
        XCTAssertEqual(entity.title, "My Task")
        XCTAssertEqual(entity.underlyingId, "t1")
    }

    func testIds_areDistinct_forNoteAndTask() {
        let note = makeNote(id: "same-id", title: "Note")
        let task = makeTask(id: "same-id", title: "Task")
        let noteEntity = SearchResultEntity(from: note)
        let taskEntity = SearchResultEntity(from: task)
        XCTAssertNotEqual(noteEntity.id, taskEntity.id)
    }

    func testDisplayRepresentation_usesTitle() {
        let note = makeNote(id: "n1", title: "Shopping List")
        let entity = SearchResultEntity(from: note)
        XCTAssertEqual(String(localized: entity.displayRepresentation.title), "Shopping List")
    }
}

// MARK: - 7.5 TaskQuery

final class TaskQueryTests: XCTestCase {
    private let mock = MockIntentService()

    override func setUp() {
        super.setUp()
        mock.tasks = [
            makeTask(id: "t1", title: "Design API"),
            makeTask(id: "t2", title: "Write tests"),
            makeTask(id: "t3", title: "Deploy app"),
        ]
        IntentDependencies.service = mock
    }

    override func tearDown() {
        IntentDependencies.service = nil
        super.tearDown()
    }

    func testEntitiesForIds_returnsMatchingEntities() async throws {
        let query = TaskQuery()
        let entities = try await query.entities(for: ["t1", "t3"])
        XCTAssertEqual(entities.count, 2)
        XCTAssertTrue(entities.contains { $0.id == "t1" })
        XCTAssertTrue(entities.contains { $0.id == "t3" })
    }

    func testEntitiesForIds_skipsUnknownIds() async throws {
        let query = TaskQuery()
        let entities = try await query.entities(for: ["t1", "does-not-exist"])
        XCTAssertEqual(entities.count, 1)
        XCTAssertEqual(entities.first?.id, "t1")
    }

    func testEntitiesForIds_withNoService_returnsEmpty() async throws {
        IntentDependencies.service = nil
        let query = TaskQuery()
        let entities = try await query.entities(for: ["t1"])
        XCTAssertTrue(entities.isEmpty)
    }

    func testSuggestedEntities_returnsAll_whenUnder20() async throws {
        let query = TaskQuery()
        let entities = try await query.suggestedEntities()
        XCTAssertEqual(entities.count, 3)
    }

    func testSuggestedEntities_capsAt20() async throws {
        mock.tasks = (1...25).map { makeTask(id: "t\($0)", title: "Task \($0)") }
        let query = TaskQuery()
        let entities = try await query.suggestedEntities()
        XCTAssertEqual(entities.count, 20)
    }

    func testSuggestedEntities_withNoService_returnsEmpty() async throws {
        IntentDependencies.service = nil
        let query = TaskQuery()
        let entities = try await query.suggestedEntities()
        XCTAssertTrue(entities.isEmpty)
    }
}

// MARK: - 7.5 TaskQuery string

final class TaskQueryStringTests: XCTestCase {
    private let mock = MockIntentService()

    override func setUp() {
        super.setUp()
        mock.tasks = [
            makeTask(id: "t1", title: "Design API"),
            makeTask(id: "t2", title: "Deploy app"),
            makeTask(id: "t3", title: "Write tests"),
        ]
        IntentDependencies.service = mock
    }

    override func tearDown() {
        IntentDependencies.service = nil
        super.tearDown()
    }

    func testEntitiesMatchingString_returnsFilteredTasks() async throws {
        let query = TaskQuery()
        let entities = try await query.entities(matching: "de")
        XCTAssertEqual(entities.count, 2)
        XCTAssertTrue(entities.contains { $0.id == "t1" })
        XCTAssertTrue(entities.contains { $0.id == "t2" })
    }

    func testEntitiesMatchingString_noMatch_returnsEmpty() async throws {
        let query = TaskQuery()
        let entities = try await query.entities(matching: "xyz-no-match")
        XCTAssertTrue(entities.isEmpty)
    }

    func testEntitiesMatchingString_withNoService_returnsEmpty() async throws {
        IntentDependencies.service = nil
        let query = TaskQuery()
        let entities = try await query.entities(matching: "design")
        XCTAssertTrue(entities.isEmpty)
    }
}

// MARK: - 7.6 ProjectQuery

final class ProjectQueryTests: XCTestCase {
    private let mock = MockIntentService()

    override func setUp() {
        super.setUp()
        mock.projects = [
            makeProject(id: "p1", name: "Engineering", slugPrefix: "ENG"),
            makeProject(id: "p2", name: "Marketing", slugPrefix: "MKT"),
        ]
        IntentDependencies.service = mock
    }

    override func tearDown() {
        IntentDependencies.service = nil
        super.tearDown()
    }

    func testEntitiesForIds_returnsMatchingProjects() async throws {
        let query = ProjectQuery()
        let entities = try await query.entities(for: ["p1"])
        XCTAssertEqual(entities.count, 1)
        XCTAssertEqual(entities.first?.id, "p1")
    }

    func testEntitiesForIds_skipsUnknownIds() async throws {
        let query = ProjectQuery()
        let entities = try await query.entities(for: ["does-not-exist"])
        XCTAssertTrue(entities.isEmpty)
    }

    func testEntitiesForIds_withNoService_returnsEmpty() async throws {
        IntentDependencies.service = nil
        let query = ProjectQuery()
        let entities = try await query.entities(for: ["p1"])
        XCTAssertTrue(entities.isEmpty)
    }

    func testSuggestedEntities_returnsAll() async throws {
        let query = ProjectQuery()
        let entities = try await query.suggestedEntities()
        XCTAssertEqual(entities.count, 2)
    }

    func testSuggestedEntities_withNoService_returnsEmpty() async throws {
        IntentDependencies.service = nil
        let query = ProjectQuery()
        let entities = try await query.suggestedEntities()
        XCTAssertTrue(entities.isEmpty)
    }
}
