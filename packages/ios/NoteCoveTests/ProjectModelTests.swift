import XCTest
@testable import NoteCove

final class ProjectModelTests: XCTestCase {

    // MARK: - Helpers

    private func makeProject(states: [StateConfig] = []) -> Project {
        Project(
            id: "proj-1",
            sdId: "sd-1",
            name: "Test Project",
            slugPrefix: "TEST",
            createdAt: Date(),
            modifiedAt: Date(),
            states: states
        )
    }

    private func makeState(id: String, name: String, isTerminal: Bool = false, sortOrder: Int = 0) -> StateConfig {
        StateConfig(id: id, name: name, color: "#000000", isTerminal: isTerminal, sortOrder: sortOrder)
    }

    // MARK: - resolveState tests

    func testResolveState_knownStateId_returnsExactMatch() {
        let todo = makeState(id: "s1", name: "Todo", sortOrder: 0)
        let done = makeState(id: "s2", name: "Done", isTerminal: true, sortOrder: 1)
        let project = makeProject(states: [todo, done])

        let resolved = project.resolveState(stateId: "s2")

        XCTAssertEqual(resolved?.id, "s2")
        XCTAssertEqual(resolved?.name, "Done")
    }

    func testResolveState_unknownStateId_returnsFirstNonterminalState() {
        let todo = makeState(id: "s1", name: "Todo", sortOrder: 0)
        let doing = makeState(id: "s2", name: "Doing", sortOrder: 1)
        let done = makeState(id: "s3", name: "Done", isTerminal: true, sortOrder: 2)
        let project = makeProject(states: [todo, doing, done])

        let resolved = project.resolveState(stateId: "nonexistent")

        XCTAssertEqual(resolved?.id, "s1", "Should fall back to first nonterminal state")
    }

    func testResolveState_unknownStateId_allTerminal_returnsFirstState() {
        let done = makeState(id: "s1", name: "Done", isTerminal: true, sortOrder: 0)
        let archived = makeState(id: "s2", name: "Archived", isTerminal: true, sortOrder: 1)
        let project = makeProject(states: [done, archived])

        let resolved = project.resolveState(stateId: "nonexistent")

        XCTAssertEqual(resolved?.id, "s1", "Should fall back to first state when all are terminal")
    }

    func testResolveState_emptyStates_returnsNil() {
        let project = makeProject(states: [])

        let resolved = project.resolveState(stateId: "anything")

        XCTAssertNil(resolved)
    }
}
