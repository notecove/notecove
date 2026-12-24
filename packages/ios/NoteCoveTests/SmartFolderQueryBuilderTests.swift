import XCTest
@testable import NoteCove

/// Unit tests for SmartFolderQueryBuilder.
/// Verifies SQL generation for all filter and sort combinations.
final class SmartFolderQueryBuilderTests: XCTestCase {

    // MARK: - Helpers

    private func makeFilter(
        itemTypes: [String] = ["note", "task"],
        folderIds: [String]? = nil,
        includeSubfolders: Bool = true,
        tagFilter: TagFilterConfig? = nil,
        textSearch: String? = nil,
        createdAfter: Int64? = nil,
        createdBefore: Int64? = nil,
        modifiedAfter: Int64? = nil,
        modifiedBefore: Int64? = nil,
        task: TaskFilterConfig? = nil,
        combineMode: String = "and"
    ) -> SmartFolderFilterConfig {
        SmartFolderFilterConfig(
            version: 1,
            itemTypes: itemTypes,
            folderIds: folderIds,
            includeSubfolders: includeSubfolders,
            tagFilter: tagFilter,
            textSearch: textSearch,
            createdAfter: createdAfter,
            createdBefore: createdBefore,
            modifiedAfter: modifiedAfter,
            modifiedBefore: modifiedBefore,
            task: task,
            combineMode: combineMode
        )
    }

    private func makeSort(
        field: String = "modified",
        direction: String = "desc",
        secondaryField: String? = nil,
        secondaryDirection: String? = nil
    ) -> SmartFolderSortConfig {
        SmartFolderSortConfig(
            field: field,
            direction: direction,
            secondaryField: secondaryField,
            secondaryDirection: secondaryDirection
        )
    }

    private func buildQuery(
        filter: SmartFolderFilterConfig,
        sort: SmartFolderSortConfig? = nil,
        sdId: String = "test-sd"
    ) -> SmartFolderQueryBuilder.QueryResult {
        SmartFolderQueryBuilder.buildQuery(
            filter: filter,
            sort: sort ?? makeSort(),
            sdId: sdId
        )
    }

    // MARK: - Mandatory Conditions

    func testQuery_AlwaysExcludesDeletedNotes() {
        let result = buildQuery(filter: makeFilter())
        XCTAssertTrue(result.sql.contains("n.deleted = 0"), "Query must always exclude deleted notes")
    }

    func testQuery_AlwaysScopesToSD() {
        let result = buildQuery(filter: makeFilter(), sdId: "my-sd-123")
        XCTAssertTrue(result.sql.contains("n.sd_id = ?"), "Query must scope to SD")
        XCTAssertTrue(result.params.contains { "\($0)" == "my-sd-123" })
    }

    // MARK: - Item Type Filtering

    func testQuery_NotesOnly_ExcludesTasks() {
        let result = buildQuery(filter: makeFilter(itemTypes: ["note"]))
        XCTAssertTrue(
            result.sql.contains("NOT EXISTS (SELECT 1 FROM tasks t WHERE t.note_id = n.id)"),
            "Notes-only filter should exclude notes that are tasks"
        )
    }

    func testQuery_TasksOnly_RequiresTasks() {
        let result = buildQuery(filter: makeFilter(itemTypes: ["task"]))
        XCTAssertTrue(
            result.sql.contains("EXISTS (SELECT 1 FROM tasks t WHERE t.note_id = n.id)"),
            "Tasks-only filter should only include notes that are tasks"
        )
        XCTAssertFalse(
            result.sql.contains("NOT EXISTS (SELECT 1 FROM tasks t WHERE t.note_id = n.id)"),
            "Tasks-only filter should not exclude tasks"
        )
    }

    func testQuery_BothTypes_NoTypeFilter() {
        let result = buildQuery(filter: makeFilter(itemTypes: ["note", "task"]))
        XCTAssertFalse(
            result.sql.contains("EXISTS (SELECT 1 FROM tasks t WHERE t.note_id = n.id)"),
            "Both-types filter should not add any type restriction"
        )
    }

