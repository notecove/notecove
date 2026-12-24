import XCTest
@testable import NoteCove

/// Tests for DatabaseManager.resolveTaskSlugPrefix, the Swift-side equivalent of desktop's
/// TaskRepository.getTaskBySlug (packages/desktop/src/main/database/task-repository.ts),
/// used to back the "resolveSlugPrefix" bridge endpoint for ticket autolink (gh#130 Phase 6).
@MainActor
final class TaskSlugPrefixResolutionTests: XCTestCase {
    var testDatabaseURL: URL!

    override func setUpWithError() throws {
        let tempDir = FileManager.default.temporaryDirectory
        testDatabaseURL = tempDir.appendingPathComponent("test-\(UUID().uuidString).sqlite")
        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)
    }

    override func tearDownWithError() throws {
        if let url = testDatabaseURL {
            try? FileManager.default.removeItem(at: url)
        }
    }

    // MARK: - Helpers

    private func createProject(
        id: String,
        sdId: String = "sd-1",
        slugPrefix: String = "TST",
        deleted: Bool = false,
        purged: Bool = false
    ) throws {
        let project = Project(
            id: id,
            sdId: sdId,
            name: "Project \(id)",
            slugPrefix: slugPrefix,
            defaultFolderId: nil,
            deleted: deleted,
            purged: purged,
            createdAt: Date(),
            modifiedAt: Date()
        )
        try DatabaseManager.shared.saveProject(project)
    }

    private func createTask(
        id: String,
        sdId: String = "sd-1",
        title: String,
        projectId: String,
        slugShort: String,
        slugFull: String
    ) throws {
        let task = NCTask(
            id: id,
            sdId: sdId,
            title: title,
            projectId: projectId,
            stateId: "state-todo",
            slugShort: slugShort,
            slugFull: slugFull,
            createdAt: Date(),
            modifiedAt: Date()
        )
        try DatabaseManager.shared.saveTask(task)
    }

    // MARK: - Tests

    func testResolve_unknownProjectSlugPrefix_returnsNotFound() throws {
        let result = try DatabaseManager.shared.resolveTaskSlugPrefix(
            projectSlugPrefix: "NOPE",
            partialId: "abc"
        )
        XCTAssertEqual(result.type, .notFound)
        XCTAssertTrue(result.matches.isEmpty)
    }

    func testResolve_knownProjectNoMatchingTask_returnsNotFound() throws {
        try createProject(id: "proj-1", slugPrefix: "TST")
        try createTask(
            id: "abc123def456ghi789jklmnopq",
            title: "Fix the login bug",
            projectId: "proj-1",
            slugShort: "TST-abc",
            slugFull: "TST-abc:123def456ghi789jklmno"
        )

        let result = try DatabaseManager.shared.resolveTaskSlugPrefix(
            projectSlugPrefix: "TST",
            partialId: "zzz"
        )
        XCTAssertEqual(result.type, .notFound)
        XCTAssertTrue(result.matches.isEmpty)
    }

    func testResolve_exactlyOneMatch_returnsExactWithSlugComponents() throws {
        try createProject(id: "proj-1", slugPrefix: "TST")
        try createTask(
            id: "abc123def456ghi789jklmno",
            title: "Fix the login bug",
            projectId: "proj-1",
            slugShort: "TST-abc",
            slugFull: "TST-abc:123def456ghi789jklmno"
        )

        let result = try DatabaseManager.shared.resolveTaskSlugPrefix(
            projectSlugPrefix: "TST",
            partialId: "abc"
        )

        XCTAssertEqual(result.type, .exact)
        XCTAssertEqual(result.matches.count, 1)
        let match = result.matches[0]
        XCTAssertEqual(match.taskId, "abc123def456ghi789jklmno")
        XCTAssertEqual(match.title, "Fix the login bug")
        XCTAssertEqual(match.slugFull, "TST-abc:123def456ghi789jklmno")
        XCTAssertEqual(match.slugShort, "TST-abc")
        XCTAssertEqual(match.uniquePrefix, "abc")
        XCTAssertEqual(match.rest, "123def456ghi789jklmno")
    }

    func testResolve_projectSlugPrefixLookupIsCaseInsensitive() throws {
        try createProject(id: "proj-1", slugPrefix: "TST")
        try createTask(
            id: "abc123def456ghi789jklmno",
            title: "Fix the login bug",
            projectId: "proj-1",
            slugShort: "TST-abc",
            slugFull: "TST-abc:123def456ghi789jklmno"
        )

        let result = try DatabaseManager.shared.resolveTaskSlugPrefix(
            projectSlugPrefix: "tst",
            partialId: "ABC"
        )

        XCTAssertEqual(result.type, .exact)
        XCTAssertEqual(result.matches.first?.taskId, "abc123def456ghi789jklmno")
    }

    func testResolve_multipleMatchingTasks_returnsAmbiguousWithAllMatches() throws {
        try createProject(id: "proj-1", slugPrefix: "TST")
        try createTask(
            id: "abc111def456ghi789jklmno",
            title: "First task",
            projectId: "proj-1",
            slugShort: "TST-abc111",
            slugFull: "TST-abc111:def456ghi789jklmno"
        )
        try createTask(
            id: "abc222def456ghi789jklmno",
            title: "Second task",
            projectId: "proj-1",
            slugShort: "TST-abc222",
            slugFull: "TST-abc222:def456ghi789jklmno"
        )

        let result = try DatabaseManager.shared.resolveTaskSlugPrefix(
            projectSlugPrefix: "TST",
            partialId: "abc"
        )

        XCTAssertEqual(result.type, .ambiguous)
        XCTAssertEqual(result.matches.count, 2)
        XCTAssertEqual(Set(result.matches.map(\.taskId)), [
            "abc111def456ghi789jklmno",
            "abc222def456ghi789jklmno",
        ])
    }

    func testResolve_deletedProject_returnsNotFound() throws {
        try createProject(id: "proj-1", slugPrefix: "TST", deleted: true)
        try createTask(
            id: "abc123def456ghi789jklmno",
            title: "Fix the login bug",
            projectId: "proj-1",
            slugShort: "TST-abc",
            slugFull: "TST-abc:123def456ghi789jklmno"
        )

        let result = try DatabaseManager.shared.resolveTaskSlugPrefix(
            projectSlugPrefix: "TST",
            partialId: "abc"
        )

        XCTAssertEqual(result.type, .notFound)
    }

    func testResolve_purgedProject_returnsNotFound() throws {
        try createProject(id: "proj-1", slugPrefix: "TST", purged: true)
        try createTask(
            id: "abc123def456ghi789jklmno",
            title: "Fix the login bug",
            projectId: "proj-1",
            slugShort: "TST-abc",
            slugFull: "TST-abc:123def456ghi789jklmno"
        )

        let result = try DatabaseManager.shared.resolveTaskSlugPrefix(
            projectSlugPrefix: "TST",
            partialId: "abc"
        )

        XCTAssertEqual(result.type, .notFound)
    }

    func testResolve_taskIdMatchIsCaseInsensitive() throws {
        try createProject(id: "proj-1", slugPrefix: "TST")
        try createTask(
            id: "abc123def456ghi789jklmno",
            title: "Fix the login bug",
            projectId: "proj-1",
            slugShort: "TST-abc",
            slugFull: "TST-abc:123def456ghi789jklmno"
        )

        let result = try DatabaseManager.shared.resolveTaskSlugPrefix(
            projectSlugPrefix: "TST",
            partialId: "ABC123"
        )

        XCTAssertEqual(result.type, .exact)
        XCTAssertEqual(result.matches.first?.taskId, "abc123def456ghi789jklmno")
    }

    // MARK: - getKnownProjectSlugPrefixes

    func testGetKnownProjectSlugPrefixes_returnsActiveProjectsOnly() throws {
        try createProject(id: "proj-1", slugPrefix: "TST")
        try createProject(id: "proj-2", sdId: "sd-2", slugPrefix: "OTH")
        try createProject(id: "proj-deleted", slugPrefix: "DEL", deleted: true)
        try createProject(id: "proj-purged", slugPrefix: "PUR", purged: true)

        let prefixes = try DatabaseManager.shared.getKnownProjectSlugPrefixes()

        XCTAssertEqual(Set(prefixes), ["TST", "OTH"])
    }

    func testGetKnownProjectSlugPrefixes_noProjects_returnsEmpty() throws {
        let prefixes = try DatabaseManager.shared.getKnownProjectSlugPrefixes()
        XCTAssertTrue(prefixes.isEmpty)
    }
}
