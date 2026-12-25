import XCTest
@testable import NoteCoveMacShortcuts

/// Tests for the SSE-streaming receive loop: `SSEFrameParser` (synchronous frame
/// extraction from raw byte chunks) and `parseSSEFrames(from:)` (the async receive loop
/// built on it). Electron's `/cli/events` SSE stream writes frames as `id: <seq>\ndata:
/// <json>\n\n` (cli-server.ts) plus an occasional `: connected\n\n` comment/heartbeat —
/// this is the shape these tests exercise. Per Explore note w3ec4a9e05c8z83y1wt90w399c,
/// `NWConnectionTransport`'s existing receive loop waits for `isComplete`, which an SSE
/// connection never signals, so this is new infrastructure, not a reuse of that loop.
final class SSEFrameParserTests: XCTestCase {

    // MARK: - SSEFrameParser (synchronous, chunk-by-chunk)

    func test_feed_parsesSingleCompleteFrameInOneChunk() {
        let parser = SSEFrameParser()
        let frames = parser.feed("id: 1\ndata: {\"type\":\"note.created\"}\n\n".data(using: .utf8)!)
        XCTAssertEqual(frames, [SSEFrame(id: "1", data: "{\"type\":\"note.created\"}")])
    }

    func test_feed_parsesMultipleFramesInOneChunk() {
        let parser = SSEFrameParser()
        let input = "id: 1\ndata: {\"type\":\"a\"}\n\nid: 2\ndata: {\"type\":\"b\"}\n\n"
        let frames = parser.feed(input.data(using: .utf8)!)
        XCTAssertEqual(frames, [
            SSEFrame(id: "1", data: "{\"type\":\"a\"}"),
            SSEFrame(id: "2", data: "{\"type\":\"b\"}"),
        ])
    }

    func test_feed_buffersAPartialFrameUntilTheBlankLineArrives() {
        let parser = SSEFrameParser()
        XCTAssertEqual(parser.feed("id: 1\ndata: {\"typ".data(using: .utf8)!), [])
        XCTAssertEqual(parser.feed("e\":\"note.crea".data(using: .utf8)!), [])
        let frames = parser.feed("ted\"}\n\n".data(using: .utf8)!)
        XCTAssertEqual(frames, [SSEFrame(id: "1", data: "{\"type\":\"note.created\"}")])
    }

    func test_feed_buffersAFrameSplitExactlyAtTheBlankLineSeparator() {
        let parser = SSEFrameParser()
        XCTAssertEqual(parser.feed("id: 1\ndata: {}\n".data(using: .utf8)!), [])
        let frames = parser.feed("\n".data(using: .utf8)!)
        XCTAssertEqual(frames, [SSEFrame(id: "1", data: "{}")])
    }

    func test_feed_ignoresCommentOrHeartbeatLinesWithoutEmittingAFrame() {
        // cli-server.ts sends ": connected\n\n" after subscription — an SSE comment line,
        // not a real event, per the SSE spec and this project's own writeFrame/comment code.
        let parser = SSEFrameParser()
        let frames = parser.feed(": connected\n\n".data(using: .utf8)!)
        XCTAssertEqual(frames, [])
    }

    func test_feed_commentFrameDoesNotBlockSubsequentRealFrames() {
        let parser = SSEFrameParser()
        let input = ": connected\n\nid: 1\ndata: {\"type\":\"a\"}\n\n"
        let frames = parser.feed(input.data(using: .utf8)!)
        XCTAssertEqual(frames, [SSEFrame(id: "1", data: "{\"type\":\"a\"}")])
    }

    func test_feed_dataFieldContainingColonsIsNotTruncatedAtTheFirstInnerColon() {
        // Electron's payload is a JSON blob containing many colons (object keys); only the
        // leading "data:" field prefix should be stripped, not every colon in the line.
        let parser = SSEFrameParser()
        let frames = parser.feed(
            "id: 42\ndata: {\"type\":\"note:created\",\"item\":{\"id\":\"n1\"}}\n\n".data(using: .utf8)!
        )
        XCTAssertEqual(frames, [
            SSEFrame(id: "42", data: "{\"type\":\"note:created\",\"item\":{\"id\":\"n1\"}}"),
        ])
    }

    func test_feed_frameWithoutAnIdLineStillParsesTheDataField() {
        // Defensive: the server always sends an id, but the parser shouldn't require one.
        let parser = SSEFrameParser()
        let frames = parser.feed("data: {\"type\":\"a\"}\n\n".data(using: .utf8)!)
        XCTAssertEqual(frames, [SSEFrame(id: nil, data: "{\"type\":\"a\"}")])
    }

    func test_feed_emptyChunkProducesNoFrames() {
        let parser = SSEFrameParser()
        XCTAssertEqual(parser.feed(Data()), [])
    }

    // MARK: - parseSSEFrames(from:) — the async receive loop

    func test_parseSSEFrames_yieldsFramesAsTheyCompleteAcrossChunkBoundaries() async throws {
        let (chunks, continuation) = AsyncStream.makeStream(of: Data.self)

        var received: [SSEFrame] = []
        let collectTask = Task {
            for try await frame in parseSSEFrames(from: chunks) {
                received.append(frame)
            }
        }

        continuation.yield("id: 1\ndata: {\"type\":\"a\"}\n\n".data(using: .utf8)!)
        continuation.yield("id: 2\ndata: {\"type".data(using: .utf8)!)
        continuation.yield("\":\"b\"}\n\n".data(using: .utf8)!)
        continuation.finish()

        try await collectTask.value

        XCTAssertEqual(received, [
            SSEFrame(id: "1", data: "{\"type\":\"a\"}"),
            SSEFrame(id: "2", data: "{\"type\":\"b\"}"),
        ])
    }

    func test_parseSSEFrames_finishesWhenTheUnderlyingChunkStreamFinishes() async throws {
        let (chunks, continuation) = AsyncStream.makeStream(of: Data.self)
        continuation.yield("id: 1\ndata: {}\n\n".data(using: .utf8)!)
        continuation.finish()

        var received: [SSEFrame] = []
        for try await frame in parseSSEFrames(from: chunks) {
            received.append(frame)
        }

        XCTAssertEqual(received, [SSEFrame(id: "1", data: "{}")])
    }
}