    // MARK: - Folder Scope

    func testQuery_SpecificFolders_WithoutSubfolders() {
        let result = buildQuery(filter: makeFilter(
            folderIds: ["folder-1", "folder-2"],
            includeSubfolders: false
        ))
        XCTAssertTrue(result.sql.contains("n.folder_id IN (?, ?)"), "Should use IN clause for specific folders")
        let paramStrings = result.params.map { "\($0)" }
        XCTAssertTrue(paramStrings.contains("folder-1"))
        XCTAssertTrue(paramStrings.contains("folder-2"))
    }

    func testQuery_SpecificFolders_WithSubfolders_UsesRecursiveCTE() {
        let result = buildQuery(filter: makeFilter(
            folderIds: ["folder-1"],
            includeSubfolders: true
        ))
        XCTAssertTrue(
            result.sql.contains("WITH RECURSIVE folder_tree AS"),
            "Subfolder query should use recursive CTE"
        )
        XCTAssertTrue(result.sql.contains("folder_tree"), "Should reference folder_tree")
    }

    func testQuery_NoFolderFilter_OmitsFolderClause() {
        let result = buildQuery(filter: makeFilter(folderIds: nil))
        XCTAssertFalse(result.sql.contains("n.folder_id IN"), "No folder filter should not restrict by folder")
    }

    func testQuery_EmptyFolderIds_OmitsFolderClause() {
        let result = buildQuery(filter: makeFilter(folderIds: []))
        XCTAssertFalse(result.sql.contains("n.folder_id IN"), "Empty folderIds should not restrict by folder")
    }

    // MARK: - Tag Filtering

    func testQuery_IncludeTagIds_RequiresAllTags() {
        let tagFilter = TagFilterConfig(includeTagIds: ["tag-1", "tag-2"], excludeTagIds: nil, includeTagNames: nil, excludeTagNames: nil)
        let result = buildQuery(filter: makeFilter(tagFilter: tagFilter))
        XCTAssertTrue(result.sql.contains("SELECT note_id FROM note_tags"), "Should join note_tags")
        XCTAssertTrue(result.sql.contains("HAVING COUNT(DISTINCT tag_id) = ?"), "Should require all included tags")
        XCTAssertFalse(result.sql.contains("INNER JOIN tags tg"), "ID-based filter should not join tags table")
    }

    func testQuery_IncludeTagNames_UsesNameLookup() {
        let tagFilter = TagFilterConfig(includeTagIds: ["old-id"], excludeTagIds: nil, includeTagNames: ["ios", "bug"], excludeTagNames: nil)
        let result = buildQuery(filter: makeFilter(tagFilter: tagFilter))
        // Should use name-based lookup, ignoring IDs
        XCTAssertTrue(result.sql.contains("INNER JOIN tags tg ON nt.tag_id = tg.id"), "Name filter should join tags table")
        XCTAssertTrue(result.sql.contains("tg.name IN (?, ?)"), "Should match by name")
        XCTAssertTrue(result.sql.contains("HAVING COUNT(DISTINCT nt.tag_id) = ?"), "Should require all named tags")
        // Should NOT use the old-id
        let paramStrings = result.params.map { "\($0)" }
        XCTAssertFalse(paramStrings.contains("old-id"), "Should not use ID when names are present")
        XCTAssertTrue(paramStrings.contains("ios"), "Should use tag name as param")
    }

    func testQuery_IncludeTagNames_PreferredOverIds() {
        // If both names and IDs are present, names win
        let tagFilter = TagFilterConfig(includeTagIds: ["stale-id"], excludeTagIds: nil, includeTagNames: ["myTag"], excludeTagNames: nil)
        let result = buildQuery(filter: makeFilter(tagFilter: tagFilter))
        let paramStrings = result.params.map { "\($0)" }
        XCTAssertTrue(paramStrings.contains("myTag"), "Names take priority")
        XCTAssertFalse(paramStrings.contains("stale-id"), "IDs should be ignored when names present")
    }

