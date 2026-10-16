import XCTest
@testable import NoteCove

/// Both the long-press "Move to" menu and the VoiceOver custom actions (WCAG 2.5.7 single-pointer
/// alternative to dragging a card) are built from `KanbanMoveTargets`.
final class KanbanMoveTargetsTests: XCTestCase {
    private let states = [
        StateConfig(id: "done", name: "Done", color: "#0f0", isTerminal: true, sortOrder: 2),
        StateConfig(id: "todo", name: "To Do", color: "#000", isTerminal: false, sortOrder: 0),
        StateConfig(id: "doing", name: "Doing", color: "#00f", isTerminal: false, sortOrder: 1),
    ]

    func testExcludesCurrentStateAndSortsByOrder() {
        let targets = KanbanMoveTargets.targets(from: states, excluding: "doing")
        XCTAssertEqual(targets.map(\.id), ["todo", "done"])
    }

    func testActionNameNamesTheDestination() {
        XCTAssertEqual(KanbanMoveTargets.actionName(for: states[0]), "Move to Done")
    }

    func testSingleStateHasNoTargets() {
        XCTAssertTrue(KanbanMoveTargets.targets(from: [states[1]], excluding: "todo").isEmpty)
    }
}
