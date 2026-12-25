import Foundation

/// A single parsed Server-Sent Events frame: the `id:`/`data:` pair terminated by a blank
/// line. Mirrors the exact wire shape Electron's `/cli/events` endpoint writes
/// (`cli-server.ts`'s `writeFrame` helper) — no `event:` field, since the server never
/// sends one.
public struct SSEFrame: Sendable, Equatable {
    public let id: String?
    public let data: String

    public init(id: String?, data: String) {
        self.id = id
        self.data = data
    }
}

/// Incrementally extracts `SSEFrame`s from raw byte chunks as they arrive, without ever
/// waiting for the stream to complete — an open SSE connection is held open indefinitely
/// by the server, unlike `NWConnectionTransport`'s request/response receive loop. A frame
/// (or even a single line) may be split arbitrarily across chunk boundaries; partial bytes
/// are buffered until a complete frame (terminated by a blank line) is available. Buffering
/// on raw bytes rather than decoded text avoids corrupting a multi-byte UTF-8 character
/// that happens to straddle a chunk boundary.
public final class SSEFrameParser: @unchecked Sendable {
    private var buffer = Data()
    private static let frameSeparator = Data([0x0a, 0x0a]) // "\n\n"

    public init() {}

    /// Feeds newly-received bytes and returns any frames they completed, in order.
    public func feed(_ data: Data) -> [SSEFrame] {
        buffer.append(data)

        var frames: [SSEFrame] = []
        while let separatorRange = buffer.range(of: Self.frameSeparator) {
            let frameData = buffer.subdata(in: buffer.startIndex..<separatorRange.lowerBound)
            buffer.removeSubrange(buffer.startIndex..<separatorRange.upperBound)
            if let frame = Self.parseFrame(frameData) {
                frames.append(frame)
            }
        }
        return frames
    }

    /// Parses one frame's worth of bytes (everything before its terminating blank line).
    /// Lines starting with `:` are SSE comments (e.g. the server's `: connected` keep-alive
    /// sentinel) and are ignored. Only the leading `id:`/`data:` field-name prefix is
    /// stripped from each line — a JSON `data:` payload's own colons are left untouched.
    private static func parseFrame(_ raw: Data) -> SSEFrame? {
        guard let text = String(data: raw, encoding: .utf8) else { return nil }

        var id: String?
        var dataLines: [String] = []
        for line in text.split(separator: "\n", omittingEmptySubsequences: false) {
            if line.hasPrefix(":") {
                continue
            } else if line.hasPrefix("id:") {
                id = String(line.dropFirst(3)).trimmingCharacters(in: .whitespaces)
            } else if line.hasPrefix("data:") {
                dataLines.append(String(line.dropFirst(5)).trimmingCharacters(in: .whitespaces))
            }
        }

        guard !dataLines.isEmpty else { return nil }
        return SSEFrame(id: id, data: dataLines.joined(separator: "\n"))
    }
}

/// The SSE receive loop: drives `chunks` (raw bytes as they arrive off the connection) into
/// `SSEFrameParser`, yielding each frame as soon as it completes. Never waits for `chunks`
/// to finish — in production `chunks` is bridged from repeated `NWConnection.receive()`
/// calls and is expected to run for the lifetime of the SSE subscription. Finishes only
/// when `chunks` itself finishes (e.g. the connection is torn down).
public func parseSSEFrames(from chunks: AsyncStream<Data>) -> AsyncThrowingStream<SSEFrame, Error> {
    AsyncThrowingStream { continuation in
        let task = Task {
            let parser = SSEFrameParser()
            for await chunk in chunks {
                for frame in parser.feed(chunk) {
                    continuation.yield(frame)
                }
            }
            continuation.finish()
        }
        continuation.onTermination = { _ in task.cancel() }
    }
}
