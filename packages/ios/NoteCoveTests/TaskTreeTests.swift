import XCTest
@testable import NoteCove

private extension NCTask {
    static func stub(id: String, parentTaskId: String? = nil) -> NCTask {
        NCTask(
            id: id, sdId: "test-sd", title: id, folderId: nil,
            projectId: "proj", stateId: "state", typeId: nil, priority: nil,
            parentTaskId: parentTaskId, slugShort: id, slugFull: id,
            childCount: 0, blockerCount: 0, discoveredFromCount: 0,
            createdAt: Date(), modifiedAt: Date()
        )
    }
}

/// Unit tests for the getDescendantIds helper used by the board subtree filter.
final class TaskTreeTests: XCTestCase {

    // MARK: - Helpers

    /// Makes a minimal task stub for tree testing
    private func task(id: String, parentTaskId: String? = nil) -> NCTask {
        NCTask.stub(id: id, parentTaskId: parentTaskId)
    }

    // MARK: - Tests

    func test_includesFocusTask() {
        let tasks = [task(id: "a")]
        let result = NCTask.getDescendantIds(focusId: "a", allTasks: tasks)
        XCTAssertEqual(result, Set(["a"]))
    }

    func test_noChildrenReturnsOnlyFocusTask() {
        let tasks = [task(id: "a"), task(id: "b")]
        let result = NCTask.getDescendantIds(focusId: "a", allTasks: tasks)
        XCTAssertEqual(result, Set(["a"]))
    }

    func test_includesDirectChildren() {
        let tasks = [
            task(id: "parent"),
            task(id: "child1", parentTaskId: "parent"),
            task(id: "child2", parentTaskId: "parent"),
            task(id: "unrelated"),
        ]
        let result = NCTask.getDescendantIds(focusId: "parent", allTasks: tasks)
        XCTAssertEqual(result, Set(["parent", "child1", "child2"]))
    }

    func test_includesGrandchildrenAndDeeper() {
        let tasks = [
            task(id: "root"),
            task(id: "child", parentTaskId: "root"),
            task(id: "grandchild", parentTaskId: "child"),
            task(id: "great", parentTaskId: "grandchild"),
            task(id: "other"),
        ]
        let result = NCTask.getDescendantIds(focusId: "root", allTasks: tasks)
        XCTAssertEqual(result, Set(["root", "child", "grandchild", "great"]))
    }

    func test_wideFanOut() {
        var tasks = [task(id: "root")]
        for i in 0..<10 {
            tasks.append(task(id: "child\(i)", parentTaskId: "root"))
        }
        let result = NCTask.getDescendantIds(focusId: "root", allTasks: tasks)
        XCTAssertEqual(result.count, 11)
        XCTAssertTrue(result.contains("root"))
        for i in 0..<10 {
            XCTAssertTrue(result.contains("child\(i)"))
        }
    }

    func test_unknownFocusIdReturnsSingletonSet() {
        let tasks = [task(id: "a")]
        let result = NCTask.getDescendantIds(focusId: "nonexistent", allTasks: tasks)
        XCTAssertEqual(result, Set(["nonexistent"]))
    }

    func test_emptyTaskListReturnsSingletonSet() {
        let result = NCTask.getDescendantIds(focusId: "a", allTasks: [])
        XCTAssertEqual(result, Set(["a"]))
    }

    func test_doesNotIncludeSiblingSubtrees() {
        let tasks = [
            task(id: "root"),
            task(id: "a", parentTaskId: "root"),
            task(id: "a1", parentTaskId: "a"),
            task(id: "b", parentTaskId: "root"),
            task(id: "b1", parentTaskId: "b"),
        ]
        let result = NCTask.getDescendantIds(focusId: "a", allTasks: tasks)
        XCTAssertEqual(result, Set(["a", "a1"]))
        XCTAssertFalse(result.contains("b"))
        XCTAssertFalse(result.contains("b1"))
        XCTAssertFalse(result.contains("root"))
    }
}
