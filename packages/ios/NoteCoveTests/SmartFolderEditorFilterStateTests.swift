import XCTest
@testable import NoteCove

/// Tests for SmartFolderEditorFilterState — the extracted testable filter-state helper
/// used by SmartFolderEditorView.
///
/// These tests verify that the filter state correctly encodes per-project state/type
/// selections (statesByProject / typesByProject) and boolean relationship filters,
/// and can restore them from a SmartFolderFilterConfig.
final class SmartFolderEditorFilterStateTests: XCTestCase {

    // MARK: - buildTaskDict: project selection

    func testBuildTaskDict_encodesStatesForSingleProject() {
        var state = SmartFolderEditorFilterState()
        state.selectedProjectIds = ["proj-1"]
        state.selectedStatesByProject["proj-1"] = ["todo", "doing"]
        let dict = state.buildTaskDict()
        XCTAssertNotNil(dict, "buildTaskDict should return non-nil when projects selected")
        let sbp = dict?["statesByProject"] as? [String: [String]]
        XCTAssertNotNil(sbp)
        XCTAssertEqual(Set(sbp?["proj-1"] ?? []), Set(["todo", "doing"]))
    }

    func testBuildTaskDict_encodesTwoProjectsWithDistinctStates() {
        var state = SmartFolderEditorFilterState()
        state.selectedProjectIds = ["proj-1", "proj-2"]
        state.selectedStatesByProject["proj-1"] = ["todo"]
        state.selectedStatesByProject["proj-2"] = ["done"]
        let dict = state.buildTaskDict()!
        let sbp = dict["statesByProject"] as? [String: [String]]
        XCTAssertNotNil(sbp)
        XCTAssertEqual(sbp?["proj-1"], ["todo"])
        XCTAssertEqual(sbp?["proj-2"], ["done"])
    }

    func testBuildTaskDict_encodesProjectWithNoStateSelection() {
        // A selected project with no states selected → empty array in statesByProject
        var state = SmartFolderEditorFilterState()
        state.selectedProjectIds = ["proj-1"]
        // no selectedStatesByProject entry for proj-1
        let dict = state.buildTaskDict()!
        let sbp = dict["statesByProject"] as? [String: [String]]
        XCTAssertNotNil(sbp)
        XCTAssertEqual(sbp?["proj-1"], [])
    }

    func testBuildTaskDict_omitsStatesWhenNoProjectsSelected() {
        let state = SmartFolderEditorFilterState()
        let dict = state.buildTaskDict()
        if let dict = dict {
            XCTAssertNil(dict["statesByProject"], "statesByProject should not be present when no projects selected")
        }
    }

    func testBuildTaskDict_encodesTypesByProject() {
        var state = SmartFolderEditorFilterState()
        state.selectedProjectIds = ["proj-1"]
        state.selectedTypesByProject["proj-1"] = ["bug"]
        let dict = state.buildTaskDict()!
        let tbp = dict["typesByProject"] as? [String: [String]]
        XCTAssertNotNil(tbp)
        XCTAssertEqual(tbp?["proj-1"], ["bug"])
    }

    func testBuildTaskDict_omitsTypesByProjectWhenNoTypesSelected() {
        var state = SmartFolderEditorFilterState()
        state.selectedProjectIds = ["proj-1"]
        // no type selections
        let dict = state.buildTaskDict()!
        XCTAssertNil(dict["typesByProject"], "typesByProject should not be present when no types selected")
    }

    func testBuildTaskDict_omitsEverythingWhenEmpty() {
        let state = SmartFolderEditorFilterState()
        let dict = state.buildTaskDict()
        XCTAssertNil(dict, "buildTaskDict should return nil when nothing is set")
    }

    // MARK: - buildTaskDict: boolean filters

    func testBuildTaskDict_encodesHasParentTrue() {
        var state = SmartFolderEditorFilterState()
        state.hasParent = true
        let dict = state.buildTaskDict()
        XCTAssertEqual(dict?["hasParent"] as? Bool, true)
    }

    func testBuildTaskDict_encodesHasParentFalse() {
        var state = SmartFolderEditorFilterState()
        state.hasParent = false
        let dict = state.buildTaskDict()
        XCTAssertEqual(dict?["hasParent"] as? Bool, false)
    }

    func testBuildTaskDict_omitsHasParentWhenNil() {
        let state = SmartFolderEditorFilterState()
        let dict = state.buildTaskDict()
        if let dict = dict {
            XCTAssertNil(dict["hasParent"], "hasParent should not be present when nil")
        }
    }

