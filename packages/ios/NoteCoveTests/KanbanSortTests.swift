import XCTest
@testable import NoteCove

/// Swift port of the shared column-sort comparator (GH #54).
/// The cases come from the same fixture the TypeScript comparator test uses, so the two
/// implementations cannot drift apart.
final class KanbanSortTests: XCTestCase {

    private struct FixtureTask: Decodable {
        let id: String
        let priority: Int?
        let createdAt: Int64
        let modifiedAt: Int64
        let typeIds: [String]
        let stateId: String?
        let hashtags: [String]
    }

    private struct FixtureCase: Decodable {
        let name: String
        let sort: FixtureSort
        let typeOrder: [String]
        let stateOrder: [String]?
        let tasks: [FixtureTask]
        let expected: [String]
    }

    private struct FixtureSort: Decodable {
        let criteria: [FixtureCriterion]
    }

    private struct FixtureCriterion: Decodable {
        let key: String
        let direction: String
        let tagPrefix: String?
        let tagMode: String?
    }

    private struct Fixture: Decodable {
        let cases: [FixtureCase]
    }

    /// The shared fixture lives in packages/shared; the simulator can read the host file system.
    private func loadFixture() throws -> Fixture {
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()  // NoteCoveTests
            .deletingLastPathComponent()  // ios
            .deletingLastPathComponent()  // packages
            .appendingPathComponent("shared/src/utils/__fixtures__/kanban-sort-cases.json")
        return try JSONDecoder().decode(Fixture.self, from: Data(contentsOf: url))
    }

    func testSharedFixtureCases() throws {
        let fixture = try loadFixture()
        XCTAssertGreaterThanOrEqual(fixture.cases.count, 15)

        for testCase in fixture.cases {
            let sort = KanbanColumnSort(criteria: testCase.sort.criteria.map {
                KanbanSortCriterion(
                    key: KanbanSortKey(rawValue: $0.key)!,
                    direction: KanbanSortDirection(rawValue: $0.direction)!,
                    tagPrefix: $0.tagPrefix,
                    tagMode: $0.tagMode.flatMap { KanbanTagSortMode(rawValue: $0) } ?? .numeric
                )
            })
            let sorted = KanbanSorter.sort(
                testCase.tasks,
                toSortable: {
                    KanbanSortable(
                        priority: $0.priority,
                        createdAt: $0.createdAt,
                        modifiedAt: $0.modifiedAt,
                        typeIds: $0.typeIds,
                        stateId: $0.stateId,
                        hashtags: $0.hashtags
                    )
                },
                sort: sort,
                typeOrder: testCase.typeOrder,
                stateOrder: testCase.stateOrder ?? []
            )
            XCTAssertEqual(sorted.map(\.id), testCase.expected, testCase.name)
        }
    }

    // MARK: - Parsing

    func testParseReadsCriteriaAndDefaultsTagModeToNumeric() {
        let json = ##"{"criteria":[{"key":"tag","direction":"desc","tagPrefix":"#pr-"},{"key":"modified","direction":"asc"}]}"##
        let sort = KanbanColumnSort.parse(json: json)
        XCTAssertEqual(sort?.criteria.count, 2)
        XCTAssertEqual(sort?.criteria[0].key, .tag)
        XCTAssertEqual(sort?.criteria[0].direction, .desc)
        XCTAssertEqual(sort?.criteria[0].tagPrefix, "#pr-")
        XCTAssertEqual(sort?.criteria[0].tagMode, .numeric)
        XCTAssertEqual(sort?.criteria[1].key, .modified)
    }

