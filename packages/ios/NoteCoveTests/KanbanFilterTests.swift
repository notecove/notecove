import XCTest
@testable import NoteCove

final class KanbanFilterTests: XCTestCase {

    // MARK: - Test Helpers

    private func makeTask(
        stateId: String = "todo",
        typeId: String? = nil,
        priority: TaskPriority? = .medium,
        blockerCount: Int = 0,
        totalBlockerCount: Int = 0,
        id: String = UUID().uuidString,
        parentTaskId: String? = nil,
        childCount: Int = 0,
        createdAtMs: Int64? = nil,
        modifiedAtMs: Int64? = nil
    ) -> NCTask {
        NCTask(
            id: id,
            sdId: "sd-1",
            title: "Test Task",
            folderId: nil,
            projectId: "proj-1",
            stateId: stateId,
            typeId: typeId,
            priority: priority,
            parentTaskId: parentTaskId,
            slugShort: "TST-1",
            slugFull: "task/TST/1",
            childCount: childCount,
            blockerCount: blockerCount,
            totalBlockerCount: totalBlockerCount,
            discoveredFromCount: 0,
            createdAt: createdAtMs.map { Date(timeIntervalSince1970: TimeInterval($0) / 1000) } ?? Date(),
            modifiedAt: modifiedAtMs.map { Date(timeIntervalSince1970: TimeInterval($0) / 1000) } ?? Date(),
            deleted: false
        )
    }

    // MARK: - matchesFilter Tests