    func testBuildTaskDict_encodesHasChildren() {
        var state = SmartFolderEditorFilterState()
        state.hasChildren = true
        let dict = state.buildTaskDict()
        XCTAssertEqual(dict?["hasChildren"] as? Bool, true)
    }

    func testBuildTaskDict_encodesHasBlockers() {
        var state = SmartFolderEditorFilterState()
        state.hasBlockers = false
        let dict = state.buildTaskDict()
        XCTAssertEqual(dict?["hasBlockers"] as? Bool, false)
    }

    func testBuildTaskDict_encodesHasUncompletedBlockers() {
        var state = SmartFolderEditorFilterState()
        state.hasUncompletedBlockers = true
        let dict = state.buildTaskDict()
        XCTAssertEqual(dict?["hasUncompletedBlockers"] as? Bool, true)
    }

    // MARK: - load(from:): new statesByProject format

    func testLoad_restoresProjectsFromStatesByProject() {
        let taskFilter = TaskFilterConfig(
            projectIds: nil,
            stateIds: nil,
            statesByProject: ["proj-1": ["todo"], "proj-2": ["done"]],
            isTerminal: nil,
            typeIds: nil,
            typesByProject: nil,
            minPriority: nil,
            maxPriority: nil,
            hasParent: nil,
            hasChildren: nil,
            hasBlockers: nil,
            hasUncompletedBlockers: nil,
            colors: nil
        )
        var state = SmartFolderEditorFilterState()
        state.load(from: taskFilter)
        XCTAssertEqual(state.selectedProjectIds, Set(["proj-1", "proj-2"]))
        XCTAssertEqual(state.selectedStatesByProject["proj-1"], Set(["todo"]))
        XCTAssertEqual(state.selectedStatesByProject["proj-2"], Set(["done"]))
    }

    func testLoad_restoresTypesByProject() {
        let taskFilter = TaskFilterConfig(
            projectIds: nil,
            stateIds: nil,
            statesByProject: ["proj-1": []],
            isTerminal: nil,
            typeIds: nil,
            typesByProject: ["proj-1": ["bug", "feature"]],
            minPriority: nil,
            maxPriority: nil,
            hasParent: nil,
            hasChildren: nil,
            hasBlockers: nil,
            hasUncompletedBlockers: nil,
            colors: nil
        )
        var state = SmartFolderEditorFilterState()
        state.load(from: taskFilter)
        XCTAssertEqual(state.selectedTypesByProject["proj-1"], Set(["bug", "feature"]))
    }

    // MARK: - load(from:): legacy flat format (backwards compat)

    func testLoad_legacyFlatFormat_restoresProjectAndStates() {
        let taskFilter = TaskFilterConfig(
            projectIds: ["proj-1"],
            stateIds: ["todo", "doing"],
            statesByProject: nil,
            isTerminal: nil,
            typeIds: nil,
            typesByProject: nil,
            minPriority: nil,
            maxPriority: nil,
            hasParent: nil,
            hasChildren: nil,
            hasBlockers: nil,
            hasUncompletedBlockers: nil,
            colors: nil
        )
        var state = SmartFolderEditorFilterState()
        state.load(from: taskFilter)
        XCTAssertEqual(state.selectedProjectIds, Set(["proj-1"]))
        // Legacy stateIds applied to all selected projects
        XCTAssertEqual(state.selectedStatesByProject["proj-1"], Set(["todo", "doing"]))
    }

    func testLoad_legacyFlatFormat_restoresTypes() {
        let taskFilter = TaskFilterConfig(
            projectIds: ["proj-1"],
            stateIds: nil,
            statesByProject: nil,
            isTerminal: nil,
            typeIds: ["bug"],
            typesByProject: nil,
            minPriority: nil,
            maxPriority: nil,
            hasParent: nil,
            hasChildren: nil,
            hasBlockers: nil,
            hasUncompletedBlockers: nil,
            colors: nil
        )
        var state = SmartFolderEditorFilterState()
        state.load(from: taskFilter)
        XCTAssertEqual(state.selectedTypesByProject["proj-1"], Set(["bug"]))
    }

    // MARK: - load(from:): boolean filters

    func testLoad_restoresHasParent() {
        let taskFilter = TaskFilterConfig(
            projectIds: nil,
            stateIds: nil,
            statesByProject: nil,
            isTerminal: nil,
            typeIds: nil,
            typesByProject: nil,
            minPriority: nil,
            maxPriority: nil,
            hasParent: true,
            hasChildren: nil,
            hasBlockers: nil,
            hasUncompletedBlockers: nil,
            colors: nil
        )
        var state = SmartFolderEditorFilterState()
        state.load(from: taskFilter)
        XCTAssertEqual(state.hasParent, true)
    }

