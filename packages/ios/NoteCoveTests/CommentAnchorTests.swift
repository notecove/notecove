import XCTest
@testable import NoteCove

class CommentAnchorTests: XCTestCase {
    // MARK: - filterCommentThreads

    func testFilterCommentThreads_noFilter_returnsAll() {
        let threads = makeThreads(ids: ["a", "b", "c"])
        let result = filterCommentThreads(threads, filteredId: nil, showAll: false)
        XCTAssertEqual(result.map(\.id), ["a", "b", "c"])
    }

    func testFilterCommentThreads_withFilter_returnsOnlyMatching() {
        let threads = makeThreads(ids: ["a", "b", "c"])
        let result = filterCommentThreads(threads, filteredId: "b", showAll: false)
        XCTAssertEqual(result.map(\.id), ["b"])
    }

    func testFilterCommentThreads_withFilter_noMatch_returnsEmpty() {
        let threads = makeThreads(ids: ["a", "b", "c"])
        let result = filterCommentThreads(threads, filteredId: "z", showAll: false)
        XCTAssertEqual(result.count, 0)
    }

    func testFilterCommentThreads_showAllOverride_returnsAll() {
        let threads = makeThreads(ids: ["a", "b", "c"])
        let result = filterCommentThreads(threads, filteredId: "b", showAll: true)
        XCTAssertEqual(result.map(\.id), ["a", "b", "c"])
    }

    func testFilterCommentThreads_nilFilterShowAll_returnsAll() {
        let threads = makeThreads(ids: ["a", "b", "c"])
        let result = filterCommentThreads(threads, filteredId: nil, showAll: true)
        XCTAssertEqual(result.map(\.id), ["a", "b", "c"])
    }

    // MARK: - removingThreadFromUnsavedDraftIDs

    func testRemovingThreadFromUnsavedDraftIDs_removesMatchingId() {
        let result = removingThreadFromUnsavedDraftIDs("b", in: ["a", "b", "c"])
        XCTAssertEqual(result, ["a", "c"])
    }

    func testRemovingThreadFromUnsavedDraftIDs_noMatch_returnsUnchanged() {
        let result = removingThreadFromUnsavedDraftIDs("z", in: ["a", "b", "c"])
        XCTAssertEqual(result, ["a", "b", "c"])
    }

    func testRemovingThreadFromUnsavedDraftIDs_emptySet_returnsEmpty() {
        let result = removingThreadFromUnsavedDraftIDs("a", in: [])
        XCTAssertTrue(result.isEmpty)
    }

    // MARK: - performReplySubmit

    func testPerformReplySubmit_missingContent_returnsMissingContent() async {
        let outcome = await performReplySubmit(
            getContentJson: { nil },
            save: { _ in XCTFail("save should not be called when content is missing"); return "" }
        )
        guard case .missingContent = outcome else {
            return XCTFail("Expected .missingContent, got \(outcome)")
        }
    }

    func testPerformReplySubmit_saveSucceeds_returnsSavedWithReplyIdAndContent() async {
        let outcome = await performReplySubmit(
            getContentJson: { "the-content-json" },
            save: { contentJson in
                XCTAssertEqual(contentJson, "the-content-json")
                return "reply-1"
            }
        )
        guard case .saved(let replyId, let contentJson) = outcome else {
            return XCTFail("Expected .saved, got \(outcome)")
        }
        XCTAssertEqual(replyId, "reply-1")
        XCTAssertEqual(contentJson, "the-content-json")
    }

    func testPerformReplySubmit_saveThrows_returnsSaveFailed() async {
        struct TestError: Error {}
        let outcome = await performReplySubmit(
            getContentJson: { "the-content-json" },
            save: { _ in throw TestError() }
        )
        guard case .saveFailed = outcome else {
            return XCTFail("Expected .saveFailed, got \(outcome)")
        }
    }

    // MARK: - Helpers

    private func makeThreads(ids: [String]) -> [CommentThread] {
        ids.map { id in
            CommentThread(
                id: id,
                noteId: "note-1",
                anchorStartBase64: "",
                anchorEndBase64: "",
                originalText: "some text",
                authorId: "author-1",
                authorName: "Author",
                authorHandle: "@author",
                content: "comment content",
                created: Date(),
                modified: Date(),
                resolved: false,
                resolvedBy: nil,
                resolvedAt: nil
            )
        }
    }
}
