import XCTest
@testable import NoteCove

/// GH #52: the task detail header shows a stripe in the task's state colour.
/// These tests cover which colour the stripe resolves to.
final class TaskStateStripeTests: XCTestCase {

    private func makeProject() -> Project {
        var project = Project(
            id: "p1",
            sdId: "sd1",
            name: "Test Project",
            slugPrefix: "TST",
            createdAt: Date(),
            modifiedAt: Date()
        )
        project.states = [
            StateConfig(id: "todo", name: "To Do", color: "#3366ff", isTerminal: false, sortOrder: 0),
            StateConfig(id: "waiting", name: "Waiting", color: "#ff9900", isTerminal: false, sortOrder: 1),
            StateConfig(id: "done", name: "Done", color: "#00cc66", isTerminal: true, sortOrder: 2),
        ]
        return project
    }

    func testStripeUsesColourOfTheTaskState() {
        XCTAssertEqual(TaskDetailView.stateStripeHex(project: makeProject(), stateId: "waiting"), "#ff9900")
    }

    func testStripeFollowsStateChange() {
        let project = makeProject()
        XCTAssertEqual(TaskDetailView.stateStripeHex(project: project, stateId: "todo"), "#3366ff")
        XCTAssertEqual(TaskDetailView.stateStripeHex(project: project, stateId: "waiting"), "#ff9900")
    }

    func testStripeKeepsColourForTerminalState() {
        XCTAssertEqual(TaskDetailView.stateStripeHex(project: makeProject(), stateId: "done"), "#00cc66")
    }

    func testStripeFallsBackToDefaultStateForUnknownState() {
        XCTAssertEqual(TaskDetailView.stateStripeHex(project: makeProject(), stateId: "gone"), "#3366ff")
    }

    func testNoStripeWhenProjectHasNoStates() {
        var project = makeProject()
        project.states = []
        XCTAssertNil(TaskDetailView.stateStripeHex(project: project, stateId: "todo"))
    }

    // MARK: - Live refresh from outside the screen

    func testRemoteStateChangeIsApplied() {
        XCTAssertEqual(
            TaskDetailView.stateToApply(current: "todo", stored: "waiting", lastStored: "todo", isUpdating: false),
            "waiting"
        )
    }

    func testUnchangedStateIsNotReapplied() {
        XCTAssertNil(TaskDetailView.stateToApply(current: "todo", stored: "todo", lastStored: "todo", isUpdating: false))
    }

    func testMissingStoredStateIsIgnored() {
        XCTAssertNil(TaskDetailView.stateToApply(current: "todo", stored: nil, lastStored: "todo", isUpdating: false))
    }

    func testStoredStateIsIgnoredWhileLocalWriteIsInFlight() {
        // The DB still has the old value until the local write lands; applying it would revert the picker.
        XCTAssertNil(TaskDetailView.stateToApply(current: "waiting", stored: "todo", lastStored: "todo", isUpdating: true))
    }

    func testStaleStorageReadAfterLocalWriteDoesNotRevertPicker() {
        // The user picked "waiting" and the write finished (isUpdating false), but the SQL cache still
        // holds the old "todo" we last saw. That is stale, not a remote change.
        XCTAssertNil(
            TaskDetailView.stateToApply(current: "waiting", stored: "todo", lastStored: "todo", isUpdating: false))
    }

    func testRemoteChangeBackToEarlierStateIsApplied() {
        // Storage moved todo -> waiting (seen) and then back to todo: that is a real change.
        XCTAssertEqual(
            TaskDetailView.stateToApply(current: "waiting", stored: "todo", lastStored: "waiting", isUpdating: false),
            "todo")
    }

    // MARK: - GH #55: priority refresh from outside the screen

    func testRemotePriorityChangeIsApplied() {
        guard let result = TaskDetailView.priorityToApply(
            current: .low, stored: .high, lastStored: .low, isUpdating: false) else {
            return XCTFail("expected a value to apply")
        }
        XCTAssertEqual(result, .high)
    }

    func testUnchangedPriorityIsNotReapplied() {
        XCTAssertNil(TaskDetailView.priorityToApply(current: .medium, stored: .medium, lastStored: .medium, isUpdating: false))
    }

    func testPriorityClearedRemotelyIsApplied() {
        // nil is a legitimate stored value (no priority set), distinct from "no change".
        guard let result = TaskDetailView.priorityToApply(
            current: .medium, stored: nil, lastStored: .medium, isUpdating: false) else {
            return XCTFail("expected a value to apply (clearing to nil)")
        }
        XCTAssertNil(result)
    }

    func testPriorityIsIgnoredWhileLocalWriteIsInFlight() {
        XCTAssertNil(TaskDetailView.priorityToApply(current: .high, stored: .medium, lastStored: .medium, isUpdating: true))
    }

    func testStalePriorityReadAfterLocalWriteDoesNotRevertPicker() {
        XCTAssertNil(TaskDetailView.priorityToApply(current: .high, stored: .medium, lastStored: .medium, isUpdating: false))
    }

    func testRemotePriorityChangeBackToEarlierValueIsApplied() {
        guard let result = TaskDetailView.priorityToApply(
            current: .high, stored: .medium, lastStored: .high, isUpdating: false) else {
            return XCTFail("expected a value to apply")
        }
        XCTAssertEqual(result, .medium)
    }

    // MARK: - GH #55: typeIds refresh from outside the screen

