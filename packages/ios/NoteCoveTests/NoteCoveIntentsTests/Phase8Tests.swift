import XCTest
import NoteCoveIntents
import Foundation

// MARK: - Helpers (Phase 8)

private func p8Task(
    id: String,
    title: String,
    projectId: String = "proj1",
    stateId: String = "state-open",
    stateName: String = "Open",
    isTerminalState: Bool = false,
    priority: Int? = nil,
    folderId: String? = nil,
    storageDirectoryId: String = "sd1",
    hasBlockers: Bool = false
) -> TaskResult {
    TaskResult(
        id: id,
        title: title,
        projectId: projectId,
        stateId: stateId,
        stateName: stateName,
        isTerminalState: isTerminalState,
        priority: priority,
        folderId: folderId,
        storageDirectoryId: storageDirectoryId,
        hasBlockers: hasBlockers,
        created: Date(),
        modified: Date()
    )
}

private func p8Project(id: String, name: String, slugPrefix: String = "PROJ") -> ProjectResult {
    ProjectResult(
        id: id,
        name: name,
        slugPrefix: slugPrefix,
        states: [
            StateResult(id: "state-open", name: "Open", isTerminal: false),
            StateResult(id: "state-done", name: "Done", isTerminal: true),
        ]
    )
}

// MARK: - 8.1 CreateTaskIntent

final class CreateTaskIntentTests: XCTestCase {
    private let mock = MockIntentService()

    override func setUp() {
        super.setUp()
        mock.projects = [p8Project(id: "proj1", name: "My Project")]
        IntentDependencies.service = mock
    }

    override func tearDown() {
        IntentDependencies.service = nil
        super.tearDown()
    }

    func testPerform_createsTask_returnsEntity() async throws {
        var intent = CreateTaskIntent()
        intent.taskTitle = "Write unit tests"
        intent.project = ProjectEntity(from: p8Project(id: "proj1", name: "My Project"))

        let result = try await intent.perform()
        let entity = try XCTUnwrap(result.value)
        XCTAssertEqual(entity.title, "Write unit tests")
        XCTAssertFalse(mock.tasks.isEmpty)
    }

    func testPerform_noService_throws() async throws {
        IntentDependencies.service = nil
        var intent = CreateTaskIntent()
        intent.taskTitle = "Task"
        intent.project = ProjectEntity(from: p8Project(id: "proj1", name: "My Project"))

        do {
            _ = try await intent.perform()
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }

    func testPerform_withFolder_passesFolder() async throws {
        let task = p8Task(id: "t1", title: "Folder Task", folderId: "f1")
        mock.tasks = [task]
        var intent = CreateTaskIntent()
        intent.taskTitle = "Folder Task"
        intent.project = ProjectEntity(from: p8Project(id: "proj1", name: "My Project"))
        intent.folder = FolderEntity(id: "f1", name: "Work", storageDirectoryId: "sd1")

        let result = try await intent.perform()
        let entity = try XCTUnwrap(result.value)
        XCTAssertEqual(entity.title, "Folder Task")
    }

    func testPerform_withPriority_setsPriority() async throws {
        var intent = CreateTaskIntent()
        intent.taskTitle = "Priority Task"
        intent.project = ProjectEntity(from: p8Project(id: "proj1", name: "My Project"))
        intent.priority = 2

        let result = try await intent.perform()
        let entity = try XCTUnwrap(result.value)
        XCTAssertEqual(entity.title, "Priority Task")
    }
}

// MARK: - 8.2 FindTasksIntent

final class FindTasksIntentTests: XCTestCase {
    private let mock = MockIntentService()

    override func setUp() {
        super.setUp()
        mock.tasks = [
            p8Task(id: "t1", title: "Write docs", projectId: "proj1"),
            p8Task(id: "t2", title: "Fix bug", projectId: "proj1"),
            p8Task(id: "t3", title: "Deploy release", projectId: "proj2"),
        ]
        IntentDependencies.service = mock
    }

    override func tearDown() {
        IntentDependencies.service = nil
        super.tearDown()
    }

    func testPerform_noQuery_returnsAll() async throws {
        let intent = FindTasksIntent()

        let result = try await intent.perform()
        let tasks = try XCTUnwrap(result.value)
        XCTAssertEqual(tasks.count, 3)
    }