    func testQuery_ExcludeTagIds_ExcludesTaggedNotes() {
        let tagFilter = TagFilterConfig(includeTagIds: nil, excludeTagIds: ["tag-bad"], includeTagNames: nil, excludeTagNames: nil)
        let result = buildQuery(filter: makeFilter(tagFilter: tagFilter))
        XCTAssertTrue(result.sql.contains("n.id NOT IN"), "Should exclude notes with excluded tags")
        XCTAssertFalse(result.sql.contains("INNER JOIN tags tg"), "ID-based exclude should not join tags table")
    }

    func testQuery_ExcludeTagNames_UsesNameLookup() {
        let tagFilter = TagFilterConfig(includeTagIds: nil, excludeTagIds: ["old-id"], includeTagNames: nil, excludeTagNames: ["spam"])
        let result = buildQuery(filter: makeFilter(tagFilter: tagFilter))
        XCTAssertTrue(result.sql.contains("INNER JOIN tags tg ON nt.tag_id = tg.id"), "Name-based exclude should join tags table")
        XCTAssertTrue(result.sql.contains("n.id NOT IN"), "Should exclude")
        let paramStrings = result.params.map { "\($0)" }
        XCTAssertTrue(paramStrings.contains("spam"))
        XCTAssertFalse(paramStrings.contains("old-id"))
    }

    func testQuery_NoTagFilter_OmitsTagClause() {
        let result = buildQuery(filter: makeFilter(tagFilter: nil))
        XCTAssertFalse(result.sql.contains("note_tags"), "No tag filter should not join note_tags")
    }

    // MARK: - Date Range Filters

    func testQuery_CreatedAfter() {
        let result = buildQuery(filter: makeFilter(createdAfter: 1000000))
        XCTAssertTrue(result.sql.contains("n.created >= ?"))
        XCTAssertTrue(result.params.contains { "\($0)" == "1000000" })
    }

    func testQuery_CreatedBefore() {
        let result = buildQuery(filter: makeFilter(createdBefore: 9999999))
        XCTAssertTrue(result.sql.contains("n.created <= ?"))
    }

    func testQuery_ModifiedAfter() {
        let result = buildQuery(filter: makeFilter(modifiedAfter: 2000000))
        XCTAssertTrue(result.sql.contains("n.modified >= ?"))
    }

    func testQuery_ModifiedBefore() {
        let result = buildQuery(filter: makeFilter(modifiedBefore: 8888888))
        XCTAssertTrue(result.sql.contains("n.modified <= ?"))
    }

    func testQuery_DateRange_BothBounds() {
        let result = buildQuery(filter: makeFilter(createdAfter: 1000, createdBefore: 9000))
        XCTAssertTrue(result.sql.contains("n.created >= ?"))
        XCTAssertTrue(result.sql.contains("n.created <= ?"))
    }

    // MARK: - Task-Specific Filters

    func testQuery_TaskTerminalFilter_Active() {
        let taskFilter = TaskFilterConfig(
            projectIds: nil, stateIds: nil, statesByProject: nil, isTerminal: false,
            typeIds: nil, typesByProject: nil, minPriority: nil, maxPriority: nil,
            hasParent: nil, hasChildren: nil, hasBlockers: nil,
            hasUncompletedBlockers: nil, colors: nil
        )
        let result = buildQuery(filter: makeFilter(itemTypes: ["task"], task: taskFilter))
        XCTAssertTrue(result.sql.contains("ps.is_terminal = ?"), "Should filter by terminal state")
        XCTAssertTrue(result.params.contains { "\($0)" == "0" }, "Active tasks: is_terminal = 0")
    }

