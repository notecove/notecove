import XCTest
@testable import NoteCove

/// Token formats must match what the desktop comment composer writes (GH #53) so the
/// shared renderers recognise them.
final class CommentSuggestionTests: XCTestCase {
    func testMentionToken() {
        XCTAssertEqual(CommentSuggestionProvider.mentionToken(handle: "alice"), "@alice ")
        XCTAssertEqual(CommentSuggestionProvider.mentionToken(handle: "@bob"), "@bob ")
    }

    func testNoteAndTaskTokens() {
        XCTAssertEqual(CommentSuggestionProvider.noteToken(id: "n1", title: "Plan"), "[[n1|Plan]] ")
        XCTAssertEqual(CommentSuggestionProvider.taskToken(id: "t1", title: "Fix"), "[[T:t1|Fix]] ")
    }

    func testEmojiSuggestionsPrefixFirstAndCapped() {
        let all = [("smile", "😄"), ("smirk", "😏"), ("grin_smile", "😁"), ("cat", "🐱")]
        let result = CommentSuggestionProvider.filterEmoji(all, query: "smi", limit: 2)
        XCTAssertEqual(result.map(\.label), [":smile:", ":smirk:"])
        XCTAssertEqual(result.first?.insertText, "😄 ")
    }

    func testEmojiSuggestionNoMatch() {
        XCTAssertTrue(CommentSuggestionProvider.filterEmoji([("cat", "🐱")], query: "zzz", limit: 5).isEmpty)
    }

    func testTriggerKindParsing() {
        XCTAssertEqual(CommentComposerModel.Trigger(body: ["kind": "task", "query": "x"]),
                       CommentComposerModel.Trigger(kind: .task, query: "x"))
        XCTAssertNil(CommentComposerModel.Trigger(body: ["kind": "bogus", "query": "x"]))
    }

    @MainActor
    func testModelPublishesAndClearsTrigger() {
        let model = CommentComposerModel()
        model.handleMessage(["action": "commentComposerState", "isEmpty": false,
                             "trigger": ["kind": "mention", "query": "al"]])
        XCTAssertEqual(model.trigger, CommentComposerModel.Trigger(kind: .mention, query: "al"))
        model.handleMessage(["action": "commentComposerState", "isEmpty": false])
        XCTAssertNil(model.trigger)
    }

    @MainActor
    func testInsertImageScript() {
        XCTAssertEqual(CommentComposerModel.insertImageScript(imageId: "notes_n_a1", sdId: "sd1"),
                       #"NoteCoveCommentComposer.run("insertImage", "{\"imageId\":\"notes_n_a1\",\"sdId\":\"sd1\"}")"#)
    }
}
