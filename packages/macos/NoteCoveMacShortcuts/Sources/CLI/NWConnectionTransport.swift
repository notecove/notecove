import Foundation
import Network

/// HTTP/1.1 transport over a Unix domain socket using Network.framework.
/// URLSession does NOT support Unix domain sockets on macOS — this uses NWConnection directly.
public final class NWConnectionTransport: HTTPTransport, @unchecked Sendable {
    private let socketPath: String

    public init(socketPath: String) {
        self.socketPath = socketPath
    }

    public func send(method: String, path: String, headers: [String: String],
                     body: Data?) async throws -> HTTPTransportResponse {
        return try await withCheckedThrowingContinuation { continuation in
            let endpoint = NWEndpoint.unix(path: socketPath)
            let connection = NWConnection(to: endpoint, using: .tcp)

            nonisolated(unsafe) var resumed = false
            func finish(with result: Result<HTTPTransportResponse, Error>) {
                guard !resumed else { return }
                resumed = true
                connection.cancel()
                continuation.resume(with: result)
            }

            connection.stateUpdateHandler = { state in
                switch state {
                case .ready:
                    let request = Self.buildHTTPRequest(method: method, path: path,
                                                        headers: headers, body: body)
                    connection.send(content: request, completion: .contentProcessed { error in
                        if let error {
                            finish(with: .failure(CLIAPIError.transportError(underlying: error)))
                            return
                        }
                        Self.receiveResponse(connection: connection) { result in
                            finish(with: result)
                        }
                    })
                case .failed(let error):
                    finish(with: .failure(CLIAPIError.transportError(underlying: error)))
                case .waiting(let error):
                    finish(with: .failure(CLIAPIError.transportError(underlying: error)))
                default:
                    break
                }
            }
            connection.start(queue: .global())
        }
    }

    private static func buildHTTPRequest(method: String, path: String,
                                          headers: [String: String], body: Data?) -> Data {
        var lines = ["\(method) \(path) HTTP/1.1", "Host: localhost", "Connection: close"]
        for (key, value) in headers {
            lines.append("\(key): \(value)")
        }
        if let body {
            lines.append("Content-Length: \(body.count)")
        }
        var request = (lines.joined(separator: "\r\n") + "\r\n\r\n").data(using: .utf8)!
        if let body { request.append(body) }
        return request
    }

    private static func receiveResponse(connection: NWConnection,
                                         completion: @escaping (Result<HTTPTransportResponse, Error>) -> Void) {
        var buffer = Data()

        func receive() {
            connection.receive(minimumIncompleteLength: 1, maximumLength: 65536) { data, _, isComplete, error in
                if let data { buffer.append(data) }
                if let error {
                    completion(.failure(CLIAPIError.transportError(underlying: error)))
                    return
                }
                if isComplete {
                    completion(parseHTTPResponse(buffer))
                } else {
                    receive()
                }
            }
        }
        receive()
    }

    private static func parseHTTPResponse(_ data: Data) -> Result<HTTPTransportResponse, Error> {
        guard let raw = String(data: data, encoding: .utf8) else {
            return .failure(CLIAPIError.transportError(underlying: URLError(.badServerResponse)))
        }
        // Split headers and body on \r\n\r\n
        guard let headerEnd = raw.range(of: "\r\n\r\n") else {
            return .failure(CLIAPIError.transportError(underlying: URLError(.badServerResponse)))
        }
        let headerPart = String(raw[..<headerEnd.lowerBound])
        let bodyStart = data.index(data.startIndex, offsetBy: raw.distance(from: raw.startIndex, to: headerEnd.upperBound))
        let bodyData = Data(data[bodyStart...])

        // Parse status line
        let statusLine = headerPart.components(separatedBy: "\r\n").first ?? ""
        let parts = statusLine.components(separatedBy: " ")
        guard parts.count >= 2, let statusCode = Int(parts[1]) else {
            return .failure(CLIAPIError.transportError(underlying: URLError(.badServerResponse)))
        }
        return .success(HTTPTransportResponse(statusCode: statusCode, body: bodyData))
    }
}