    func testQuery_TaskTerminalFilter_Completed() {
        let taskFilter = TaskFilterConfig(
            projectIds: nil, stateIds: nil, statesByProject: nil, isTerminal: true,
            typeIds: nil, typesByProject: nil, minPriority: nil, maxPriority: nil,
            hasParent: nil, hasChildren: nil, hasBlockers: nil,
            hasUncompletedBlockers: nil, colors: nil
        )
        let result = buildQuery(filter: makeFilter(itemTypes: ["task"], task: taskFilter))
        XCTAssertTrue(result.params.contains { "\($0)" == "1" }, "Completed tasks: is_terminal = 1")
    }

    func testQuery_TaskPriorityRange() {
        let taskFilter = TaskFilterConfig(
            projectIds: nil, stateIds: nil, statesByProject: nil, isTerminal: nil,
            typeIds: nil, typesByProject: nil, minPriority: 2, maxPriority: 4,
            hasParent: nil, hasChildren: nil, hasBlockers: nil,
            hasUncompletedBlockers: nil, colors: nil
        )
        let result = buildQuery(filter: makeFilter(itemTypes: ["task"], task: taskFilter))
        XCTAssertTrue(result.sql.contains("t2.priority >= ?"), "Should have min priority filter")
        XCTAssertTrue(result.sql.contains("t2.priority <= ?"), "Should have max priority filter")
    }

    func testQuery_TaskProjectIds() {
        let taskFilter = TaskFilterConfig(
            projectIds: ["proj-1", "proj-2"], stateIds: nil, statesByProject: nil, isTerminal: nil,
            typeIds: nil, typesByProject: nil, minPriority: nil, maxPriority: nil,
            hasParent: nil, hasChildren: nil, hasBlockers: nil,
            hasUncompletedBlockers: nil, colors: nil
        )
        let result = buildQuery(filter: makeFilter(itemTypes: ["task"], task: taskFilter))
        XCTAssertTrue(result.sql.contains("t2.project_id IN"), "Should filter by project IDs")
    }

    func testQuery_TaskHasParent() {
        let taskFilter = TaskFilterConfig(
            projectIds: nil, stateIds: nil, statesByProject: nil, isTerminal: nil,
            typeIds: nil, typesByProject: nil, minPriority: nil, maxPriority: nil,
            hasParent: true, hasChildren: nil, hasBlockers: nil,
            hasUncompletedBlockers: nil, colors: nil
        )
        let result = buildQuery(filter: makeFilter(itemTypes: ["task"], task: taskFilter))
        XCTAssertTrue(result.sql.contains("t2.parent_task_id IS NOT NULL"), "hasParent=true should require parent")
    }

    func testQuery_TaskNoParent() {
        let taskFilter = TaskFilterConfig(
            projectIds: nil, stateIds: nil, statesByProject: nil, isTerminal: nil,
            typeIds: nil, typesByProject: nil, minPriority: nil, maxPriority: nil,
            hasParent: false, hasChildren: nil, hasBlockers: nil,
            hasUncompletedBlockers: nil, colors: nil
        )
        let result = buildQuery(filter: makeFilter(itemTypes: ["task"], task: taskFilter))
        XCTAssertTrue(result.sql.contains("t2.parent_task_id IS NULL"), "hasParent=false should require no parent")
    }

    // MARK: - Combine Mode

    func testQuery_AndMode_UsesAndJoiner() {
        // Two optional filters with AND mode
        let tagFilter = TagFilterConfig(includeTagIds: ["tag-1"], excludeTagIds: nil, includeTagNames: nil, excludeTagNames: nil)
        let result = buildQuery(filter: makeFilter(
            tagFilter: tagFilter,
            createdAfter: 1000,
            combineMode: "and"
        ))
        // Both conditions should be present and joined with AND
        XCTAssertTrue(result.sql.contains("n.created >= ?"))
        XCTAssertTrue(result.sql.contains("note_tags"))
        // In AND mode the conditions shouldn't be wrapped in OR
        XCTAssertFalse(result.sql.contains(" OR ("), "AND mode should not use OR grouping")
    }

