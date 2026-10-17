import Foundation

/// Builds the HTTP-style answer to a notecove:// media request, honouring a single `Range` header.
/// Bytes come from `SDFileGateway.readRange`, so encrypted media are decrypted frame by frame.
enum MediaRangeResponse {
    /// Answers `request` for `file`. Throws if the file cannot be read (for example its SD is locked).
    static func make(
        for request: URLRequest,
        file: URL,
        mimeType: String,
        gateway: SDFileGateway = .shared
    ) throws -> (response: HTTPURLResponse, body: Data) {
        let url = request.url ?? file
        guard let spec = request.value(forHTTPHeaderField: "Range").flatMap(parse) else {
            let body = try gateway.readFile(file)
            return (response(url, 200, mimeType, body.count), body)
        }

        let total = try gateway.readRange(file, start: 0, end: 1).totalSize
        let start: Int
        let endInclusive: Int
        switch spec {
        case let .closed(first, last):
            start = first
            endInclusive = min(last, total - 1)
        case let .from(first):
            start = first
            endInclusive = total - 1
        case let .suffix(count):
            start = max(total - count, 0)
            endInclusive = total - 1
        }
        guard start < total, start <= endInclusive else {
            let r = response(url, 416, mimeType, 0, extra: ["Content-Range": "bytes */\(total)"])
            return (r, Data())
        }

        let body = try gateway.readRange(file, start: start, end: endInclusive + 1).data
        let r = response(url, 206, mimeType, body.count,
                         extra: ["Content-Range": "bytes \(start)-\(endInclusive)/\(total)"])
        return (r, body)
    }

    private enum Spec {
        case closed(Int, Int)
        case from(Int)
        case suffix(Int)
    }

    /// Only a single `bytes=` range is supported; anything else is ignored (the whole file is served).
    private static func parse(_ header: String) -> Spec? {
        let prefix = "bytes="
        guard header.hasPrefix(prefix) else { return nil }
        let value = header.dropFirst(prefix.count)
        guard !value.contains(",") else { return nil }
        let parts = value.split(separator: "-", maxSplits: 1, omittingEmptySubsequences: false)
        guard parts.count == 2 else { return nil }
        switch (Int(parts[0]), Int(parts[1])) {
        case let (first?, last?) where first >= 0 && first <= last: return .closed(first, last)
        case let (first?, nil) where parts[1].isEmpty && first >= 0: return .from(first)
        case let (nil, count?) where parts[0].isEmpty && count > 0: return .suffix(count)
        default: return nil
        }
    }

    private static func response(
        _ url: URL, _ status: Int, _ mimeType: String, _ length: Int, extra: [String: String] = [:]
    ) -> HTTPURLResponse {
        var headers = [
            "Content-Type": mimeType,
            "Content-Length": "\(length)",
            "Accept-Ranges": "bytes"
        ]
        headers.merge(extra) { _, new in new }
        return HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers)!
    }
}
