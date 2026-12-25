import Foundation
import Network

/// Opens a long-lived, server-streamed connection — used for Electron's SSE endpoint
/// (`GET /cli/events`) — and yields each parsed `SSEFrame` as it arrives. Unlike
/// `HTTPTransport.send`, which is strictly request/response and closes the connection once
/// a full response body is read, a stream opened this way is expected to stay open for the
/// lifetime of the subscription and never signals `isComplete` under normal operation.
public protocol SSETransport: Sendable {
    func openEventStream(path: String, headers: [String: String]) async throws -> AsyncThrowingStream<SSEFrame, Error>
}

extension NWConnectionTransport: SSETransport {
    public func openEventStream(path: String, headers: [String: String]) async throws -> AsyncThrowingStream<SSEFrame, Error> {
        let connection = NWConnection(to: NWEndpoint.unix(path: socketPath), using: .tcp)

        return try await withCheckedThrowingContinuation { (startContinuation: CheckedContinuation<AsyncThrowingStream<SSEFrame, Error>, Error>) in
            nonisolated(unsafe) var started = false
            func finishStart(with result: Result<AsyncThrowingStream<SSEFrame, Error>, Error>) {
                guard !started else { return }
                started = true
                startContinuation.resume(with: result)
            }

            connection.stateUpdateHandler = { state in
                switch state {
                case .ready:
                    let request = Self.buildStreamingHTTPRequest(path: path, headers: headers)
                    connection.send(content: request, completion: .contentProcessed { error in
                        if let error {
                            connection.cancel()
                            finishStart(with: .failure(CLIAPIError.transportError(underlying: error)))
                            return
                        }
                        Self.beginStreamingResponse(connection: connection, completion: finishStart)
                    })
                case .failed(let error):
                    finishStart(with: .failure(CLIAPIError.transportError(underlying: error)))
                case .waiting(let error):
                    finishStart(with: .failure(CLIAPIError.transportError(underlying: error)))
                default:
                    break
                }
            }
            connection.start(queue: .global())
        }
    }

    private static func buildStreamingHTTPRequest(path: String, headers: [String: String]) -> Data {
        var lines = ["GET \(path) HTTP/1.1", "Host: localhost", "Connection: keep-alive"]
        for (key, value) in headers {
            lines.append("\(key): \(value)")
        }
        return (lines.joined(separator: "\r\n") + "\r\n\r\n").data(using: .utf8)!
    }

    /// Reads bytes until the response header block (`\r\n\r\n`) is complete, validates the
    /// status code, then hands any already-received body bytes plus everything that
    /// arrives afterward to a fresh `SSEFrameParser`, yielding frames as they complete.
    private static func beginStreamingResponse(
        connection: NWConnection,
        completion: @escaping (Result<AsyncThrowingStream<SSEFrame, Error>, Error>) -> Void
    ) {
        var headerBuffer = Data()
        let headerSeparator = Data([0x0d, 0x0a, 0x0d, 0x0a])

        func receiveHeaders() {
            connection.receive(minimumIncompleteLength: 1, maximumLength: 65536) { data, _, isComplete, error in
                if let data { headerBuffer.append(data) }
                if let error {
                    connection.cancel()
                    completion(.failure(CLIAPIError.transportError(underlying: error)))
                    return
                }
                guard let separatorRange = headerBuffer.range(of: headerSeparator) else {
                    if isComplete {
                        connection.cancel()
                        completion(.failure(CLIAPIError.transportError(underlying: URLError(.badServerResponse))))
                    } else {
                        receiveHeaders()
                    }
                    return
                }

                let headerData = headerBuffer[..<separatorRange.lowerBound]
                let leftoverBody = Data(headerBuffer[separatorRange.upperBound...])

                guard let headerString = String(data: headerData, encoding: .utf8) else {
                    connection.cancel()
                    completion(.failure(CLIAPIError.transportError(underlying: URLError(.badServerResponse))))
                    return
                }
                let statusLine = headerString.components(separatedBy: "\r\n").first ?? ""
                let parts = statusLine.components(separatedBy: " ")
                guard parts.count >= 2, let statusCode = Int(parts[1]) else {
                    connection.cancel()
                    completion(.failure(CLIAPIError.transportError(underlying: URLError(.badServerResponse))))
                    return
                }
                guard statusCode == 200 else {
                    connection.cancel()
                    completion(.failure(CLIAPIError.httpError(statusCode: statusCode, message: "SSE connection failed")))
                    return
                }

                let parser = SSEFrameParser()
                let frameStream = AsyncThrowingStream<SSEFrame, Error> { frameContinuation in
                    frameContinuation.onTermination = { _ in connection.cancel() }
                    if !leftoverBody.isEmpty {
                        for frame in parser.feed(leftoverBody) {
                            frameContinuation.yield(frame)
                        }
                    }
                    Self.receiveBody(connection: connection, parser: parser, continuation: frameContinuation)
                }
                completion(.success(frameStream))
            }
        }
        receiveHeaders()
    }

    private static func receiveBody(
        connection: NWConnection,
        parser: SSEFrameParser,
        continuation: AsyncThrowingStream<SSEFrame, Error>.Continuation
    ) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 65536) { data, _, isComplete, error in
            if let data, !data.isEmpty {
                for frame in parser.feed(data) {
                    continuation.yield(frame)
                }
            }
            if let error {
                continuation.finish(throwing: CLIAPIError.transportError(underlying: error))
                return
            }
            if isComplete {
                continuation.finish()
                return
            }
            receiveBody(connection: connection, parser: parser, continuation: continuation)
        }
    }
}
