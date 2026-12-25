import Network
import XCTest
@testable import NoteCoveMacShortcuts

/// Exercises `NWConnectionTransport.openEventStream` end-to-end over a real Unix domain
/// socket: a throwaway `NWListener` stands in for the Electron CLI server, letting these
/// tests drive the actual header/body-splitting logic (not just `SSEFrameParser`, which
/// `SSEFrameParserTests` already covers directly) through a real `NWConnection`.
final class SSETransportTests: XCTestCase {

    private func makeSocketPath() -> String {
        FileManager.default.temporaryDirectory
            .appendingPathComponent("nc-sse-test-\(UUID().uuidString).sock")
            .path
    }

    /// Starts a listener on `socketPath` and returns the first accepted connection once
    /// it's ready to send/receive.
    private func acceptOneConnection(socketPath: String) async throws -> (NWListener, NWConnection) {
        let params = NWParameters.tcp
        params.requiredLocalEndpoint = NWEndpoint.unix(path: socketPath)
        let listener = try NWListener(using: params)

        return try await withCheckedThrowingContinuation { continuation in
            nonisolated(unsafe) var resumed = false
            func finish(_ result: Result<(NWListener, NWConnection), Error>) {
                guard !resumed else { return }
                resumed = true
                continuation.resume(with: result)
            }

            listener.newConnectionHandler = { connection in
                connection.stateUpdateHandler = { state in
                    if case .ready = state {
                        finish(.success((listener, connection)))
                    } else if case .failed(let error) = state {
                        finish(.failure(error))
                    }
                }
                connection.start(queue: .global())
            }
            listener.stateUpdateHandler = { state in
                if case .failed(let error) = state {
                    finish(.failure(error))
                }
            }
            listener.start(queue: .global())
        }
    }

    private func send(_ connection: NWConnection, _ string: String) async throws {
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
            connection.send(content: string.data(using: .utf8)!, completion: .contentProcessed { error in
                if let error {
                    continuation.resume(throwing: error)
                } else {
                    continuation.resume()
                }
            })
        }
    }

    func test_openEventStream_parsesFramesStreamedAcrossMultipleServerWrites() async throws {
        let socketPath = makeSocketPath()
        async let acceptedPair = acceptOneConnection(socketPath: socketPath)

        let transport = NWConnectionTransport(socketPath: socketPath)
        async let streamResult: [SSEFrame] = {
            var received: [SSEFrame] = []
            let stream = try await transport.openEventStream(path: "/cli/events", headers: ["Authorization": "Bearer t"])
            for try await frame in stream {
                received.append(frame)
                if received.count == 2 { break }
            }
            return received
        }()

        let (listener, serverConnection) = try await acceptedPair
        defer { listener.cancel() }

        try await send(serverConnection, "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\n\r\n")
        try await send(serverConnection, ": connected\n\nid: 1\ndata: {\"type")
        try await send(serverConnection, "\":\"a\"}\n\nid: 2\ndata: {\"type\":\"b\"}\n\n")

        let frames = try await streamResult
        XCTAssertEqual(frames, [
            SSEFrame(id: "1", data: "{\"type\":\"a\"}"),
            SSEFrame(id: "2", data: "{\"type\":\"b\"}"),
        ])
        serverConnection.cancel()
    }

    func test_openEventStream_throwsHttpErrorOnNon200Status() async throws {
        let socketPath = makeSocketPath()
        async let acceptedPair = acceptOneConnection(socketPath: socketPath)

        let transport = NWConnectionTransport(socketPath: socketPath)
        async let openResult: Error? = {
            do {
                _ = try await transport.openEventStream(path: "/cli/events", headers: [:])
                return nil
            } catch {
                return error
            }
        }()

        let (listener, serverConnection) = try await acceptedPair
        defer { listener.cancel() }
        try await send(serverConnection, "HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n")

        let error = try await openResult
        guard case .some(CLIAPIError.httpError(let statusCode, _)) = error else {
            XCTFail("Expected CLIAPIError.httpError, got \(String(describing: error))")
            return
        }
        XCTAssertEqual(statusCode, 403)
        serverConnection.cancel()
    }
}
