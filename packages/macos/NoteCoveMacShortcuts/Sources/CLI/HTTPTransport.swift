import Foundation

/// Low-level HTTP request/response contract for the Electron CLI Unix-socket API.
/// The real implementation uses Network.framework; tests inject a mock.
public protocol HTTPTransport: Sendable {
    func send(
        method: String,
        path: String,
        headers: [String: String],
        body: Data?
    ) async throws -> HTTPTransportResponse
}

public struct HTTPTransportResponse: Sendable {
    public let statusCode: Int
    public let body: Data
    public init(statusCode: Int, body: Data) {
        self.statusCode = statusCode
        self.body = body
    }
}
