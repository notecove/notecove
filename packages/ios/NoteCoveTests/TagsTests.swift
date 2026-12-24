import XCTest
@testable import NoteCove

/// Tests for tags functionality: extraction, counting, and filtering
final class TagsTests: XCTestCase {

    // MARK: - Tag Extraction Tests

    @MainActor
    func testExtractTagsFromNoteContent() {
        // extractTags is already tested in SharedUtilitiesBridgeTests
        // This test verifies integration with note content
        let bridge = SharedUtilitiesBridge.shared

        let content = "This is a note with #work and #personal tags"
        let tags = bridge.extractTags(from: content)

        XCTAssertEqual(tags.count, 2)
        XCTAssertTrue(tags.contains("work"))
        XCTAssertTrue(tags.contains("personal"))
    }

    @MainActor
    func testExtractTagsFromEmptyContent() {
        let bridge = SharedUtilitiesBridge.shared

        let content = "No tags here"
        let tags = bridge.extractTags(from: content)

        XCTAssertEqual(tags.count, 0)
    }

    // MARK: - Hyphenated Tag Extraction Tests

    func testExtractHyphenatedTag() {
        let tags = TagExtractor.extractTags(from: "Check out #this-thing for details")
        XCTAssertTrue(tags.contains("this-thing"))
    }

    func testExtractMultiHyphenTag() {
        let tags = TagExtractor.extractTags(from: "Filed under #multi-word-tag")
        XCTAssertTrue(tags.contains("multi-word-tag"))
    }

    func testExtractTagWithTrailingHyphen() {
        let tags = TagExtractor.extractTags(from: "Tag #trailing- here")
        XCTAssertTrue(tags.contains("trailing-"))
    }

    func testLeadingHyphenNotExtracted() {
        let tags = TagExtractor.extractTags(from: "Not a tag: #-leading")
        XCTAssertEqual(tags.count, 0)
    }

    func testHyphenatedTagNormalizedToLowercase() {
        let tags = TagExtractor.extractTags(from: "Tag #CamelCase-Hyphen here")
        XCTAssertTrue(tags.contains("camelcase-hyphen"))
    }

    func testMixedTagStyles() {
        let tags = TagExtractor.extractTags(from: "#normal #hyphen-tag #under_score")
        XCTAssertEqual(tags.count, 3)
        XCTAssertTrue(tags.contains("normal"))
        XCTAssertTrue(tags.contains("hyphen-tag"))
        XCTAssertTrue(tags.contains("under_score"))
    }

    // MARK: - Tag Filtering Tests

    func testFilterNotesByIncludedTags_AND_Logic() {
        // Create sample notes
        let note1 = Note(
            id: "1",
            sdId: "sd1",
            title: "Note 1",
            preview: "",
            folderId: nil,
            createdAt: Date(),
            modifiedAt: Date(),
            isPinned: false,
            tags: ["work", "urgent"]
        )

        let note2 = Note(
            id: "2",
            sdId: "sd1",
            title: "Note 2",
            preview: "",
            folderId: nil,
            createdAt: Date(),
            modifiedAt: Date(),
            isPinned: false,
            tags: ["work"]
        )

        let note3 = Note(
            id: "3",
            sdId: "sd1",
            title: "Note 3",
            preview: "",
            folderId: nil,
            createdAt: Date(),
            modifiedAt: Date(),
            isPinned: false,
            tags: ["personal"]
        )

        let notes = [note1, note2, note3]

        // Filter: must have "work" AND "urgent"
        let includedTags = Set(["work", "urgent"])
        let filtered = TagFilterer.filterNotes(notes, includedTags: includedTags, excludedTags: Set())

        // Only note1 has both tags
        XCTAssertEqual(filtered.count, 1)
        XCTAssertEqual(filtered.first?.id, "1")
    }