    func testEmptyFilterMatchesAllTasks() {
        let filter = KanbanColumnFilter()
        let task = makeTask()

        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(task: task, filter: filter, isTerminal: false))
    }

    func testNilFilterMatchesAllTasks() {
        let task = makeTask()

        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(task: task, filter: nil, isTerminal: false))
    }

    func testStateIdFilterMatches() {
        let filter = KanbanColumnFilter(stateIds: ["todo", "in-progress"])
        let task = makeTask(stateId: "todo")

        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(task: task, filter: filter, isTerminal: false))
    }

    func testStateIdFilterDoesNotMatch() {
        let filter = KanbanColumnFilter(stateIds: ["done"])
        let task = makeTask(stateId: "todo")

        XCTAssertFalse(KanbanFilterMatcher.matchesFilter(task: task, filter: filter, isTerminal: false))
    }

    func testTypeIdFilterMatches() {
        let filter = KanbanColumnFilter(typeIds: ["bug", "feature"])
        let task = makeTask(typeId: "bug")

        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(task: task, filter: filter, isTerminal: false))
    }

    func testTypeIdFilterDoesNotMatchNilTypeWithoutSentinel() {
        let filter = KanbanColumnFilter(typeIds: ["bug"])
        let task = makeTask(typeId: nil)

        XCTAssertFalse(KanbanFilterMatcher.matchesFilter(task: task, filter: filter, isTerminal: false))
    }

    func testNoTypeSentinelMatchesNilType() {
        let filter = KanbanColumnFilter(typeIds: [kanbanNoTypeSentinel])
        let task = makeTask(typeId: nil)

        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(task: task, filter: filter, isTerminal: false))
    }

    func testNoTypeSentinelMixedWithRealTypes() {
        let filter = KanbanColumnFilter(typeIds: ["bug", kanbanNoTypeSentinel])
        let untypedTask = makeTask(typeId: nil)
        let bugTask = makeTask(typeId: "bug")

        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(task: untypedTask, filter: filter, isTerminal: false))
        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(task: bugTask, filter: filter, isTerminal: false))
    }

    func testNoTypeSentinelDoesNotMatchTypedTask() {
        let filter = KanbanColumnFilter(typeIds: [kanbanNoTypeSentinel])
        let task = makeTask(typeId: "bug")

        XCTAssertFalse(KanbanFilterMatcher.matchesFilter(task: task, filter: filter, isTerminal: false))
    }

    func testPriorityFilterMatches() {
        let filter = KanbanColumnFilter(priorities: [.highest, .high])
        let task = makeTask(priority: .highest)

        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(task: task, filter: filter, isTerminal: false))
    }

    func testPriorityFilterDoesNotMatch() {
        let filter = KanbanColumnFilter(priorities: [.highest, .high])
        let task = makeTask(priority: .low)

        XCTAssertFalse(KanbanFilterMatcher.matchesFilter(task: task, filter: filter, isTerminal: false))
    }

    func testBlockerFilterHasUncompletedMatchesTask() {
        let filter = KanbanColumnFilter(blockerFilter: ["has-uncompleted"])
        let taskWithBlockers = makeTask(blockerCount: 2, totalBlockerCount: 2)
        let taskWithoutBlockers = makeTask(blockerCount: 0, totalBlockerCount: 0)

        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(task: taskWithBlockers, filter: filter, isTerminal: false))
        XCTAssertFalse(KanbanFilterMatcher.matchesFilter(task: taskWithoutBlockers, filter: filter, isTerminal: false))
    }

    func testBlockerFilterNoneOrAllCompletedMatchesReadyTasks() {
        let filter = KanbanColumnFilter(blockerFilter: ["none", "all-completed"])
        let taskWithBlockers = makeTask(blockerCount: 2, totalBlockerCount: 2)
        let taskWithoutBlockers = makeTask(blockerCount: 0, totalBlockerCount: 0)

        XCTAssertFalse(KanbanFilterMatcher.matchesFilter(task: taskWithBlockers, filter: filter, isTerminal: false))
        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(task: taskWithoutBlockers, filter: filter, isTerminal: false))
    }

    func testIsTerminalFilter() {
        let filter = KanbanColumnFilter(isTerminal: true)
        let task = makeTask()

        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(task: task, filter: filter, isTerminal: true))
        XCTAssertFalse(KanbanFilterMatcher.matchesFilter(task: task, filter: filter, isTerminal: false))
    }

    // MARK: - AND Between Criteria Tests

    func testANDLogicBetweenCriteria() {
        // Filter requires both stateId=todo AND typeId=bug
        let filter = KanbanColumnFilter(stateIds: ["todo"], typeIds: ["bug"])

        let matchingTask = makeTask(stateId: "todo", typeId: "bug")
        let wrongState = makeTask(stateId: "done", typeId: "bug")
        let wrongType = makeTask(stateId: "todo", typeId: "feature")

        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(task: matchingTask, filter: filter, isTerminal: false))
        XCTAssertFalse(KanbanFilterMatcher.matchesFilter(task: wrongState, filter: filter, isTerminal: false))
        XCTAssertFalse(KanbanFilterMatcher.matchesFilter(task: wrongType, filter: filter, isTerminal: false))
    }

    // MARK: - countMatchingCriteria Tests

    func testCountMatchingCriteriaEmptyFilter() {
        let filter = KanbanColumnFilter()
        let task = makeTask()

        let score = KanbanFilterMatcher.countMatchingCriteria(task: task, filter: filter, isTerminal: false)
        XCTAssertEqual(score, 0, "Empty filter should return 0")
    }

    func testCountMatchingCriteriaNilFilter() {
        let task = makeTask()

        let score = KanbanFilterMatcher.countMatchingCriteria(task: task, filter: nil, isTerminal: false)
        XCTAssertEqual(score, 0, "Nil filter should return 0")
    }

    func testCountMatchingCriteriaNoMatch() {
        let filter = KanbanColumnFilter(stateIds: ["done"])
        let task = makeTask(stateId: "todo")

        let score = KanbanFilterMatcher.countMatchingCriteria(task: task, filter: filter, isTerminal: false)
        XCTAssertEqual(score, -1, "Non-matching filter should return -1")
    }

    func testCountMatchingCriteriaSingleCriterion() {
        let filter = KanbanColumnFilter(stateIds: ["todo"])
        let task = makeTask(stateId: "todo")

        let score = KanbanFilterMatcher.countMatchingCriteria(task: task, filter: filter, isTerminal: false)
        XCTAssertEqual(score, 1, "Single matching criterion should return 1")
    }

    func testCountMatchingCriteriaMultipleCriteria() {
        let filter = KanbanColumnFilter(stateIds: ["todo"], typeIds: ["bug"], priorities: [.highest])
        let task = makeTask(stateId: "todo", typeId: "bug", priority: .highest)

        let score = KanbanFilterMatcher.countMatchingCriteria(task: task, filter: filter, isTerminal: false)
        XCTAssertEqual(score, 3, "Three matching criteria should return 3")
    }

    func testCountMatchingCriteriaAllFive() {
        let filter = KanbanColumnFilter(
            stateIds: ["todo"],
            typeIds: ["bug"],
            priorities: [.highest],
            blockerFilter: ["has-uncompleted"],
            isTerminal: false
        )
        let task = makeTask(stateId: "todo", typeId: "bug", priority: .highest, blockerCount: 1, totalBlockerCount: 1)

        let score = KanbanFilterMatcher.countMatchingCriteria(task: task, filter: filter, isTerminal: false)
        XCTAssertEqual(score, 5, "All five criteria matching should return 5")
    }

    // MARK: - parseFilter Tests

    func testParseFilterFromJSON() {
        let json = """
        {"stateIds":["todo","in-progress"],"priorities":[1,2],"blockerFilter":["has-uncompleted"]}
        """

        let filter = KanbanFilterMatcher.parseFilter(json: json)
        XCTAssertNotNil(filter)
        XCTAssertEqual(filter?.stateIds, ["todo", "in-progress"])
        XCTAssertEqual(filter?.priorities, [.highest, .high])
        XCTAssertEqual(filter?.blockerFilter, ["has-uncompleted"])
        XCTAssertNil(filter?.typeIds)
        XCTAssertNil(filter?.isTerminal)
    }

    func testParseFilterEmptyJSON() {
        let filter = KanbanFilterMatcher.parseFilter(json: "{}")
        XCTAssertNotNil(filter)
        XCTAssertNil(filter?.stateIds)
    }

    func testParseFilterInvalidJSON() {
        let filter = KanbanFilterMatcher.parseFilter(json: "not json")
        XCTAssertNil(filter)
    }

    // MARK: - bestMatchingColumn Tests

    func testBestMatchingColumnSelectsMostSpecific() {
        let columns: [KanbanColumnConfig] = [
            KanbanColumnConfig(id: "col-1", name: "All Todo", stateId: nil, filter: """
            {"stateIds":["todo"]}
            """, color: nil, sortOrder: 0),
            KanbanColumnConfig(id: "col-2", name: "Todo Bugs", stateId: nil, filter: """
            {"stateIds":["todo"],"typeIds":["bug"]}
            """, color: nil, sortOrder: 1),
            KanbanColumnConfig(id: "col-3", name: "Done", stateId: nil, filter: """
            {"stateIds":["done"]}
            """, color: nil, sortOrder: 2),
        ]

        let states: [StateConfig] = [
            StateConfig(id: "todo", name: "To Do", color: "#000", isTerminal: false, sortOrder: 0),
            StateConfig(id: "done", name: "Done", color: "#000", isTerminal: true, sortOrder: 1),
        ]

        // A "todo" bug should go to "Todo Bugs" (more specific) not "All Todo"
        let todoBug = makeTask(stateId: "todo", typeId: "bug")
        let bestCol = KanbanFilterMatcher.bestMatchingColumn(task: todoBug, columns: columns, states: states)
        XCTAssertEqual(bestCol?.id, "col-2", "Bug in todo should match the more specific 'Todo Bugs' column")

        // A "todo" feature should go to "All Todo"
        let todoFeature = makeTask(stateId: "todo", typeId: "feature")
        let bestCol2 = KanbanFilterMatcher.bestMatchingColumn(task: todoFeature, columns: columns, states: states)
        XCTAssertEqual(bestCol2?.id, "col-1", "Feature in todo should match the general 'All Todo' column")

        // A "done" task should go to "Done"
        let doneTask = makeTask(stateId: "done")
        let bestCol3 = KanbanFilterMatcher.bestMatchingColumn(task: doneTask, columns: columns, states: states)
        XCTAssertEqual(bestCol3?.id, "col-3", "Done task should match the 'Done' column")
    }

    // MARK: - blockerFilter Tests (new enum array approach)

    func testBlockerFilterNoneMatchesTaskWithNoBlockers() {
        let filter = KanbanColumnFilter(blockerFilter: ["none"])
        let noBlockers = makeTask(blockerCount: 0, totalBlockerCount: 0)
        let allCompleted = makeTask(blockerCount: 0, totalBlockerCount: 2)
        let hasUncompleted = makeTask(blockerCount: 1, totalBlockerCount: 1)

        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(task: noBlockers, filter: filter, isTerminal: false))
        XCTAssertFalse(KanbanFilterMatcher.matchesFilter(task: allCompleted, filter: filter, isTerminal: false))
        XCTAssertFalse(KanbanFilterMatcher.matchesFilter(task: hasUncompleted, filter: filter, isTerminal: false))
    }

    func testBlockerFilterAllCompletedMatchesTaskWithAllBlockersDone() {
        let filter = KanbanColumnFilter(blockerFilter: ["all-completed"])
        let noBlockers = makeTask(blockerCount: 0, totalBlockerCount: 0)
        let allCompleted = makeTask(blockerCount: 0, totalBlockerCount: 2)
        let hasUncompleted = makeTask(blockerCount: 1, totalBlockerCount: 1)

        XCTAssertFalse(KanbanFilterMatcher.matchesFilter(task: noBlockers, filter: filter, isTerminal: false))
        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(task: allCompleted, filter: filter, isTerminal: false))
        XCTAssertFalse(KanbanFilterMatcher.matchesFilter(task: hasUncompleted, filter: filter, isTerminal: false))
    }

    func testBlockerFilterHasUncompletedMatchesTaskWithUncompletedBlockers() {
        let filter = KanbanColumnFilter(blockerFilter: ["has-uncompleted"])
        let noBlockers = makeTask(blockerCount: 0, totalBlockerCount: 0)
        let allCompleted = makeTask(blockerCount: 0, totalBlockerCount: 2)
        let hasUncompleted = makeTask(blockerCount: 1, totalBlockerCount: 1)

        XCTAssertFalse(KanbanFilterMatcher.matchesFilter(task: noBlockers, filter: filter, isTerminal: false))
        XCTAssertFalse(KanbanFilterMatcher.matchesFilter(task: allCompleted, filter: filter, isTerminal: false))
        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(task: hasUncompleted, filter: filter, isTerminal: false))
    }

    func testBlockerFilterORLogicNoneAndAllCompleted() {
        // The user's primary use case: "ready to work on" column
        let filter = KanbanColumnFilter(blockerFilter: ["none", "all-completed"])
        let noBlockers = makeTask(blockerCount: 0, totalBlockerCount: 0)
        let allCompleted = makeTask(blockerCount: 0, totalBlockerCount: 2)
        let hasUncompleted = makeTask(blockerCount: 1, totalBlockerCount: 1)

        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(task: noBlockers, filter: filter, isTerminal: false))
        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(task: allCompleted, filter: filter, isTerminal: false))
        XCTAssertFalse(KanbanFilterMatcher.matchesFilter(task: hasUncompleted, filter: filter, isTerminal: false))
    }

    func testBlockerFilterEmptyArrayMatchesAll() {
        let filter = KanbanColumnFilter(blockerFilter: [])
        let noBlockers = makeTask(blockerCount: 0, totalBlockerCount: 0)
        let hasUncompleted = makeTask(blockerCount: 1, totalBlockerCount: 1)

        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(task: noBlockers, filter: filter, isTerminal: false))
        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(task: hasUncompleted, filter: filter, isTerminal: false))
    }

    func testBlockerFilterCountsAsOneCriterion() {
        let filter = KanbanColumnFilter(blockerFilter: ["none"])
        let task = makeTask(blockerCount: 0, totalBlockerCount: 0)

        let score = KanbanFilterMatcher.countMatchingCriteria(task: task, filter: filter, isTerminal: false)
        XCTAssertEqual(score, 1)
    }

    // MARK: - Backward Compatibility Migration Tests

    func testParseFilterMigratesHasBlockersTrueToHasUncompleted() {
        let json = """
        {"hasBlockers":true}
        """
        let filter = KanbanFilterMatcher.parseFilter(json: json)
        XCTAssertNotNil(filter)
        XCTAssertEqual(filter?.blockerFilter, ["has-uncompleted"])
    }

    func testParseFilterMigratesHasBlockersFalseToNoneAndAllCompleted() {
        let json = """
        {"hasBlockers":false}
        """
        let filter = KanbanFilterMatcher.parseFilter(json: json)
        XCTAssertNotNil(filter)
        XCTAssertEqual(filter?.blockerFilter, ["none", "all-completed"])
    }

    func testParseFilterMigratesHasBlockersAlongsideOtherCriteria() {
        let json = """
        {"stateIds":["todo"],"hasBlockers":true}
        """
        let filter = KanbanFilterMatcher.parseFilter(json: json)
        XCTAssertNotNil(filter)
        XCTAssertEqual(filter?.stateIds, ["todo"])
        XCTAssertEqual(filter?.blockerFilter, ["has-uncompleted"])
    }

    func testParseFilterPreservesModernBlockerFilter() {
        let json = """
        {"blockerFilter":["none","all-completed"]}
        """
        let filter = KanbanFilterMatcher.parseFilter(json: json)
        XCTAssertNotNil(filter)
        XCTAssertEqual(filter?.blockerFilter, ["none", "all-completed"])
    }

    func testBestMatchingColumnReturnsNilWhenNoMatch() {
        let columns: [KanbanColumnConfig] = [
            KanbanColumnConfig(id: "col-1", name: "Done", stateId: nil, filter: """
            {"stateIds":["done"]}
            """, color: nil, sortOrder: 0),
        ]

        let states: [StateConfig] = [
            StateConfig(id: "todo", name: "To Do", color: "#000", isTerminal: false, sortOrder: 0),
            StateConfig(id: "done", name: "Done", color: "#000", isTerminal: true, sortOrder: 1),
        ]

        let todoTask = makeTask(stateId: "todo")
        let bestCol = KanbanFilterMatcher.bestMatchingColumn(task: todoTask, columns: columns, states: states)
        XCTAssertNil(bestCol, "Task that doesn't match any filter should return nil")
    }

    // MARK: - Subtree and date criteria (GH #47)

    func testParseFilterReadsSubtreeAndDates() {
        let json = #"{"subtreeTaskId":"root","createdAfter":1000,"createdBefore":2000,"modifiedAfter":3000,"modifiedBefore":4000}"#
        let filter = KanbanFilterMatcher.parseFilter(json: json)
        XCTAssertEqual(filter?.subtreeTaskId, "root")
        XCTAssertEqual(filter?.createdAfter, 1000)
        XCTAssertEqual(filter?.createdBefore, 2000)
        XCTAssertEqual(filter?.modifiedAfter, 3000)
        XCTAssertEqual(filter?.modifiedBefore, 4000)
    }

    func testSubtreeMatchesRootItself() {
        let filter = KanbanColumnFilter(subtreeTaskId: "root")
        let task = makeTask(id: "root")
        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(task: task, filter: filter, isTerminal: false))
    }

    func testSubtreeMatchesDescendantViaAncestorIds() {
        let filter = KanbanColumnFilter(subtreeTaskId: "root")
        let task = makeTask(id: "leaf", parentTaskId: "mid")
        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(
            task: task, filter: filter, isTerminal: false, ancestorIds: ["mid", "root"]))
    }

    func testSubtreeRejectsUnrelatedTask() {
        let filter = KanbanColumnFilter(subtreeTaskId: "root")
        let task = makeTask(id: "other")
        XCTAssertFalse(KanbanFilterMatcher.matchesFilter(
            task: task, filter: filter, isTerminal: false, ancestorIds: ["x"]))
    }

    func testCreatedAfterIsInclusiveAndCreatedBeforeIsExclusive() {
        let filter = KanbanColumnFilter(createdAfter: 1000, createdBefore: 2000)
        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(
            task: makeTask(createdAtMs: 1000), filter: filter, isTerminal: false))
        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(
            task: makeTask(createdAtMs: 1999), filter: filter, isTerminal: false))
        XCTAssertFalse(KanbanFilterMatcher.matchesFilter(
            task: makeTask(createdAtMs: 999), filter: filter, isTerminal: false))
        XCTAssertFalse(KanbanFilterMatcher.matchesFilter(
            task: makeTask(createdAtMs: 2000), filter: filter, isTerminal: false))
    }

    func testModifiedRange() {
        let filter = KanbanColumnFilter(modifiedAfter: 1000, modifiedBefore: 2000)
        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(
            task: makeTask(modifiedAtMs: 1500), filter: filter, isTerminal: false))
        XCTAssertFalse(KanbanFilterMatcher.matchesFilter(
            task: makeTask(modifiedAtMs: 2500), filter: filter, isTerminal: false))
    }

    func testCountMatchingCriteriaCountsSubtreeAndEachDateBound() {
        let filter = KanbanColumnFilter(subtreeTaskId: "root", createdAfter: 0, modifiedBefore: Int64.max)
        let count = KanbanFilterMatcher.countMatchingCriteria(
            task: makeTask(id: "root", createdAtMs: 10, modifiedAtMs: 10), filter: filter, isTerminal: false)
        XCTAssertEqual(count, 3)
    }

    func testEmptySubtreeStringIsNoCriterion() {
        let filter = KanbanColumnFilter(subtreeTaskId: "")
        XCTAssertEqual(
            KanbanFilterMatcher.countMatchingCriteria(task: makeTask(), filter: filter, isTerminal: false), 0)
    }

    func testBestMatchingColumnUsesAncestors() {
        let columns = [
            KanbanColumnConfig(id: "c1", name: "All", stateId: nil, filter: nil, color: nil, sortOrder: 0),
            KanbanColumnConfig(id: "c2", name: "Epic", stateId: nil, filter: #"{"subtreeTaskId":"root"}"#, color: nil, sortOrder: 1),
        ]
        let task = makeTask(id: "leaf", parentTaskId: "root")
        let best = KanbanFilterMatcher.bestMatchingColumn(
            task: task, columns: columns, states: [], ancestorIds: ["root"])
        XCTAssertEqual(best?.id, "c2")
    }

    func testAncestorIdsWalksParentChainAndStopsOnCycles() {
        let parents = ["c": "b", "b": "a"]
        XCTAssertEqual(NCTask.ancestorIds(of: "c", parentById: parents), ["b", "a"])
        XCTAssertEqual(NCTask.ancestorIds(of: "a", parentById: parents), [])
        let cyclic = ["x": "y", "y": "x"]
        XCTAssertEqual(Set(NCTask.ancestorIds(of: "x", parentById: cyclic)), ["y"])
    }

    // MARK: - Tags and depths (GH #50)

    func testTagIdsANDLogic() {
        let filter = KanbanColumnFilter(tagIds: ["urgent", "ios"])
        let task = makeTask()

        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(
            task: task, filter: filter, isTerminal: false, hashtags: ["urgent", "ios", "other"]))
        XCTAssertFalse(KanbanFilterMatcher.matchesFilter(
            task: task, filter: filter, isTerminal: false, hashtags: ["urgent"]))
        XCTAssertFalse(KanbanFilterMatcher.matchesFilter(
            task: task, filter: filter, isTerminal: false, hashtags: []))
    }

    func testExcludeTagIdsNoneLogic() {
        let filter = KanbanColumnFilter(excludeTagIds: ["blocked"])
        let task = makeTask()

        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(
            task: task, filter: filter, isTerminal: false, hashtags: ["urgent"]))
        XCTAssertFalse(KanbanFilterMatcher.matchesFilter(
            task: task, filter: filter, isTerminal: false, hashtags: ["blocked", "urgent"]))
    }

    func testTagIdsEmptyArrayMatchesAll() {
        let filter = KanbanColumnFilter(tagIds: [], excludeTagIds: [])
        let task = makeTask()

        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(task: task, filter: filter, isTerminal: false, hashtags: []))
    }

    func testDepthsRootMatches() {
        let filter = KanbanColumnFilter(depths: ["root"])
        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(
            task: makeTask(parentTaskId: nil), filter: filter, isTerminal: false))
        XCTAssertFalse(KanbanFilterMatcher.matchesFilter(
            task: makeTask(parentTaskId: "p"), filter: filter, isTerminal: false))
    }

    func testDepthsHasParentMatches() {
        let filter = KanbanColumnFilter(depths: ["has-parent"])
        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(
            task: makeTask(parentTaskId: "p"), filter: filter, isTerminal: false))
        XCTAssertFalse(KanbanFilterMatcher.matchesFilter(
            task: makeTask(parentTaskId: nil), filter: filter, isTerminal: false))
    }

    func testDepthsLeafAndParentUseChildCount() {
        let leafFilter = KanbanColumnFilter(depths: ["leaf"])
        let parentFilter = KanbanColumnFilter(depths: ["parent"])
        let leafTask = makeTask(childCount: 0)
        let parentTask = makeTask(childCount: 3)

        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(task: leafTask, filter: leafFilter, isTerminal: false))
        XCTAssertFalse(KanbanFilterMatcher.matchesFilter(task: parentTask, filter: leafFilter, isTerminal: false))
        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(task: parentTask, filter: parentFilter, isTerminal: false))
        XCTAssertFalse(KanbanFilterMatcher.matchesFilter(task: leafTask, filter: parentFilter, isTerminal: false))
    }

    func testDepthsHasGrandchildrenMatches() {
        let filter = KanbanColumnFilter(depths: ["has-grandchildren"])
        let task = makeTask()

        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(
            task: task, filter: filter, isTerminal: false, hasGrandchildren: true))
        XCTAssertFalse(KanbanFilterMatcher.matchesFilter(
            task: task, filter: filter, isTerminal: false, hasGrandchildren: false))
    }

    func testDepthsHasGreatGrandchildrenMatches() {
        let filter = KanbanColumnFilter(depths: ["has-great-grandchildren"])
        let task = makeTask()

        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(
            task: task, filter: filter, isTerminal: false, hasGreatGrandchildren: true))
        XCTAssertFalse(KanbanFilterMatcher.matchesFilter(
            task: task, filter: filter, isTerminal: false, hasGreatGrandchildren: false))
    }

    func testDepthsORLogicMultipleValues() {
        let filter = KanbanColumnFilter(depths: ["root", "leaf"])
        // Root but not leaf (has children) - matches via "root"
        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(
            task: makeTask(parentTaskId: nil, childCount: 2), filter: filter, isTerminal: false))
        // Not root but is leaf - matches via "leaf"
        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(
            task: makeTask(parentTaskId: "p", childCount: 0), filter: filter, isTerminal: false))
        // Neither root nor leaf
        XCTAssertFalse(KanbanFilterMatcher.matchesFilter(
            task: makeTask(parentTaskId: "p", childCount: 2), filter: filter, isTerminal: false))
    }

    func testParseFilterReadsTagsAndDepths() {
        let json = #"{"tagIds":["urgent"],"excludeTagIds":["blocked"],"depths":["root","leaf"]}"#
        let filter = KanbanFilterMatcher.parseFilter(json: json)
        XCTAssertEqual(filter?.tagIds, ["urgent"])
        XCTAssertEqual(filter?.excludeTagIds, ["blocked"])
        XCTAssertEqual(filter?.depths, ["root", "leaf"])
    }

    func testCountMatchingCriteriaCountsTagsExcludeTagsAndDepths() {
        let filter = KanbanColumnFilter(tagIds: ["urgent"], excludeTagIds: ["blocked"], depths: ["root"])
        let task = makeTask(parentTaskId: nil)
        let count = KanbanFilterMatcher.countMatchingCriteria(
            task: task, filter: filter, isTerminal: false, hashtags: ["urgent"])
        XCTAssertEqual(count, 3)
    }

    func testIsFilterEmptyConsidersTagsAndDepths() {
        let emptyTags = KanbanColumnFilter(tagIds: [], excludeTagIds: [], depths: [])
        XCTAssertEqual(
            KanbanFilterMatcher.countMatchingCriteria(task: makeTask(), filter: emptyTags, isTerminal: false), 0)
    }

    func testBestMatchingColumnUsesTagsAndDepths() {
        let columns = [
            KanbanColumnConfig(id: "c1", name: "All", stateId: nil, filter: nil, color: nil, sortOrder: 0),
            KanbanColumnConfig(id: "c2", name: "Urgent Leaf", stateId: nil, filter: #"{"tagIds":["urgent"],"depths":["leaf"]}"#, color: nil, sortOrder: 1),
        ]
        let task = makeTask(childCount: 0)
        let best = KanbanFilterMatcher.bestMatchingColumn(
            task: task, columns: columns, states: [], hashtags: ["urgent"])
        XCTAssertEqual(best?.id, "c2")
    }

    // MARK: - Relative date criteria: createdWithinDays/modifiedWithinDays (GH #133)

    private let nowMs: Int64 = 1_700_000_000_000
    private let dayMs: Int64 = 24 * 60 * 60 * 1000

    private var fixedNow: Date {
        Date(timeIntervalSince1970: TimeInterval(nowMs) / 1000)
    }

    func testCreatedWithinDaysMatchesExactlyNDaysAgoInclusive() {
        let filter = KanbanColumnFilter(createdWithinDays: 7)
        let task = makeTask(createdAtMs: nowMs - 7 * dayMs)
        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(
            task: task, filter: filter, isTerminal: false, now: fixedNow))
    }

    func testCreatedWithinDaysDoesNotMatchMoreThanNDaysAgo() {
        let filter = KanbanColumnFilter(createdWithinDays: 7)
        let task = makeTask(createdAtMs: nowMs - 7 * dayMs - 1)
        XCTAssertFalse(KanbanFilterMatcher.matchesFilter(
            task: task, filter: filter, isTerminal: false, now: fixedNow))
    }

    func testCreatedWithinDaysMatchesLessThanNDaysAgo() {
        let filter = KanbanColumnFilter(createdWithinDays: 7)
        let task = makeTask(createdAtMs: nowMs - 1 * dayMs)
        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(
            task: task, filter: filter, isTerminal: false, now: fixedNow))
    }

    func testWithinDaysRecomputesAgainstProvidedNowNotAStoredCutoff() {
        let filter = KanbanColumnFilter(createdWithinDays: 7)
        let task = makeTask(createdAtMs: nowMs - 3 * dayMs)

        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(
            task: task, filter: filter, isTerminal: false, now: fixedNow))

        let later = Date(timeIntervalSince1970: TimeInterval(nowMs + 10 * dayMs) / 1000)
        XCTAssertFalse(KanbanFilterMatcher.matchesFilter(
            task: task, filter: filter, isTerminal: false, now: later))
    }

    func testModifiedWithinDaysBehavesSameAsCreatedWithinDays() {
        let filter = KanbanColumnFilter(modifiedWithinDays: 7)
        let recentlyModified = makeTask(modifiedAtMs: nowMs - 2 * dayMs)
        let staleModified = makeTask(modifiedAtMs: nowMs - 30 * dayMs)

        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(
            task: recentlyModified, filter: filter, isTerminal: false, now: fixedNow))
        XCTAssertFalse(KanbanFilterMatcher.matchesFilter(
            task: staleModified, filter: filter, isTerminal: false, now: fixedNow))
    }

    func testApproximatesCompletedInLastNDaysViaIsTerminalAndModifiedWithinDays() {
        let filter = KanbanColumnFilter(isTerminal: true, modifiedWithinDays: 7)
        let recentlyCompleted = makeTask(modifiedAtMs: nowMs - 2 * dayMs)
        let staleCompleted = makeTask(modifiedAtMs: nowMs - 30 * dayMs)
        let recentButNotTerminal = makeTask(modifiedAtMs: nowMs - 2 * dayMs)

        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(
            task: recentlyCompleted, filter: filter, isTerminal: true, now: fixedNow))
        XCTAssertFalse(KanbanFilterMatcher.matchesFilter(
            task: staleCompleted, filter: filter, isTerminal: true, now: fixedNow))
        XCTAssertFalse(KanbanFilterMatcher.matchesFilter(
            task: recentButNotTerminal, filter: filter, isTerminal: false, now: fixedNow))
    }

    func testWithinDaysCanBeMixedWithAnAbsoluteDateCriterion() {
        let task = makeTask(createdAtMs: nowMs - 2 * dayMs, modifiedAtMs: nowMs - 1 * dayMs)

        let matchingFilter = KanbanColumnFilter(modifiedAfter: nowMs - 5 * dayMs, createdWithinDays: 7)
        XCTAssertTrue(KanbanFilterMatcher.matchesFilter(
            task: task, filter: matchingFilter, isTerminal: false, now: fixedNow))

        let nonMatchingFilter = KanbanColumnFilter(modifiedAfter: nowMs, createdWithinDays: 7)
        XCTAssertFalse(KanbanFilterMatcher.matchesFilter(
            task: task, filter: nonMatchingFilter, isTerminal: false, now: fixedNow))
    }

    func testParseFilterReadsWithinDays() {
        let json = #"{"createdWithinDays":7,"modifiedWithinDays":30}"#
        let filter = KanbanFilterMatcher.parseFilter(json: json)
        XCTAssertEqual(filter?.createdWithinDays, 7)
        XCTAssertEqual(filter?.modifiedWithinDays, 30)
    }

    func testCountMatchingCriteriaCountsWithinDaysFieldsAndRejectsNonMatch() {
        let task = makeTask(createdAtMs: nowMs - 1 * dayMs, modifiedAtMs: nowMs - 1 * dayMs)

        XCTAssertEqual(KanbanFilterMatcher.countMatchingCriteria(
            task: task, filter: KanbanColumnFilter(createdWithinDays: 7), isTerminal: false, now: fixedNow), 1)
        XCTAssertEqual(KanbanFilterMatcher.countMatchingCriteria(
            task: task,
            filter: KanbanColumnFilter(createdWithinDays: 7, modifiedWithinDays: 7),
            isTerminal: false,
            now: fixedNow), 2)
        XCTAssertEqual(KanbanFilterMatcher.countMatchingCriteria(
            task: task, filter: KanbanColumnFilter(createdWithinDays: 0), isTerminal: false, now: fixedNow), -1)
    }

    func testIsFilterEmptyConsidersWithinDays() {
        let task = makeTask(createdAtMs: nowMs)
        let count = KanbanFilterMatcher.countMatchingCriteria(
            task: task, filter: KanbanColumnFilter(createdWithinDays: 7), isTerminal: false, now: fixedNow)
        XCTAssertEqual(count, 1, "A filter with only createdWithinDays set must not be treated as empty")
    }
}
