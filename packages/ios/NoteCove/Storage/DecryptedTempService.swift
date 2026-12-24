import Foundation

/// Plaintext hand-off for consumers that need a real file: Quick Look, the share sheet, AVFoundation.
///
/// Copies are made through `SDFileGateway`, so they are decrypted when the source lives in an encrypted
/// SD, and are placed in the gateway's export directory, which is wiped when any SD locks or is
/// removed and at launch. There is deliberately no fallback to the raw storage URL: for an encrypted or
/// locked SD that is ciphertext.
struct DecryptedTempService {
    static let shared = DecryptedTempService(gateway: .shared)

    let gateway: SDFileGateway

    /// A decrypted copy of `source` named `name` (or the source's own name) for an external viewer.
    func copyForViewer(of source: URL, named name: String?) throws -> URL {
        let displayName = (name?.isEmpty == false) ? name! : source.lastPathComponent
        return try gateway.exportPlaintextCopy(of: source, named: displayName)
    }

    /// Runs `body` with `data` written to a short-lived file, which is removed afterwards.
    func withTemporaryFile<T>(data: Data, named name: String, _ body: (URL) throws -> T) throws -> T {
        let url = try writeTemporary(data, named: name)
        defer { removeTemporary(url) }
        return try body(url)
    }

    /// For callers that cannot use `withTemporaryFile` (async work): the caller must `removeTemporary`.
    func writeTemporary(_ data: Data, named name: String) throws -> URL {
        try gateway.writeExportedPlaintext(data, named: name)
    }

    func removeTemporary(_ url: URL) {
        gateway.removeExportedPlaintext(url)
    }
}
