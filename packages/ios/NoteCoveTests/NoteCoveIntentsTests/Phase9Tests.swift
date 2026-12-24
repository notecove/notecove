import XCTest
import NoteCoveIntents
import Foundation

// MARK: - Helpers (Phase 9)

private func p9Note(id: String, title: String, sdId: String = "sd1") -> NoteResult {
    NoteResult(id: id, title: title, folderId: nil, storageDirectoryId: sdId,
               pinned: false, created: Date(), modified: Date())
}

private func p9Task(id: String, title: String) -> TaskResult {
    TaskResult(id: id, title: title, projectId: "proj1",
               stateId: "state-open", stateName: "Open", isTerminalState: false,
               priority: nil, folderId: nil, storageDirectoryId: "sd1",
               hasBlockers: false, created: Date(), modified: Date())
}

private func p9Project(id: String, name: String, slugPrefix: String = "PROJ") -> ProjectResult {
    ProjectResult(
        id: id, name: name, slugPrefix: slugPrefix,
        states: [StateResult(id: "state-open", name: "Open", isTerminal: false)]
    )
}

// MARK: - 9.1 FindProjectsIntent

final class FindProjectsIntentTests: XCTestCase {
    private let mock = MockIntentService()

    override func setUp() {
        super.setUp()
        mock.projects = [
            p9Project(id: "proj1", name: "Work"),
            p9Project(id: "proj2", name: "Personal"),
        ]
        IntentDependencies.service = mock
    }

    override func tearDown() {
        IntentDependencies.service = nil
        super.tearDown()
    }

    func testPerform_returnsAllProjects() async throws {
        let intent = FindProjectsIntent()

        let result = try await intent.perform()
        let projects = try XCTUnwrap(result.value)
        XCTAssertEqual(projects.count, 2)
    }

    func testPerform_noService_throws() async throws {
        IntentDependencies.service = nil
        let intent = FindProjectsIntent()

        do {
            _ = try await intent.perform()
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }

    func testPerform_emptyList_returnsEmpty() async throws {
        mock.projects = []
        let intent = FindProjectsIntent()

        let result = try await intent.perform()
        let projects = try XCTUnwrap(result.value)
        XCTAssertTrue(projects.isEmpty)
    }
}

// MARK: - 9.2 GetProjectDetailsIntent

final class GetProjectDetailsIntentTests: XCTestCase {
    private let mock = MockIntentService()

    override func setUp() {
        super.setUp()
        mock.projects = [p9Project(id: "proj1", name: "Work")]
        IntentDependencies.service = mock
    }

    override func tearDown() {
        IntentDependencies.service = nil
        super.tearDown()
    }

    func testPerform_returnsProjectDetails() async throws {
        var intent = GetProjectDetailsIntent()
        intent.project = ProjectEntity(from: p9Project(id: "proj1", name: "Work"))

        let result = try await intent.perform()
        let entity = try XCTUnwrap(result.value)
        XCTAssertEqual(entity.id, "proj1")
        XCTAssertEqual(entity.name, "Work")
    }

    func testPerform_noService_throws() async throws {
        IntentDependencies.service = nil
        var intent = GetProjectDetailsIntent()
        intent.project = ProjectEntity(from: p9Project(id: "proj1", name: "Work"))

        do {
            _ = try await intent.perform()
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }

    func testPerform_projectNotFound_throws() async throws {
        var intent = GetProjectDetailsIntent()
        intent.project = ProjectEntity(from: p9Project(id: "does-not-exist", name: "Gone"))

        do {
            _ = try await intent.perform()
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }
}

// MARK: - 9.3 UnifiedSearchIntent

final class UnifiedSearchIntentTests: XCTestCase {
    private let mock = MockIntentService()

    override func setUp() {
        super.setUp()
        mock.notes = [
            p9Note(id: "n1", title: "Shopping List"),
            p9Note(id: "n2", title: "Meeting Notes"),
        ]
        mock.tasks = [
            p9Task(id: "t1", title: "Buy groceries"),
            p9Task(id: "t2", title: "Write report"),
        ]
        IntentDependencies.service = mock
    }

    override func tearDown() {
        IntentDependencies.service = nil
        super.tearDown()
    }

    func testPerform_returnsMatchingNotesAndTasks() async throws {
        var intent = UnifiedSearchIntent()
        intent.searchQuery = "report"

        let result = try await intent.perform()
        let items = try XCTUnwrap(result.value)
        XCTAssertEqual(items.count, 1)
        XCTAssertEqual(items.first?.underlyingId, "t2")
    }

    func testPerform_notesFilterType_returnsNotesOnly() async throws {
        var intent = UnifiedSearchIntent()
        intent.searchQuery = "list"
        intent.typeFilter = .notes

        let result = try await intent.perform()
        let items = try XCTUnwrap(result.value)
        XCTAssertEqual(items.count, 1)
        XCTAssertEqual(items.first?.resultType, .note)
    }

    func testPerform_tasksFilterType_returnsTasksOnly() async throws {
        var intent = UnifiedSearchIntent()
        intent.searchQuery = "report"
        intent.typeFilter = .tasks

        let result = try await intent.perform()
        let items = try XCTUnwrap(result.value)
        XCTAssertEqual(items.count, 1)
        XCTAssertEqual(items.first?.resultType, .task)
    }

    func testPerform_noService_throws() async throws {
        IntentDependencies.service = nil
        var intent = UnifiedSearchIntent()
        intent.searchQuery = "test"

        do {
            _ = try await intent.perform()
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }

    func testPerform_noMatch_returnsEmpty() async throws {
        var intent = UnifiedSearchIntent()
        intent.searchQuery = "xyz-no-match"

        let result = try await intent.perform()
        let items = try XCTUnwrap(result.value)
        XCTAssertTrue(items.isEmpty)
    }

    func testPerform_allFilter_returnsMixed() async throws {
        var intent = UnifiedSearchIntent()
        intent.searchQuery = "list"
        intent.typeFilter = .all

        let result = try await intent.perform()
        let items = try XCTUnwrap(result.value)
        // "Shopping List" note matches
        XCTAssertGreaterThanOrEqual(items.count, 1)
    }
}