    func testFilterNotesByExcludedTags_AND_Logic() {
        let note1 = Note(
            id: "1",
            sdId: "sd1",
            title: "Note 1",
            preview: "",
            folderId: nil,
            createdAt: Date(),
            modifiedAt: Date(),
            isPinned: false,
            tags: ["work", "urgent"]
        )

        let note2 = Note(
            id: "2",
            sdId: "sd1",
            title: "Note 2",
            preview: "",
            folderId: nil,
            createdAt: Date(),
            modifiedAt: Date(),
            isPinned: false,
            tags: ["work"]
        )

        let note3 = Note(
            id: "3",
            sdId: "sd1",
            title: "Note 3",
            preview: "",
            folderId: nil,
            createdAt: Date(),
            modifiedAt: Date(),
            isPinned: false,
            tags: ["personal"]
        )

        let notes = [note1, note2, note3]

        // Filter: must NOT have "urgent"
        let excludedTags = Set(["urgent"])
        let filtered = TagFilterer.filterNotes(notes, includedTags: Set(), excludedTags: excludedTags)

        // note2 and note3 don't have "urgent"
        XCTAssertEqual(filtered.count, 2)
        XCTAssertTrue(filtered.contains { $0.id == "2" })
        XCTAssertTrue(filtered.contains { $0.id == "3" })
    }

    func testFilterNotesByMixedIncludeAndExclude() {
        let note1 = Note(
            id: "1",
            sdId: "sd1",
            title: "Note 1",
            preview: "",
            folderId: nil,
            createdAt: Date(),
            modifiedAt: Date(),
            isPinned: false,
            tags: ["work", "urgent", "client"]
        )

        let note2 = Note(
            id: "2",
            sdId: "sd1",
            title: "Note 2",
            preview: "",
            folderId: nil,
            createdAt: Date(),
            modifiedAt: Date(),
            isPinned: false,
            tags: ["work", "internal"]
        )

        let note3 = Note(
            id: "3",
            sdId: "sd1",
            title: "Note 3",
            preview: "",
            folderId: nil,
            createdAt: Date(),
            modifiedAt: Date(),
            isPinned: false,
            tags: ["personal"]
        )

        let notes = [note1, note2, note3]

        // Filter: must have "work" AND must NOT have "client"
        let includedTags = Set(["work"])
        let excludedTags = Set(["client"])
        let filtered = TagFilterer.filterNotes(notes, includedTags: includedTags, excludedTags: excludedTags)

        // Only note2 has "work" without "client"
        XCTAssertEqual(filtered.count, 1)
        XCTAssertEqual(filtered.first?.id, "2")
    }

    func testFilterNotesWithNoFiltersReturnsAll() {
        let note1 = Note(
            id: "1",
            sdId: "sd1",
            title: "Note 1",
            preview: "",
            folderId: nil,
            createdAt: Date(),
            modifiedAt: Date(),
            isPinned: false,
            tags: ["work"]
        )

        let note2 = Note(
            id: "2",
            sdId: "sd1",
            title: "Note 2",
            preview: "",
            folderId: nil,
            createdAt: Date(),
            modifiedAt: Date(),
            isPinned: false,
            tags: ["personal"]
        )

        let notes = [note1, note2]

        // No filters
        let filtered = TagFilterer.filterNotes(notes, includedTags: Set(), excludedTags: Set())

        XCTAssertEqual(filtered.count, 2)
    }

    // MARK: - Tag Count Tests

    func testCountTagsFromNotes() {
        let note1 = Note(
            id: "1",
            sdId: "sd1",
            title: "Note 1",
            preview: "",
            folderId: nil,
            createdAt: Date(),
            modifiedAt: Date(),
            isPinned: false,
            tags: ["work", "urgent"]
        )

        let note2 = Note(
            id: "2",
            sdId: "sd1",
            title: "Note 2",
            preview: "",
            folderId: nil,
            createdAt: Date(),
            modifiedAt: Date(),
            isPinned: false,
            tags: ["work"]
        )

        let note3 = Note(
            id: "3",
            sdId: "sd1",
            title: "Note 3",
            preview: "",
            folderId: nil,
            createdAt: Date(),
            modifiedAt: Date(),
            isPinned: false,
            tags: ["personal"]
        )

        let notes = [note1, note2, note3]

        let tagCounts = TagCounter.countTags(from: notes)

        XCTAssertEqual(tagCounts["work"], 2)
        XCTAssertEqual(tagCounts["urgent"], 1)
        XCTAssertEqual(tagCounts["personal"], 1)
    }

    func testCountTagsFromEmptyNotes() {
        let notes: [Note] = []
        let tagCounts = TagCounter.countTags(from: notes)

        XCTAssertTrue(tagCounts.isEmpty)
    }
}