    func testQuery_OrMode_UsesOrJoiner() {
        let tagFilter = TagFilterConfig(includeTagIds: ["tag-1"], excludeTagIds: nil, includeTagNames: nil, excludeTagNames: nil)
        let result = buildQuery(filter: makeFilter(
            tagFilter: tagFilter,
            createdAfter: 1000,
            combineMode: "or"
        ))
        XCTAssertTrue(result.sql.contains(" OR "), "OR mode should join optional conditions with OR")
    }

    // MARK: - Sort

    func testSort_DefaultModifiedDesc() {
        let result = buildQuery(filter: makeFilter(), sort: makeSort(field: "modified", direction: "desc"))
        XCTAssertTrue(result.sql.contains("n.modified DESC"), "Default sort should be modified DESC")
        XCTAssertTrue(result.sql.contains("n.pinned DESC"), "Should always sort pinned first")
    }

    func testSort_TitleAsc() {
        let result = buildQuery(filter: makeFilter(), sort: makeSort(field: "title", direction: "asc"))
        XCTAssertTrue(result.sql.contains("n.title COLLATE NOCASE ASC"))
    }

    func testSort_CreatedAsc() {
        let result = buildQuery(filter: makeFilter(), sort: makeSort(field: "created", direction: "asc"))
        XCTAssertTrue(result.sql.contains("n.created ASC"))
    }

    func testSort_WithSecondaryField() {
        let result = buildQuery(
            filter: makeFilter(),
            sort: makeSort(field: "modified", direction: "desc", secondaryField: "title", secondaryDirection: "asc")
        )
        XCTAssertTrue(result.sql.contains("n.modified DESC"))
        XCTAssertTrue(result.sql.contains("n.title COLLATE NOCASE ASC"), "Secondary sort should be included")
    }

    func testSort_PinnedAlwaysFirst() {
        let result = buildQuery(filter: makeFilter(), sort: makeSort(field: "title", direction: "asc"))
        // Pinned DESC should come before title sort
        let pinnedRange = result.sql.range(of: "n.pinned DESC")
        let titleRange = result.sql.range(of: "n.title COLLATE NOCASE ASC")
        XCTAssertNotNil(pinnedRange)
        XCTAssertNotNil(titleRange)
        XCTAssertLessThan(
            pinnedRange!.lowerBound,
            titleRange!.lowerBound,
            "Pinned sort should come before title sort"
        )
    }

    // MARK: - Text Search (FTS5)

    func testQuery_TextSearch_UsesFTSJoin() {
        let result = buildQuery(filter: makeFilter(textSearch: "hello world"))
        XCTAssertTrue(
            result.sql.contains("FROM notes_fts INNER JOIN notes n ON notes_fts.note_id = n.id"),
            "textSearch should switch FROM clause to FTS join"
        )
        XCTAssertTrue(result.sql.contains("notes_fts MATCH ?"), "Should have FTS MATCH condition")
    }

    func testQuery_TextSearch_PassesEscapedParam() {
        let result = buildQuery(filter: makeFilter(textSearch: "hello"))
        let paramStrings = result.params.map { "\($0)" }
        XCTAssertTrue(paramStrings.contains("\"hello\"*"), "FTS param should be quoted and have wildcard suffix")
    }

    func testQuery_TextSearch_EscapesDoubleQuotes() {
        let result = buildQuery(filter: makeFilter(textSearch: "say \"hello\""))
        let paramStrings = result.params.map { "\($0)" }
        // Double quotes in search text should be escaped as ""
        XCTAssertTrue(
            paramStrings.contains("\"say \"\"hello\"\"\"*"),
            "Double quotes in search text should be escaped"
        )
    }