    func testParseTreatsMissingOrUnusableSortAsNoSort() {
        XCTAssertNil(KanbanColumnSort.parse(json: nil))
        XCTAssertNil(KanbanColumnSort.parse(json: ""))
        XCTAssertNil(KanbanColumnSort.parse(json: "{nope"))
        XCTAssertNil(KanbanColumnSort.parse(json: #"{"criteria":[]}"#))
        XCTAssertNil(KanbanColumnSort.parse(json: #"{"criteria":[{"key":"colour","direction":"asc"}]}"#))
    }

    func testParseKeepsAtMostTwoCriteria() {
        let json = #"{"criteria":[{"key":"priority","direction":"asc"},{"key":"created","direction":"asc"},{"key":"modified","direction":"asc"}]}"#
        XCTAssertEqual(KanbanColumnSort.parse(json: json)?.criteria.count, 2)
    }

    // MARK: - Summary (same wording as desktop's describeColumnSort)

    func testDescribeMatchesDesktopWording() {
        let json = ##"{"criteria":[{"key":"priority","direction":"asc"},{"key":"tag","direction":"desc","tagPrefix":"#pr-","tagMode":"natural"}]}"##
        XCTAssertEqual(
            KanbanColumnSort.parse(json: json)?.summary,
            "Sorted by Priority (highest first), then Tag pr- (largest first, natural)"
        )
    }

    // MARK: - Editing (GH #54): serialise, and what to send to the CRDT

    func testSerializedRoundTripsThroughParse() {
        let sort = KanbanColumnSort(criteria: [
            KanbanSortCriterion(key: .tag, direction: .desc, tagPrefix: "#pr-", tagMode: .natural),
            KanbanSortCriterion(key: .priority, direction: .asc)
        ])
        XCTAssertEqual(KanbanColumnSort.parse(json: sort.serialized()), sort)
    }

    func testSerializedOmitsTagFieldsForOtherKeys() throws {
        let sort = KanbanColumnSort(criteria: [KanbanSortCriterion(key: .priority, direction: .asc, tagPrefix: "x")])
        let object = try JSONSerialization.jsonObject(with: Data(sort.serialized().utf8)) as? [String: Any]
        let criterion = (object?["criteria"] as? [[String: Any]])?.first
        XCTAssertEqual(criterion?["key"] as? String, "priority")
        XCTAssertNil(criterion?["tagPrefix"])
        XCTAssertNil(criterion?["tagMode"])
    }

    func testUpdateArgumentLeavesUnchangedSortAlone() {
        let json = #"{"criteria":[{"key":"priority","direction":"asc"}]}"#
        XCTAssertNil(KanbanColumnSort.updateArgument(original: json, edited: json))
        XCTAssertNil(KanbanColumnSort.updateArgument(original: nil, edited: nil))
        XCTAssertNil(KanbanColumnSort.updateArgument(original: "", edited: nil))
    }

    func testUpdateArgumentSendsNewSortAndEmptyStringToClear() {
        let json = #"{"criteria":[{"key":"priority","direction":"asc"}]}"#
        XCTAssertEqual(KanbanColumnSort.updateArgument(original: nil, edited: json), json)
        XCTAssertEqual(KanbanColumnSort.updateArgument(original: json, edited: nil), "")
        XCTAssertEqual(KanbanColumnSort.updateArgument(original: json, edited: ""), "")
    }

    func testDirectionLabelsPerKey() {
        XCTAssertEqual(KanbanSortKey.priority.directionLabels, ["Highest first", "Lowest first"])
        XCTAssertEqual(KanbanSortKey.created.directionLabels, ["Oldest first", "Newest first"])
        XCTAssertEqual(KanbanSortKey.tag.directionLabels, ["Smallest first", "Largest first"])
        XCTAssertEqual(KanbanSortKey.state.directionLabels, ["State list order", "Reverse state list order"])
    }

    // MARK: - Tag lookup (iOS reads tags from note_tags)

    @MainActor
    func testFetchTagNamesGroupsByNoteAndIgnoresOtherNotes() throws {
        let dbURL = FileManager.default.temporaryDirectory
            .appendingPathComponent("kanban-sort-tags-\(UUID().uuidString).sqlite")
        try DatabaseManager.shared.setupDatabase(at: dbURL)
        defer { try? FileManager.default.removeItem(at: dbURL) }

        for noteId in ["n1", "n2", "n3"] {
            try DatabaseManager.shared.upsertNote(NoteRecord(
                id: noteId, title: noteId, sdId: "sd-1", folderId: nil,
                created: 1, modified: 1, deleted: false, pinned: false,
                contentPreview: "", contentText: "", headingsJson: nil, listPosition: nil
            ))
        }
        try DatabaseManager.shared.pool.write { db in
            try DatabaseManager.shared.syncNoteTags(db: db, noteId: "n1", tagNames: ["pr-83095", "bug"])
            try DatabaseManager.shared.syncNoteTags(db: db, noteId: "n2", tagNames: ["pr-9"])
            try DatabaseManager.shared.syncNoteTags(db: db, noteId: "n3", tagNames: ["other"])
        }

        let tags = try DatabaseManager.shared.fetchTagNames(forNoteIds: ["n1", "n2", "missing"])
        XCTAssertEqual(Set(tags["n1"] ?? []), ["pr-83095", "bug"])
        XCTAssertEqual(tags["n2"], ["pr-9"])
        XCTAssertNil(tags["n3"])
        XCTAssertNil(tags["missing"])
        XCTAssertEqual(try DatabaseManager.shared.fetchTagNames(forNoteIds: []), [:])
    }
}