    func testRemoteTypeIdsChangeIsApplied() {
        XCTAssertEqual(
            TaskDetailView.typeIdsToApply(current: ["a"], stored: ["b"], lastStored: ["a"], isUpdating: false), ["b"])
    }

    func testUnchangedTypeIdsIsNotReapplied() {
        XCTAssertNil(TaskDetailView.typeIdsToApply(current: ["a"], stored: ["a"], lastStored: ["a"], isUpdating: false))
    }

    func testTypeIdsOrderDifferenceIsNotReapplied() {
        // Same members, different order: storage/CRDT order isn't guaranteed to match the UI's.
        XCTAssertNil(
            TaskDetailView.typeIdsToApply(current: ["a", "b"], stored: ["b", "a"], lastStored: ["a", "b"], isUpdating: false))
    }

    func testTypeIdsIsIgnoredWhileLocalWriteIsInFlight() {
        XCTAssertNil(TaskDetailView.typeIdsToApply(current: ["b"], stored: ["a"], lastStored: ["a"], isUpdating: true))
    }

    func testStaleTypeIdsReadAfterLocalWriteDoesNotRevertPicker() {
        XCTAssertNil(TaskDetailView.typeIdsToApply(current: ["b"], stored: ["a"], lastStored: ["a"], isUpdating: false))
    }

    func testRemoteTypeIdsClearedIsApplied() {
        XCTAssertEqual(TaskDetailView.typeIdsToApply(current: ["a"], stored: [], lastStored: ["a"], isUpdating: false), [])
    }

    // MARK: - GH #55: title refresh from outside the screen

    func testRemoteTitleChangeIsApplied() {
        XCTAssertEqual(
            TaskDetailView.titleToApply(current: "Old", stored: "New", lastStored: "Old", isUpdating: false, isEditing: false),
            "New")
    }

    func testUnchangedTitleIsNotReapplied() {
        XCTAssertNil(
            TaskDetailView.titleToApply(current: "Same", stored: "Same", lastStored: "Same", isUpdating: false, isEditing: false))
    }

    func testMissingStoredTitleIsIgnored() {
        XCTAssertNil(
            TaskDetailView.titleToApply(current: "Old", stored: nil, lastStored: "Old", isUpdating: false, isEditing: false))
    }

    func testTitleIsIgnoredWhileLocalWriteIsInFlight() {
        XCTAssertNil(
            TaskDetailView.titleToApply(current: "New", stored: "Old", lastStored: "Old", isUpdating: true, isEditing: false))
    }

    func testStaleTitleReadAfterLocalWriteDoesNotRevertField() {
        XCTAssertNil(
            TaskDetailView.titleToApply(current: "New", stored: "Old", lastStored: "Old", isUpdating: false, isEditing: false))
    }

    func testRemoteTitleChangeBackToEarlierValueIsApplied() {
        XCTAssertEqual(
            TaskDetailView.titleToApply(current: "B", stored: "A", lastStored: "B", isUpdating: false, isEditing: false),
            "A")
    }

    func testTitleIsIgnoredWhileUserIsEditing() {
        // Mid-edit: even a genuinely new remote value must not clobber what's on screen.
        XCTAssertNil(
            TaskDetailView.titleToApply(
                current: "User is typing", stored: "Remote value", lastStored: "Old", isUpdating: false, isEditing: true))
    }

    func testRemoteTitleClearIsApplied() {
        // A remotely-cleared title is a legitimate change, same as priorityToApply/typeIdsToApply
        // applying their own "cleared" values — it must not be treated as "no change".
        XCTAssertEqual(
            TaskDetailView.titleToApply(current: "Old Title", stored: "", lastStored: "Old Title", isUpdating: false, isEditing: false),
            "")
    }

    // MARK: - Cross-field isUpdating race (code review finding #1)

    /// An in-flight write to one field must not suppress a genuine remote change to a different
    /// field — each field is gated by its own membership in `updatingFields`, not a single shared flag.
    func testInFlightPriorityWriteDoesNotSuppressUnrelatedTitleRefresh() {
        let current = TaskDetailView.TrackedFields(stateId: "todo", priority: .low, typeIds: ["a"], title: "Old")
        let lastStored = current
        let stored = TaskDetailView.StoredFields(stateId: "todo", priority: .high, typeIds: ["a"], title: "New")

        let result = TaskDetailView.fieldsToApply(
            current: current, stored: stored, lastStored: lastStored,
            updatingFields: [.priority], isEditingTitle: false)

        XCTAssertEqual(result.title, "New", "An in-flight priority write must not block the title refresh")
        XCTAssertNil(result.priority, "The field actually in flight must still be suppressed")
        XCTAssertNil(result.stateId)
        XCTAssertNil(result.typeIds)
    }

    func testInFlightTitleWriteSuppressesOnlyTitle() {
        let current = TaskDetailView.TrackedFields(stateId: "todo", priority: .low, typeIds: ["a"], title: "Old")
        let lastStored = current
        let stored = TaskDetailView.StoredFields(stateId: "waiting", priority: .low, typeIds: ["a"], title: "Remote")

        let result = TaskDetailView.fieldsToApply(
            current: current, stored: stored, lastStored: lastStored,
            updatingFields: [.title], isEditingTitle: false)

        XCTAssertNil(result.title, "The field actually in flight must still be suppressed")
        XCTAssertEqual(result.stateId, "waiting", "An in-flight title write must not block the state refresh")
    }
}
