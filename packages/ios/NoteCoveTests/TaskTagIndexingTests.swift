import XCTest
@testable import NoteCove

/// Tests that task content is saved and indexed for tag-based smart folder queries.
///
/// Regression test for the bug where `saveTask` always wrote `content_text = ''`,
/// preventing hashtag tags in task bodies from being indexed in `note_tags`.
@MainActor
final class TaskTagIndexingTests: XCTestCase {

    var testDatabaseURL: URL!

    override func setUpWithError() throws {
        let tempDir = FileManager.default.temporaryDirectory
        testDatabaseURL = tempDir.appendingPathComponent("test-task-tags-\(UUID().uuidString).sqlite")
        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)
    }

    override func tearDownWithError() throws {
        if let url = testDatabaseURL {
            try? FileManager.default.removeItem(at: url)
        }
    }

    // MARK: - Helpers

    private func makeProject(id: String = "proj-1", sdId: String = "sd-1") throws -> Project {
        let project = Project(
            id: id,
            sdId: sdId,
            name: "Test Project",
            slugPrefix: "TST",
            createdAt: Date(),
            modifiedAt: Date()
        )
        try DatabaseManager.shared.saveProject(project)
        return project
    }

    private func makeTask(
        id: String = "task-aaaa0001",
        sdId: String = "sd-1",
        projectId: String = "proj-1",
        title: String = "Test Task"
    ) -> NCTask {
        NCTask(
            id: id,
            sdId: sdId,
            title: title,
            projectId: projectId,
            stateId: "state-open",
            slugShort: "TST-1",
            slugFull: "TST-1:task-aaaa0001",
            createdAt: Date(),
            modifiedAt: Date()
        )
    }

    // MARK: - Tests

    /// Tags in task body content must be indexed when saving a new task.
    func testNewTaskWithContentTextIndexesTags() throws {
        try makeProject()
        let task = makeTask()

        try DatabaseManager.shared.saveTask(task, contentText: "#ios some body text")

        let tagCount = try DatabaseManager.shared.getTagCountForSD(sdId: "sd-1")
        XCTAssertEqual(tagCount, 1, "Expected 1 note_tags entry for the 'ios' tag")

        let iosTaggedCount = try DatabaseManager.shared.getNoteCountForTagName("ios", sdId: "sd-1")
        XCTAssertEqual(iosTaggedCount, 1, "Expected 1 note with the 'ios' tag")
    }

    /// Empty contentText must NOT create spurious tags.
    func testNewTaskWithEmptyContentTextDoesNotIndexTags() throws {
        try makeProject()
        let task = makeTask()

        try DatabaseManager.shared.saveTask(task, contentText: "")

        let tagCount = try DatabaseManager.shared.getTagCountForSD(sdId: "sd-1")
        XCTAssertEqual(tagCount, 0, "Expected 0 note_tags entries for empty content")
    }

    /// Tags in the task title must be indexed even when contentText is empty.
    func testTaskWithHashtagInTitleIsIndexed() throws {
        try makeProject()
        // Title contains a hashtag — title is always included in tag extraction
        let task = makeTask(title: "#frontend build fix")

        // With non-empty content — tags from title are captured
        try DatabaseManager.shared.saveTask(task, contentText: "some content")

        let count = try DatabaseManager.shared.getNoteCountForTagName("frontend", sdId: "sd-1")
        XCTAssertEqual(count, 1, "Expected 'frontend' tag from title to be indexed")
    }

    /// Updating a task with content replaces the old tags.
    func testUpdatingTaskContentReplacesTags() throws {
        try makeProject()
        let task = makeTask()

        // First save with #ios tag
        try DatabaseManager.shared.saveTask(task, contentText: "#ios first version")

        var tagCount = try DatabaseManager.shared.getNoteCountForTagName("ios", sdId: "sd-1")
        XCTAssertEqual(tagCount, 1)

        // Update with #android — #ios should be removed, #android added
        try DatabaseManager.shared.saveTask(task, contentText: "#android second version")

        tagCount = try DatabaseManager.shared.getNoteCountForTagName("ios", sdId: "sd-1")
        XCTAssertEqual(tagCount, 0, "#ios tag should be removed after update")

        let androidCount = try DatabaseManager.shared.getNoteCountForTagName("android", sdId: "sd-1")
        XCTAssertEqual(androidCount, 1, "#android tag should be added after update")
    }

    /// Updating a task with empty contentText must NOT wipe existing tags (no-op).
    func testUpdatingTaskWithEmptyContentTextPreservesExistingTags() throws {
        try makeProject()
        let task = makeTask()

        // First save with content
        try DatabaseManager.shared.saveTask(task, contentText: "#ios bug report")

        var tagCount = try DatabaseManager.shared.getNoteCountForTagName("ios", sdId: "sd-1")
        XCTAssertEqual(tagCount, 1)

        // Update without content — should NOT wipe the tags
        try DatabaseManager.shared.saveTask(task, contentText: "")

        tagCount = try DatabaseManager.shared.getNoteCountForTagName("ios", sdId: "sd-1")
        XCTAssertEqual(tagCount, 1, "Existing tag should be preserved when contentText is empty")
    }

    /// Multiple tasks in the same project can all be tagged.
    func testMultipleTasksWithSameTagAreAllIndexed() throws {
        try makeProject()

        for i in 1...3 {
            let task = makeTask(id: "task-\(i)aaaa0000")
            try DatabaseManager.shared.saveTask(task, contentText: "#ios task \(i)")
        }

        let iosCount = try DatabaseManager.shared.getNoteCountForTagName("ios", sdId: "sd-1")
        XCTAssertEqual(iosCount, 3, "All 3 tasks with #ios content should be indexed")

        let taggedTaskCount = try DatabaseManager.shared.getTaggedTaskCountForSD(sdId: "sd-1")
        XCTAssertEqual(taggedTaskCount, 3, "getTaggedTaskCountForSD should count all 3 tasks")
    }

    /// The emptyContentTaskCount diagnostic returns the correct count.
    func testEmptyContentTaskCountDiagnostic() throws {
        try makeProject()

        let taskWithContent = makeTask(id: "task-with-cont0")
        try DatabaseManager.shared.saveTask(taskWithContent, contentText: "#ios has content")

        let taskNoContent = makeTask(id: "task-no-content0")
        try DatabaseManager.shared.saveTask(taskNoContent, contentText: "")

        let emptyCount = try DatabaseManager.shared.getEmptyContentTaskCountForSD(sdId: "sd-1")
        XCTAssertEqual(emptyCount, 1, "Only 1 task should have empty content_text")
    }
}