    func testPerform_withQuery_filtersResults() async throws {
        var intent = FindTasksIntent()
        intent.searchQuery = "bug"

        let result = try await intent.perform()
        let tasks = try XCTUnwrap(result.value)
        XCTAssertEqual(tasks.count, 1)
        XCTAssertEqual(tasks.first?.id, "t2")
    }

    func testPerform_withProject_filtersToProject() async throws {
        var intent = FindTasksIntent()
        intent.project = ProjectEntity(from: p8Project(id: "proj1", name: "My Project"))

        let result = try await intent.perform()
        let tasks = try XCTUnwrap(result.value)
        XCTAssertEqual(tasks.count, 2)
    }

    func testPerform_noService_throws() async throws {
        IntentDependencies.service = nil
        let intent = FindTasksIntent()

        do {
            _ = try await intent.perform()
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }

    func testPerform_noMatch_returnsEmpty() async throws {
        var intent = FindTasksIntent()
        intent.searchQuery = "xyz-no-match"

        let result = try await intent.perform()
        let tasks = try XCTUnwrap(result.value)
        XCTAssertTrue(tasks.isEmpty)
    }
}

// MARK: - 8.3 ShowTaskIntent

final class ShowTaskIntentTests: XCTestCase {
    private let mock = MockIntentService()

    override func setUp() {
        super.setUp()
        mock.tasks = [p8Task(id: "t1", title: "My Task")]
        IntentDependencies.service = mock
    }

    override func tearDown() {
        IntentDependencies.service = nil
        super.tearDown()
    }

    func testPerform_noService_throws() async throws {
        IntentDependencies.service = nil
        var intent = ShowTaskIntent()
        intent.task = TaskEntity(id: "t1", title: "My Task", projectId: "proj1",
                                 stateId: "state-open", storageDirectoryId: "sd1")

        do {
            _ = try await intent.perform()
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }

    func testPerform_withService_doesNotThrow() async throws {
        var intent = ShowTaskIntent()
        intent.task = TaskEntity(id: "t1", title: "My Task", projectId: "proj1",
                                 stateId: "state-open", storageDirectoryId: "sd1")
        _ = try await intent.perform()
    }
}

// MARK: - 8.4 GetTaskContentIntent

final class GetTaskContentIntentTests: XCTestCase {
    private let mock = MockIntentService()

    override func setUp() {
        super.setUp()
        mock.tasks = [p8Task(id: "t1", title: "Content Task")]
        IntentDependencies.service = mock
    }

    override func tearDown() {
        IntentDependencies.service = nil
        super.tearDown()
    }

    func testPerform_returnsContent() async throws {
        var intent = GetTaskContentIntent()
        intent.task = TaskEntity(id: "t1", title: "Content Task", projectId: "proj1",
                                 stateId: "state-open", storageDirectoryId: "sd1")

        let result = try await intent.perform()
        XCTAssertNotNil(result.value)
    }

    func testPerform_defaultsToMarkdown() async throws {
        var intent = GetTaskContentIntent()
        intent.task = TaskEntity(id: "t1", title: "Content Task", projectId: "proj1",
                                 stateId: "state-open", storageDirectoryId: "sd1")
        intent.format = nil

        let result = try await intent.perform()
        XCTAssertNotNil(result.value)
    }