    func testLoad_restoresHasChildren() {
        let taskFilter = TaskFilterConfig(
            projectIds: nil,
            stateIds: nil,
            statesByProject: nil,
            isTerminal: nil,
            typeIds: nil,
            typesByProject: nil,
            minPriority: nil,
            maxPriority: nil,
            hasParent: nil,
            hasChildren: false,
            hasBlockers: nil,
            hasUncompletedBlockers: nil,
            colors: nil
        )
        var state = SmartFolderEditorFilterState()
        state.load(from: taskFilter)
        XCTAssertEqual(state.hasChildren, false)
    }

    func testLoad_restoresHasBlockers() {
        let taskFilter = TaskFilterConfig(
            projectIds: nil,
            stateIds: nil,
            statesByProject: nil,
            isTerminal: nil,
            typeIds: nil,
            typesByProject: nil,
            minPriority: nil,
            maxPriority: nil,
            hasParent: nil,
            hasChildren: nil,
            hasBlockers: true,
            hasUncompletedBlockers: nil,
            colors: nil
        )
        var state = SmartFolderEditorFilterState()
        state.load(from: taskFilter)
        XCTAssertEqual(state.hasBlockers, true)
    }

    func testLoad_restoresHasUncompletedBlockers() {
        let taskFilter = TaskFilterConfig(
            projectIds: nil,
            stateIds: nil,
            statesByProject: nil,
            isTerminal: nil,
            typeIds: nil,
            typesByProject: nil,
            minPriority: nil,
            maxPriority: nil,
            hasParent: nil,
            hasChildren: nil,
            hasBlockers: nil,
            hasUncompletedBlockers: true,
            colors: nil
        )
        var state = SmartFolderEditorFilterState()
        state.load(from: taskFilter)
        XCTAssertEqual(state.hasUncompletedBlockers, true)
    }

    // MARK: - Round-trip: build → decode → load

    func testRoundTrip_perProjectStatesAndBooleans() throws {
        var state = SmartFolderEditorFilterState()
        state.selectedProjectIds = ["proj-1", "proj-2"]
        state.selectedStatesByProject["proj-1"] = ["todo"]
        state.selectedStatesByProject["proj-2"] = ["done"]
        state.selectedTypesByProject["proj-1"] = ["bug"]
        state.hasParent = true
        state.hasBlockers = false
        state.hasUncompletedBlockers = true

        guard let taskDict = state.buildTaskDict(),
              let jsonData = try? JSONSerialization.data(withJSONObject: taskDict),
              let decoded = try? JSONDecoder().decode(TaskFilterConfig.self, from: jsonData) else {
            XCTFail("Failed to encode/decode task filter")
            return
        }

        XCTAssertEqual(decoded.statesByProject?["proj-1"], ["todo"])
        XCTAssertEqual(decoded.statesByProject?["proj-2"], ["done"])
        XCTAssertEqual(decoded.typesByProject?["proj-1"], ["bug"])
        XCTAssertEqual(decoded.hasParent, true)
        XCTAssertEqual(decoded.hasBlockers, false)
        XCTAssertEqual(decoded.hasUncompletedBlockers, true)
    }

    func testRoundTrip_sharedStateIds_independentPerProject() throws {
        // Both projects use the same state ID 'todo' (as default states do) but select independently
        var state = SmartFolderEditorFilterState()
        state.selectedProjectIds = ["proj-a", "proj-b"]
        state.selectedStatesByProject["proj-a"] = ["todo"]   // selected for A
        state.selectedStatesByProject["proj-b"] = []         // NOT selected for B

        guard let taskDict = state.buildTaskDict(),
              let jsonData = try? JSONSerialization.data(withJSONObject: taskDict),
              let decoded = try? JSONDecoder().decode(TaskFilterConfig.self, from: jsonData) else {
            XCTFail("Failed to encode/decode task filter")
            return
        }

        // proj-a has todo selected; proj-b has empty (all states)
        XCTAssertEqual(decoded.statesByProject?["proj-a"], ["todo"])
        XCTAssertEqual(decoded.statesByProject?["proj-b"], [])
        // The shared 'todo' ID does NOT appear selected for proj-b
        XCTAssertNotEqual(decoded.statesByProject?["proj-b"], ["todo"])
    }
}