    func testQuery_NoTextSearch_UsesPlainFromClause() {
        let result = buildQuery(filter: makeFilter(textSearch: nil))
        XCTAssertTrue(
            result.sql.contains("FROM notes n"),
            "No textSearch should use plain notes FROM clause"
        )
        XCTAssertFalse(
            result.sql.contains("notes_fts INNER JOIN"),
            "No textSearch should not use FTS join"
        )
    }

    func testQuery_EmptyTextSearch_UsesPlainFromClause() {
        let result = buildQuery(filter: makeFilter(textSearch: ""))
        XCTAssertTrue(
            result.sql.contains("FROM notes n"),
            "Empty textSearch should use plain notes FROM clause"
        )
    }

    // MARK: - Task Conditions with Both Item Types

    func testQuery_TaskFilter_WithBothTypes_NotesAlwaysPass() {
        let taskFilter = TaskFilterConfig(
            projectIds: ["proj-1"], stateIds: nil, statesByProject: nil, isTerminal: nil,
            typeIds: nil, typesByProject: nil, minPriority: nil, maxPriority: nil,
            hasParent: nil, hasChildren: nil, hasBlockers: nil,
            hasUncompletedBlockers: nil, colors: nil
        )
        let result = buildQuery(filter: makeFilter(itemTypes: ["note", "task"], task: taskFilter))
        // Should use OR logic so notes (without task records) always pass
        XCTAssertTrue(
            result.sql.contains("NOT EXISTS (SELECT 1 FROM tasks t3 WHERE t3.note_id = n.id)"),
            "Both-types mode should include NOT EXISTS escape for plain notes"
        )
        XCTAssertTrue(
            result.sql.contains("OR EXISTS (SELECT 1 FROM tasks t2 WHERE t2.note_id = n.id AND"),
            "Both-types mode should still require tasks to satisfy task conditions"
        )
    }

    func testQuery_TaskFilter_TasksOnly_RequiresTaskConditions() {
        let taskFilter = TaskFilterConfig(
            projectIds: ["proj-1"], stateIds: nil, statesByProject: nil, isTerminal: nil,
            typeIds: nil, typesByProject: nil, minPriority: nil, maxPriority: nil,
            hasParent: nil, hasChildren: nil, hasBlockers: nil,
            hasUncompletedBlockers: nil, colors: nil
        )
        let result = buildQuery(filter: makeFilter(itemTypes: ["task"], task: taskFilter))
        // Should NOT use the OR escape — all results are tasks
        XCTAssertFalse(
            result.sql.contains("NOT EXISTS (SELECT 1 FROM tasks t3 WHERE t3.note_id = n.id)"),
            "Tasks-only mode should not include NOT EXISTS escape for plain notes"
        )
        XCTAssertTrue(
            result.sql.contains("EXISTS"),
            "Tasks-only mode should require task conditions via EXISTS"
        )
    }

    // MARK: - JSON Parsing

    func testBuildQuery_FromValidJson() {
        let filterJson = """
        {"version":1,"itemTypes":["note"],"includeSubfolders":true,"combineMode":"and"}
        """
        let sortJson = """
        {"field":"created","direction":"asc"}
        """
        let result = SmartFolderQueryBuilder.buildQuery(
            filterJson: filterJson,
            sortJson: sortJson,
            sdId: "test-sd"
        )
        XCTAssertNotNil(result, "Should parse valid JSON")
        XCTAssertTrue(result!.sql.contains("NOT EXISTS (SELECT 1 FROM tasks t WHERE t.note_id = n.id)"))
        XCTAssertTrue(result!.sql.contains("n.created ASC"))
    }

    func testBuildQuery_FromInvalidJson_ReturnsNil() {
        let result = SmartFolderQueryBuilder.buildQuery(
            filterJson: "not-valid-json",
            sortJson: "{}",
            sdId: "test-sd"
        )
        XCTAssertNil(result, "Invalid JSON should return nil")
    }
}