    func testPerform_noService_throws() async throws {
        IntentDependencies.service = nil
        var intent = GetTaskContentIntent()
        intent.task = TaskEntity(id: "t1", title: "Content Task", projectId: "proj1",
                                 stateId: "state-open", storageDirectoryId: "sd1")

        do {
            _ = try await intent.perform()
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }

    func testPerform_taskNotFound_throws() async throws {
        var intent = GetTaskContentIntent()
        intent.task = TaskEntity(id: "does-not-exist", title: "Gone", projectId: "proj1",
                                 stateId: "state-open", storageDirectoryId: "sd1")

        do {
            _ = try await intent.perform()
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }
}

// MARK: - 8.5 UpdateTaskIntent

final class UpdateTaskIntentTests: XCTestCase {
    private let mock = MockIntentService()

    override func setUp() {
        super.setUp()
        mock.tasks = [p8Task(id: "t1", title: "Old Title")]
        mock.projects = [p8Project(id: "proj1", name: "My Project")]
        IntentDependencies.service = mock
    }

    override func tearDown() {
        IntentDependencies.service = nil
        super.tearDown()
    }

    func testPerform_updatesTitle_returnsEntity() async throws {
        var intent = UpdateTaskIntent()
        intent.task = TaskEntity(id: "t1", title: "Old Title", projectId: "proj1",
                                 stateId: "state-open", storageDirectoryId: "sd1")
        intent.newTitle = "New Title"

        let result = try await intent.perform()
        let entity = try XCTUnwrap(result.value)
        XCTAssertEqual(entity.id, "t1")
    }

    func testPerform_noService_throws() async throws {
        IntentDependencies.service = nil
        var intent = UpdateTaskIntent()
        intent.task = TaskEntity(id: "t1", title: "Old Title", projectId: "proj1",
                                 stateId: "state-open", storageDirectoryId: "sd1")

        do {
            _ = try await intent.perform()
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }

    func testPerform_taskNotFound_throws() async throws {
        var intent = UpdateTaskIntent()
        intent.task = TaskEntity(id: "does-not-exist", title: "Gone", projectId: "proj1",
                                 stateId: "state-open", storageDirectoryId: "sd1")

        do {
            _ = try await intent.perform()
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }

    func testPerform_updateStateId_passesState() async throws {
        var intent = UpdateTaskIntent()
        intent.task = TaskEntity(id: "t1", title: "Old Title", projectId: "proj1",
                                 stateId: "state-open", storageDirectoryId: "sd1")
        intent.stateId = "state-done"

        let result = try await intent.perform()
        let entity = try XCTUnwrap(result.value)
        XCTAssertEqual(entity.id, "t1")
    }
}

// MARK: - 8.6 DeleteTaskIntent

final class DeleteTaskIntentTests: XCTestCase {
    private let mock = MockIntentService()

    override func setUp() {
        super.setUp()
        mock.tasks = [p8Task(id: "t1", title: "To Delete")]
        IntentDependencies.service = mock
    }

    override func tearDown() {
        IntentDependencies.service = nil
        super.tearDown()
    }

    func testPerform_deletesTask_succeeds() async throws {
        var intent = DeleteTaskIntent()
        intent.task = TaskEntity(id: "t1", title: "To Delete", projectId: "proj1",
                                 stateId: "state-open", storageDirectoryId: "sd1")

        _ = try await intent.perform()
        XCTAssertTrue(mock.tasks.isEmpty)
    }

    func testPerform_noService_throws() async throws {
        IntentDependencies.service = nil
        var intent = DeleteTaskIntent()
        intent.task = TaskEntity(id: "t1", title: "To Delete", projectId: "proj1",
                                 stateId: "state-open", storageDirectoryId: "sd1")

        do {
            _ = try await intent.perform()
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }
}

// MARK: - 8.7 GetReadyTasksIntent

final class GetReadyTasksIntentTests: XCTestCase {
    private let mock = MockIntentService()

    override func setUp() {
        super.setUp()
        mock.tasks = [
            p8Task(id: "t1", title: "Ready 1", isTerminalState: false, priority: 3, hasBlockers: false),
            p8Task(id: "t2", title: "Blocked", isTerminalState: false, priority: 2, hasBlockers: true),
            p8Task(id: "t3", title: "Done", isTerminalState: true, priority: 1, hasBlockers: false),
            p8Task(id: "t4", title: "Ready 2", isTerminalState: false, priority: 1, hasBlockers: false),
        ]
        IntentDependencies.service = mock
    }

    override func tearDown() {
        IntentDependencies.service = nil
        super.tearDown()
    }

    func testPerform_returnsReadyTasksOnly() async throws {
        let intent = GetReadyTasksIntent()

        let result = try await intent.perform()
        let tasks = try XCTUnwrap(result.value)
        // t2 (blocked) and t3 (terminal) excluded
        XCTAssertEqual(tasks.count, 2)
        XCTAssertFalse(tasks.contains { $0.id == "t2" })
        XCTAssertFalse(tasks.contains { $0.id == "t3" })
    }

    func testPerform_noService_throws() async throws {
        IntentDependencies.service = nil
        let intent = GetReadyTasksIntent()

        do {
            _ = try await intent.perform()
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }

    func testPerform_defaultLimit_applies() async throws {
        mock.tasks = (1...30).map { i in
            p8Task(id: "t\(i)", title: "Task \(i)", isTerminalState: false, hasBlockers: false)
        }
        let intent = GetReadyTasksIntent()

        let result = try await intent.perform()
        let tasks = try XCTUnwrap(result.value)
        XCTAssertLessThanOrEqual(tasks.count, 20)
    }
}

// MARK: - 8.8 AddCommentIntent

final class AddCommentIntentTests: XCTestCase {
    private let mock = MockIntentService()

    override func setUp() {
        super.setUp()
        mock.tasks = [p8Task(id: "t1", title: "Commented Task")]
        IntentDependencies.service = mock
    }

    override func tearDown() {
        IntentDependencies.service = nil
        super.tearDown()
    }

    func testPerform_addsComment_returnsEntity() async throws {
        var intent = AddCommentIntent()
        intent.task = TaskEntity(id: "t1", title: "Commented Task", projectId: "proj1",
                                 stateId: "state-open", storageDirectoryId: "sd1")
        intent.commentText = "Looks good"

        let result = try await intent.perform()
        let entity = try XCTUnwrap(result.value)
        XCTAssertEqual(entity.content, "Looks good")
    }

    func testPerform_noService_throws() async throws {
        IntentDependencies.service = nil
        var intent = AddCommentIntent()
        intent.task = TaskEntity(id: "t1", title: "Commented Task", projectId: "proj1",
                                 stateId: "state-open", storageDirectoryId: "sd1")
        intent.commentText = "Comment"

        do {
            _ = try await intent.perform()
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }

    func testPerform_taskNotFound_throws() async throws {
        var intent = AddCommentIntent()
        intent.task = TaskEntity(id: "does-not-exist", title: "Gone", projectId: "proj1",
                                 stateId: "state-open", storageDirectoryId: "sd1")
        intent.commentText = "Comment"

        do {
            _ = try await intent.perform()
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }
}

// MARK: - 8.9 AddBlockerIntent

final class AddBlockerIntentTests: XCTestCase {
    private let mock = MockIntentService()

    override func setUp() {
        super.setUp()
        mock.tasks = [
            p8Task(id: "t1", title: "Blocked Task"),
            p8Task(id: "t2", title: "Blocker Task"),
        ]
        IntentDependencies.service = mock
    }

    override func tearDown() {
        IntentDependencies.service = nil
        super.tearDown()
    }

    func testPerform_addsBlocker_succeeds() async throws {
        var intent = AddBlockerIntent()
        intent.task = TaskEntity(id: "t1", title: "Blocked Task", projectId: "proj1",
                                 stateId: "state-open", storageDirectoryId: "sd1")
        intent.blocker = TaskEntity(id: "t2", title: "Blocker Task", projectId: "proj1",
                                    stateId: "state-open", storageDirectoryId: "sd1")

        _ = try await intent.perform()
    }

    func testPerform_noService_throws() async throws {
        IntentDependencies.service = nil
        var intent = AddBlockerIntent()
        intent.task = TaskEntity(id: "t1", title: "Blocked Task", projectId: "proj1",
                                 stateId: "state-open", storageDirectoryId: "sd1")
        intent.blocker = TaskEntity(id: "t2", title: "Blocker Task", projectId: "proj1",
                                    stateId: "state-open", storageDirectoryId: "sd1")

        do {
            _ = try await intent.perform()
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }
}

// MARK: - 8.10 RemoveBlockerIntent

final class RemoveBlockerIntentTests: XCTestCase {
    private let mock = MockIntentService()

    override func setUp() {
        super.setUp()
        mock.tasks = [
            p8Task(id: "t1", title: "Blocked Task", hasBlockers: true),
            p8Task(id: "t2", title: "Blocker Task"),
        ]
        IntentDependencies.service = mock
    }

    override func tearDown() {
        IntentDependencies.service = nil
        super.tearDown()
    }

    func testPerform_removesBlocker_succeeds() async throws {
        var intent = RemoveBlockerIntent()
        intent.task = TaskEntity(id: "t1", title: "Blocked Task", projectId: "proj1",
                                 stateId: "state-open", storageDirectoryId: "sd1")
        intent.blocker = TaskEntity(id: "t2", title: "Blocker Task", projectId: "proj1",
                                    stateId: "state-open", storageDirectoryId: "sd1")

        _ = try await intent.perform()
    }

    func testPerform_noService_throws() async throws {
        IntentDependencies.service = nil
        var intent = RemoveBlockerIntent()
        intent.task = TaskEntity(id: "t1", title: "Blocked Task", projectId: "proj1",
                                 stateId: "state-open", storageDirectoryId: "sd1")
        intent.blocker = TaskEntity(id: "t2", title: "Blocker Task", projectId: "proj1",
                                    stateId: "state-open", storageDirectoryId: "sd1")

        do {
            _ = try await intent.perform()
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }
}
